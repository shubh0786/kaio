import { addSupplierOrder, listSupplierOrders, type SupplierOrder, type SupplierOrderItem } from './supplierOrders';
import { newRecordId } from './chompRecords';
import type { SignOff } from './pinAuth';

/** Bidfood MyBidfood "OrderLines" report import (CSV first; XLSX rows reuse same mapper). */

/**
 * Import caps (Phase 0): a genuine OrderLines export is kilobytes and
 * tens of rows. Anything past these bounds is the wrong file or a
 * crafted one (zip-bomb XLSX, runaway paste) and is refused with a
 * clear error BEFORE it reaches the CSV/Excel parser. Callers handling
 * a File must check `bidfoodImportSizeError(file.size)` before reading
 * or parsing it; the parse functions re-check as defence in depth.
 */
export const MAX_BIDFOOD_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_BIDFOOD_IMPORT_ROWS = 20_000;

export function bidfoodImportSizeError(sizeBytes: number): string | null {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) {
    return 'That file could not be read. Use the Bidfood OrderLines CSV or XLSX export.';
  }
  if (sizeBytes > MAX_BIDFOOD_IMPORT_BYTES) {
    return `That file is too large to import (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB; ` +
      `the limit is ${MAX_BIDFOOD_IMPORT_BYTES / (1024 * 1024)} MB). ` +
      'Export a shorter date range from MyBidfood OrderLines and try again.';
  }
  return null;
}

export function bidfoodImportRowError(rowCount: number): string | null {
  if (rowCount > MAX_BIDFOOD_IMPORT_ROWS) {
    return `That file has too many rows to import (${rowCount.toLocaleString('en-NZ')} rows; ` +
      `the limit is ${MAX_BIDFOOD_IMPORT_ROWS.toLocaleString('en-NZ')}). ` +
      'Export a shorter date range from MyBidfood OrderLines and try again.';
  }
  return null;
}

export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const sample = clean.slice(0, 4000);
  const delim = [',', '\t', '|', ';'].sort((a, b) => sample.split(b).length - sample.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') { if (clean[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIASES: Record<string, string[]> = {
  product: ['productdescription', 'productname', 'description', 'itemdescription', 'product', 'item', 'itemname'],
  code: ['productcode', 'itemcode', 'code', 'sku'],
  qty: ['qtyordered', 'quantityordered', 'orderqty', 'qty', 'quantity', 'unitsordered', 'orderedqty', 'qtyinvoiced', 'quantityinvoiced'],
  unit: ['unitofmeasure', 'uom', 'unit', 'packunit', 'sellunit', 'orderunit'],
  date: ['deliverydate', 'orderdate', 'invoicedate', 'date', 'requireddate', 'duedate'],
  ref: ['bidfoodordernumber', 'ordernumber', 'orderno', 'orderid', 'invoicenumber', 'invoiceno', 'invoice', 'reference', 'documentnumber'],
  category: ['category', 'productcategory', 'department', 'storage', 'temperaturezone'],
};
function mapHeaders(headers: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  headers.forEach((h, i) => {
    const n = norm(h);
    for (const [field, names] of Object.entries(ALIASES)) if (out[field] === undefined && names.includes(n)) out[field] = i;
  });
  return out;
}

