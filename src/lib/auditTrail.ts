import { load, save } from './storage';
import type { SignOff } from './pinAuth';

/**
 * Append-only local audit trail. Creates, edits, completions and deletions
 * add an entry (who / when / what changed) instead of silently overwriting
 * or removing history.
 */

export interface AuditEntry {
  id: string;
  at: string; // ISO
  who: string;
  signed: boolean;
  module: string; // 'temps' | 'corrective' | 'diary' | 'cleaning' | ...
  refId: string;
  action: 'create' | 'edit' | 'complete' | 'delete';
  detail: string;
}

const AUDIT_KEY = 'kaio-audit-trail-v1';
const MAX_ENTRIES = 2000;

export function listAuditTrail(refId?: string): AuditEntry[] {
  const all = load<AuditEntry[]>(AUDIT_KEY, []);
  // typeof check matters: a stray string entry has a truthy `.at`
  // (String.prototype.at) and would otherwise slip through.
  const entries = Array.isArray(all)
    ? all.filter((e) => e && typeof e === 'object' && typeof e.at === 'string')
    : [];
  return refId ? entries.filter((e) => e.refId === refId) : entries;
}

export interface AuditFilter {
  module?: string; // 'all' or a module id
  action?: 'all' | AuditEntry['action'];
  signedOnly?: boolean;
  query?: string; // matches detail, who, module, refId
}

/** Newest first, filtered. Pure — used by the viewer and tests. */
export function filterAuditTrail(entries: AuditEntry[], filter: AuditFilter = {}): AuditEntry[] {
  const q = filter.query?.trim().toLowerCase();
  return [...entries]
    .sort((a, b) => b.at.localeCompare(a.at))
    .filter((e) => {
      if (filter.module && filter.module !== 'all' && e.module !== filter.module) return false;
      if (filter.action && filter.action !== 'all' && e.action !== filter.action) return false;
      if (filter.signedOnly && !e.signed) return false;
      if (q) {
        const hay = `${e.detail} ${e.who} ${e.module} ${e.refId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
}

export const AUDIT_MODULE_LABELS: Record<string, string> = {
  temps: 'Temperatures',
  corrective: 'Corrective actions',
  diary: 'Daily diary',
  cleaning: 'Cleaning & maintenance',
  'chomp-records': 'Chomp records',
  allergens: 'Allergens & menu',
  menu: 'Menu setup',
  calibration: 'Calibration',
  cooking: 'Cooking validation',
  cooling: 'Cooling records',
  suppliers: 'Suppliers & deliveries',
  complaints: 'Customer complaints',
  incidents: 'Incidents',
  reviews: 'Four-week reviews',
  training: 'Staff training',
  sickness: 'Sickness log',
  'chomp-admin': 'Chomp admin',
  certificates: 'Certificates',
  'closed-days': 'Closed days',
  backup: 'Backup & restore',
  'demo-reset': 'Demo & reset',
};

/** Known audit modules, in viewer-filter order (even before any entry exists). */
export const AUDIT_MODULES: string[] = Object.keys(AUDIT_MODULE_LABELS);

export function auditModuleLabel(module: string): string {
  return AUDIT_MODULE_LABELS[module] || module;
}

export function appendAudit(
  signOff: SignOff,
  module: string,
  refId: string,
  action: AuditEntry['action'],
  detail: string,
): AuditEntry {
  const entry: AuditEntry = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    who: signOff.staffName || 'Recorder',
    signed: signOff.signed,
    module,
    refId,
    action,
    detail,
  };
  save(AUDIT_KEY, [entry, ...listAuditTrail()].slice(0, MAX_ENTRIES));
  return entry;
}
