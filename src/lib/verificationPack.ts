import { load, loadStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
import type { Unit, TemperatureRecord } from '../temp-log/types';
import { listAuditTrail } from './auditTrail';
import { loadCertificates, CATEGORY_LABELS } from './expiry';
import { loadClosedRanges } from './closedDays';
import { KAIO_LOGO_TRANSPARENT } from './kaioLogo';

/** Verification pack PDF with FULL record detail tables per section (not counts only). */
export async function downloadVerificationPack(): Promise<void> {
  const { default: JsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new JsPDF();
  const venue = loadStr(STORAGE_KEYS.venueTitle) || 'Kaio venue';
  const setup = load('kaio-venue-setup-v1', { businessType: '', openingDays: '', processes: '' });
  const today = new Date().toISOString().slice(0, 10);

  try { doc.addImage(KAIO_LOGO_TRANSPARENT, 'PNG', 14, 10, 42, 24); } catch { /* logo optional */ }
  doc.setFontSize(16);
  doc.text(`${venue} — Verification Pack`, 14, 42);
  doc.setFontSize(10);
  doc.text(`Generated ${today} from records on this device. Full detail per section below.`, 14, 48);
  const setupLines = [
    setup.businessType && `Business type: ${setup.businessType}`,
    setup.openingDays && `Opening days: ${setup.openingDays}`,
    setup.processes && `Processes: ${setup.processes}`,
  ].filter(Boolean) as string[];
  setupLines.forEach((line, i) => doc.text(line, 14, 54 + i * 5));

  let y = 54 + setupLines.length * 5 + 4;
  const section = (title: string, head: string[], body: string[][]) => {
    if (y > 250) { doc.addPage(); y = 16; }
    doc.setFontSize(12);
    doc.text(title, 14, y);
    y += 3;
    autoTable(doc, {
      startY: y,
      head: [head],
      body: body.length ? body : [['No records']],
      styles: { fontSize: 8 },
      headStyles: { fillColor: [10, 94, 94] },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  };

  const units = load<Unit[]>(STORAGE_KEYS.tempUnits, []);
  const unitName = (id: string) => units.find((u) => u.id === id)?.name ?? id;
  const records = [...load<TemperatureRecord[]>(STORAGE_KEYS.tempRecords, [])]
    .sort((a, b) => b.date.localeCompare(a.date));

  section('Temperature records (full detail)',
    ['Date', 'Unit', 'Temp °C', 'Range', 'Recorder', 'Signed', 'Corrective action'],
    records.slice(0, 500).map((r) => {
      const u = units.find((x) => x.id === r.unitId);
      return [r.date, unitName(r.unitId), r.temperature || '—',
        u ? `${u.minTemp} to ${u.maxTemp}` : '—', r.recorder || '—',
        r.signed ? 'PIN' : '—', r.correctiveAction || '—'];
    }));

  const diary = load<Record<string, {
    openingChecks?: boolean[]; closingChecks?: boolean[]; notes?: string; recorder?: string;
  }>>(STORAGE_KEYS.diaryChecks, {});
  section('Daily diary (full detail)',
    ['Date', 'Opening', 'Closing', 'Recorder', 'Notes'],
    Object.entries(diary).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 200).map(([date, e]) => [
      date,
      `${(e.openingChecks ?? []).filter(Boolean).length}/${(e.openingChecks ?? []).length}`,
      `${(e.closingChecks ?? []).filter(Boolean).length}/${(e.closingChecks ?? []).length}`,
      e.recorder || '—', e.notes || '—',
    ]));

  const cleaning = load<{ date: string; task: string; cleanedBy: string }[]>(STORAGE_KEYS.cleaningLog, []);
  section('Cleaning records (full detail)', ['Date', 'Task', 'Cleaned by'],
    cleaning.slice(0, 300).map((c) => [c.date, c.task, c.cleanedBy || '—']));

  const corrective = records.filter((r) => r.correctiveAction);
  section('Corrective actions (full detail)', ['Date', 'Unit', 'Temp °C', 'Action'],
    corrective.slice(0, 300).map((r) => [r.date, unitName(r.unitId), r.temperature || '—', r.correctiveAction || '—']));

  section('Certificates & expiry', ['Name', 'Category', 'Holder', 'Expiry'],
    loadCertificates().map((c) => [c.name, CATEGORY_LABELS[c.category], c.holder || '—', c.expiryDate]));

  section('Closed days (excluded from missed checks)', ['From', 'To', 'Note'],
    loadClosedRanges().map((r) => [r.from, r.to, r.note || '—']));

  section('Audit trail (full detail)', ['When', 'Module', 'Who', 'Signed', 'Detail'],
    listAuditTrail().slice(0, 500).map((e) => [
      e.at.slice(0, 16).replace('T', ' '), e.module, e.who, e.signed ? 'PIN' : '—', e.detail,
    ]));

  doc.save(`kaio-verification-pack-${today}.pdf`);
}