export type ImportCategory = SupplierOrderItem['storageClass'];
export function inferCategory(name: string, hint = ''): ImportCategory {
  const s = `${hint} ${name}`.toLowerCase();
  // Packaging, not food: "CLAM SCN WHT 9X9X3IN" is a clam-shell container.
  if (/\bclam (scn|shell|container)|\bcontainer\b|\bpackaging\b/.test(s)) return 'dry';
  if (/shellfish|oyster|mussel|pipi|\bclam\b/.test(s)) return 'live-shellfish';
  // Wholesale sliced sourdough loaves arrive frozen (carton), like panini.
  if (/frozen|ice cream|gelato|sorbet|fries|chips frozen|sourdough sliced|sliced sourdough/.test(s) || /\bfzn\b|\bfrz\b/.test(s)) return 'frozen';
  if (/hot food|cooked hot|rotisserie/.test(s)) return 'hot';
  // Ambient/UHT lines that contain chilled keywords: alt barista milks,
  // choc fish (lolly), Biscoff spread (catering spread tubs are chilled).
  if (/milk (almond|oat|soy|soya|coconut)|choc fish|chocolate fish|spread biscoff|biscoff spread/.test(s)) return 'dry';
  if (/milk|cream|cheese|\bchse\b|yoghurt|yogurt|\byogt\b|butter|spread catering|catering spread|hollandaise|egg|chicken|\bchick\b|beef|pork|lamb|fish|salmon|prawn|bacon|ham|bratwurst|sausage|salad|lettuce|fresh|\bfsh\b|chilled|refrigerat|deli|custard|\bslice\b|juice fresh/.test(s)) return 'chilled';
  return 'dry';
}
export function normaliseUnit(raw: string): string {
  const u = raw.trim().toLowerCase();
  if (/^(kg|kilo)/.test(u)) return 'kg';
  if (/^(g|gram)/.test(u)) return 'g';
  if (/^(l|litre|liter)/.test(u)) return 'L';
  if (/^ml/.test(u)) return 'ml';
  if (/case|ctn|carton/.test(u)) return 'cases';
  if (/box/.test(u)) return 'boxes';
  if (/tray/.test(u)) return 'trays';
  if (/bag/.test(u)) return 'bags';
  if (/each|ea|unit|single/.test(u)) return 'each';
  return 'packs';
}
export function normaliseDate(raw: string): string {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/); // NZ dd/mm/yyyy
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export interface ParsedImport { orders: SupplierOrder[]; errors: string[]; skippedRows: number; headers: string[] }
export function ordersFromRows(rows: string[][], opts: { supplierName?: string; supplierId?: string; fallbackDate: string; createdBy: string }): ParsedImport {
  const errors: string[] = [];
  const rowError = bidfoodImportRowError(rows.length);
  if (rowError) return { orders: [], errors: [rowError], skippedRows: 0, headers: [] };
  if (!rows.length) return { orders: [], errors: ['No rows found — paste or upload the Bidfood OrderLines CSV.'], skippedRows: 0, headers: [] };
  // Header row may not be first (report title lines) — find row mapping product+qty.
  let headerIdx = -1, map: Record<string, number> = {};
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const m = mapHeaders(rows[i]);
    if (m.product !== undefined && m.qty !== undefined) { headerIdx = i; map = m; break; }
  }
  if (headerIdx < 0) return { orders: [], errors: ['Could not find Product + Qty columns. Use MyBidfood Report Exports → OrderLines (CSV).'], skippedRows: 0, headers: rows[0] };
  const groups = new Map<string, SupplierOrder>();
  let skipped = 0;
  for (const r of rows.slice(headerIdx + 1)) {
    const name = (r[map.product] ?? '').replace(/\s+/g, ' ').replace(/\s*@\s*$/, '').trim();
    const qty = Number(String(r[map.qty] ?? '').replace(/[^0-9.-]/g, ''));
    if (!name || !(qty > 0)) { skipped++; continue; }
    const ref = map.ref !== undefined ? (r[map.ref] ?? '').trim() : '';
    const date = (map.date !== undefined ? normaliseDate(r[map.date] ?? '') : '') || opts.fallbackDate;
    const key = `${ref || 'no-ref'}|${date}`;
    let order = groups.get(key);
    if (!order) {
      order = { id: newRecordId(), supplierId: opts.supplierId ?? '', supplierName: opts.supplierName ?? 'Bidfood', expectedDate: date, reference: ref, notes: 'Imported from Bidfood OrderLines', items: [], status: 'expected', createdAt: new Date().toISOString(), createdBy: opts.createdBy };
      groups.set(key, order);
    }
    const code = map.code !== undefined ? (r[map.code] ?? '').trim() : '';
    order.items.push({ id: newRecordId(), name: code ? `${name} (${code})` : name, quantity: String(qty), unit: normaliseUnit(map.unit !== undefined ? r[map.unit] ?? '' : ''), storageClass: inferCategory(name, map.category !== undefined ? r[map.category] ?? '' : '') });
  }
  const orders = [...groups.values()];
  if (!orders.length) errors.push('No order lines with a product and quantity > 0.');
  return { orders, errors, skippedRows: skipped, headers: rows[headerIdx] };
}
export function parseBidfoodCsv(text: string, opts: { supplierName?: string; supplierId?: string; fallbackDate: string; createdBy: string }): ParsedImport {
  const sizeError = bidfoodImportSizeError(new TextEncoder().encode(text).length);
  if (sizeError) return { orders: [], errors: [sizeError], skippedRows: 0, headers: [] };
  return ordersFromRows(parseCsv(text), opts);
}

/** Dedupe: same supplier + reference (or same date + identical item signature when no ref). */
export function orderSignature(o: Pick<SupplierOrder, 'supplierName' | 'reference' | 'expectedDate' | 'items'>): string {
  const items = o.items.map((i) => `${i.name.toLowerCase()}|${i.quantity}|${i.unit}`).sort().join(';');
  return o.reference ? `${o.supplierName.toLowerCase()}|ref|${o.reference.toLowerCase()}` : `${o.supplierName.toLowerCase()}|${o.expectedDate}|${items}`;
}
export function importSupplierOrders(parsed: SupplierOrder[], signOff: SignOff): { imported: number; duplicates: number; errors: string[] } {
  const seen = new Set(listSupplierOrders().filter((o) => o.status !== 'cancelled').map(orderSignature));
  let imported = 0, duplicates = 0; const errors: string[] = [];
  for (const order of parsed) {
    const sig = orderSignature(order);
    if (seen.has(sig)) { duplicates++; continue; }
    const res = addSupplierOrder(order, signOff);
    if (res.saved) { imported++; seen.add(sig); } else errors.push(...res.errors);
  }
  return { imported, duplicates, errors };
}
