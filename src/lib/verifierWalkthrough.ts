/**
 * E4 — interactive verifier walkthrough model (pure, unit-testable).
 *
 * Turns a VerificationPack's sections + detail tables into a searchable,
 * filterable walkthrough a verifier can step through on screen before
 * (or instead of) generating the PDF. Read-only: nothing here writes
 * records, and rows come from the already-minimized pack details, so a
 * minimized pack stays minimized in the walkthrough.
 */
import type { PackDetailTable, PackSection } from './verificationPack';

export type WalkthroughFilter = 'all' | 'with-records' | 'empty' | 'attention';
export type WalkthroughStatus = 'present' | 'empty' | 'attention';

export interface WalkthroughEntry {
  section: PackSection;
  detail: PackDetailTable | null;
  status: WalkthroughStatus;
  /** Why this section needs a verifier's eye (empty when not attention). */
  attentionReasons: string[];
  /** Detail rows matching the current search (all rows when no search). */
  matchedRows: string[][];
}

export interface WalkthroughCounts {
  all: number;
  withRecords: number;
  empty: number;
  attention: number;
}

const ATTENTION_ROW = /out of range|out of limit|expired|not proven|not assessed|not recorded/i;

/**
 * A section needs attention when it carries a corrective action, an
 * unassessed/overdue/expired detail note, or a detail row flagged
 * out-of-range/expired/not-proven/not-recorded. An empty section is
 * reported separately ('empty'), not as attention — no records in a
 * short period can be legitimate, and the verifier decides.
 */
export function walkthroughStatus(
  section: PackSection,
  detail: PackDetailTable | null,
): { status: WalkthroughStatus; reasons: string[] } {
  const reasons: string[] = [];
  if (section.id === 'corrective' && section.count > 0) {
    reasons.push(`${section.count} corrective action${section.count === 1 ? '' : 's'} to review`);
  }
  if (section.detail && /not assessed|overdue|expired/i.test(section.detail)) {
    reasons.push(section.detail);
  }
  if (detail?.rows.some((row) => row.some((cell) => ATTENTION_ROW.test(cell)))) {
    reasons.push('Contains flagged rows (out of range / expired / not proven / not recorded)');
  }
  if (reasons.length > 0) return { status: 'attention', reasons };
  return { status: section.count > 0 ? 'present' : 'empty', reasons };
}

function tokens(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

function matchesAll(haystack: string, toks: string[]): boolean {
  const h = haystack.toLowerCase();
  return toks.every((t) => h.includes(t));
}

/**
 * Filter sections by chip + search. Search tokens must all match:
 * either the section itself (label/detail/id — then every detail row
 * is shown) or an individual detail row (then only matching rows are
 * shown, so searching a recorder/supplier name narrows the evidence).
 */
export function filterWalkthrough(
  sections: readonly PackSection[],
  details: readonly PackDetailTable[],
  query: string,
  filter: WalkthroughFilter,
): WalkthroughEntry[] {
  const detailById = new Map(details.map((d) => [d.id, d]));
  const toks = tokens(query);
  const entries: WalkthroughEntry[] = [];

  for (const section of sections) {
    const detail = detailById.get(section.id) ?? null;
    const { status, reasons } = walkthroughStatus(section, detail);

    if (filter === 'with-records' && section.count === 0) continue;
    if (filter === 'empty' && section.count > 0) continue;
    if (filter === 'attention' && status !== 'attention') continue;

    let matchedRows = detail?.rows ?? [];
    if (toks.length > 0) {
      const sectionText = `${section.id} ${section.label} ${section.detail ?? ''} ${detail?.title ?? ''} ${(detail?.head ?? []).join(' ')}`;
      if (!matchesAll(sectionText, toks)) {
        matchedRows = matchedRows.filter((row) => matchesAll(row.join(' '), toks));
        if (matchedRows.length === 0) continue;
      }
    }

    entries.push({ section, detail, status, attentionReasons: reasons, matchedRows });
  }
  return entries;
}

export function walkthroughCounts(
  sections: readonly PackSection[],
  details: readonly PackDetailTable[],
): WalkthroughCounts {
  const detailById = new Map(details.map((d) => [d.id, d]));
  let withRecords = 0;
  let empty = 0;
  let attention = 0;
  for (const section of sections) {
    if (section.count > 0) withRecords += 1;
    else empty += 1;
    if (walkthroughStatus(section, detailById.get(section.id) ?? null).status === 'attention') {
      attention += 1;
    }
  }
  return { all: sections.length, withRecords, empty, attention };
}
