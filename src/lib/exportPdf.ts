import { format } from 'date-fns';
import type jsPDF from 'jspdf';
import type { UserOptions } from 'jspdf-autotable';

export type PdfDoc = jsPDF;
export type AutoTableFn = (doc: PdfDoc, options: UserOptions) => void;

export const TABLE_HEAD_STYLE = { fillColor: [30, 41, 59] as [number, number, number] };

export async function loadPdfTools() {
  const [jspdfMod, autotableMod] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  return { jsPDF: jspdfMod.default, autoTable: autotableMod.default as AutoTableFn };
}

export function addPdfTitle(doc: PdfDoc, title: string, y = 20) {
  doc.setFontSize(16);
  doc.text(title, 14, y);
  doc.setFontSize(9);
  doc.text(`Generated: ${format(new Date(), 'dd MMM yyyy HH:mm')}`, 14, y + 7);
}

export function lastAutoTableY(doc: PdfDoc, fallback: number): number {
  return (doc as PdfDoc & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? fallback;
}

export interface DetailTableSpec {
  title: string;
  head: string[];
  body: string[][];
  /** Total records available before any row cap was applied. */
  total: number;
}

/**
 * Render one titled detail table (heading + autoTable + truncation note when
 * the row cap hid records) starting at `startY`, page-breaking first if the
 * heading would land too close to the bottom of the page. Returns the y
 * position below the table/note for the next section.
 */
export function addDetailTable(
  doc: PdfDoc,
  autoTable: AutoTableFn,
  startY: number,
  spec: DetailTableSpec,
): number {
  let y = startY;
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y > pageHeight - 45) {
    doc.addPage();
    y = 16;
  }

  doc.setFontSize(13);
  doc.setTextColor(0);
  doc.text(spec.title, 14, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    head: [spec.head],
    body: spec.body,
    headStyles: TABLE_HEAD_STYLE,
    styles: { fontSize: 8.5, cellPadding: 1.6, overflow: 'linebreak' },
    margin: { left: 14, right: 14 },
  });
  y = lastAutoTableY(doc, y) + 6;

  if (spec.total > spec.body.length) {
    if (y > pageHeight - 18) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(9);
    doc.setTextColor(160, 90, 0);
    doc.text(
      `Showing the most recent ${spec.body.length} of ${spec.total} records — ` +
        `${spec.total - spec.body.length} older record${spec.total - spec.body.length === 1 ? '' : 's'} omitted. ` +
        'Narrow the date range to include them.',
      14,
      y,
      { maxWidth: doc.internal.pageSize.getWidth() - 28 },
    );
    doc.setTextColor(0);
    y += 8;
  }

  return y + 6;
}
