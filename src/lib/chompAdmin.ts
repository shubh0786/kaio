import { load, save } from './storage';
import { isClosedDay, type ClosedRange } from './closedDays';
import { daysUntil } from './expiry';

/**
 * Chomp-parity admin gaps (workstream 3/3) — ONLY what Kaio did not already
 * have, stored under new `kaio-chomp-*` keys so existing stores are untouched:
 *
 * Already existed (not duplicated here):
 * - SuppliersDeliveries: supplier name/contact/phone/email/products/approved/
 *   notes + MPI registration number/type/verified (10 fields), delivery checks.
 * - expiry.ts: certificate expiry + 30-day alerts (supplier/training/
 *   registration/other) with document evidence.
 * - closedDays.ts + Phase3Cards ClosedDaysCard: one-off closed date ranges.
 * - StaffTraining: staff list, training records (competent, supervisor sign),
 *   sickness log, matrix.
 * - KitchenTaskManager: Food/Equipment/Team/Facility groups, folders,
 *   methodLines, frequency.
 *
 * Added here:
 * - Supplier profile extras (address/website/delivery days/account) taking the
 *   canonical profile to 12+ fields, keyed by the existing supplier id.
 * - Receivers list (who may receive/check deliveries).
 * - Documents in Plan/Task/Staff/Licences/SOP/Menus folders with expiry alerts.
 * - Repeating weekly closed days (e.g. closed every Monday).
 * - Team app/no-app flag; training verify / reassign workflow.
 * - Task templates with Supporting category, Kitchen/FOH segment,
 *   photo Off/Optional/Required and an explicit instructions field.
 *
 * Coordinator notes: register these keys in storageKeys.ts when wiring, and
 * feed `isClosedOn` (ranges + weekly rules) into overdue/verifier maths —
 * until then weekly rules are recorded but not yet excluded from missed-day
 * calculations. Documents are separate from certificates; a later merge could
 * map registration certs -> Licences and training certs -> Staff.
 */

export const CHOMP_ADMIN_KEYS = {
  supplierExtras: 'kaio-chomp-supplier-extras',
  receivers: 'kaio-chomp-receivers',
  documents: 'kaio-chomp-documents',
  closedWeekly: 'kaio-chomp-closed-weekly',
  teamAccess: 'kaio-chomp-team-access',
  trainingReviews: 'kaio-chomp-training-reviews',
  trainingAssignments: 'kaio-chomp-training-assignments',
  taskTemplates: 'kaio-chomp-task-templates',
} as const;

/* ------------------------------------------------------------------ */
/* Suppliers: 12-field canonical profile                               */
/* ------------------------------------------------------------------ */

/**
 * The 12 canonical supplier profile fields. Ten already live on the existing
 * Supplier record in SuppliersDeliveries; `address` and `website` (plus the
 * delivery/account extras below) are the missing ones stored here.
 * `registrationVerified` is a 13th field Kaio already had on top.
 */
export const SUPPLIER_PROFILE_FIELDS = [
  'name', 'contactPerson', 'email', 'phone', 'address', 'website',
  'productsSupplied', 'registrationNumber', 'registrationType', 'approved',
  'deliveryDays', 'notes',
] as const;

export interface SupplierExtras {
  supplierId: string;
  address: string;
  website: string;
  /** e.g. "Mon, Wed, Fri" or "Weekdays before 10am". */
  deliveryDays: string;
  accountNumber: string;
  orderCutoff: string;
}

export function emptySupplierExtras(supplierId: string): SupplierExtras {
  return { supplierId, address: '', website: '', deliveryDays: '', accountNumber: '', orderCutoff: '' };
}

function sanitizeSupplierExtras(raw: unknown): SupplierExtras[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof r.supplierId === 'string' && r.supplierId !== '')
    .map((r) => ({
      supplierId: r.supplierId as string,
      address: str(r.address), website: str(r.website), deliveryDays: str(r.deliveryDays),
      accountNumber: str(r.accountNumber), orderCutoff: str(r.orderCutoff),
    }));
}

export function loadSupplierExtras(): SupplierExtras[] {
  return sanitizeSupplierExtras(load(CHOMP_ADMIN_KEYS.supplierExtras, []));
}

/** Insert or replace the extras for one supplier; returns the new list. */
export function upsertSupplierExtras(list: SupplierExtras[], extras: SupplierExtras): SupplierExtras[] {
  const clean = sanitizeSupplierExtras([extras])[0];
  if (!clean) return list;
  const rest = list.filter((e) => e.supplierId !== clean.supplierId);
  // Drop all-blank rows so the store only holds real extras.
  const blank = !clean.address && !clean.website && !clean.deliveryDays && !clean.accountNumber && !clean.orderCutoff;
  return blank ? rest : [...rest, clean];
}

export function saveSupplierExtras(list: SupplierExtras[]): boolean {
  return save(CHOMP_ADMIN_KEYS.supplierExtras, list);
}

/** How many of the 12 canonical fields are filled for a supplier. */
export function supplierProfileCompleteness(
  supplier: Record<string, unknown>,
  extras: SupplierExtras | undefined,
): { filled: number; total: number; missing: string[] } {
  const merged: Record<string, unknown> = { ...supplier, ...(extras ?? {}) };
  const missing = SUPPLIER_PROFILE_FIELDS.filter((f) => {
    const v = merged[f];
    return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
  });
  return { filled: SUPPLIER_PROFILE_FIELDS.length - missing.length, total: SUPPLIER_PROFILE_FIELDS.length, missing: [...missing] };
}

/* ------------------------------------------------------------------ */
/* Receivers                                                           */
/* ------------------------------------------------------------------ */

export interface Receiver {
  id: string;
  name: string;
  role: string;
  phone: string;
  /** Inactive receivers stay on record but are not offered for new deliveries. */
  active: boolean;
  notes: string;
}

export function sanitizeReceivers(raw: unknown): Receiver[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof r.name === 'string' && r.name.trim() !== '')
    .map((r, i) => ({
      id: typeof r.id === 'string' && r.id ? r.id : `receiver-${i}`,
      name: (r.name as string).trim(),
      role: str(r.role), phone: str(r.phone), notes: str(r.notes),
      active: r.active !== false,
    }));
}

export function loadReceivers(): Receiver[] {
  return sanitizeReceivers(load(CHOMP_ADMIN_KEYS.receivers, []));
}
export function saveReceivers(list: Receiver[]): boolean {
  return save(CHOMP_ADMIN_KEYS.receivers, sanitizeReceivers(list));
}
export function activeReceivers(list: Receiver[]): Receiver[] {
  return list.filter((r) => r.active);
}

/* ------------------------------------------------------------------ */
/* Documents: folders + expiry alerts                                  */
/* ------------------------------------------------------------------ */

export const DOCUMENT_FOLDERS = ['Plan', 'Task', 'Staff', 'Licences', 'SOP', 'Menus'] as const;
export type DocumentFolder = (typeof DOCUMENT_FOLDERS)[number];

export interface AdminDocument {
  id: string;
  folder: DocumentFolder;
  title: string;
  /** yyyy-MM-dd, or '' when the document does not expire. */
  expiryDate: string;
  owner: string;
  notes: string;
  /** Optional external link (Drive/SharePoint/etc.); file evidence stays with certificates. */
  link: string;
}

/**
 * L3: document links are user/restore-supplied and rendered as hrefs, so
 * only https/http/mailto may survive. Anything else (javascript:, data:,
 * vbscript:, protocol-relative, whitespace/control-char smuggling) becomes
 * '' and renders as no link. Returns the trimmed URL or ''.
 */
export function safeDocumentHref(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  // eslint-disable-next-line no-control-regex -- rejecting control chars is the point (L3)
  if (!trimmed || /[\s\u0000-\u001f\u007f]/.test(trimmed)) return '';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return '';
  }
  if (url.protocol === 'https:' || url.protocol === 'http:') {
    return url.hostname ? trimmed : '';
  }
  if (url.protocol === 'mailto:') {
    return url.pathname.includes('@') ? trimmed : '';
  }
  return '';
}

export function sanitizeDocuments(raw: unknown): AdminDocument[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof r.title === 'string' && r.title.trim() !== '')
    .map((r, i) => ({
      id: typeof r.id === 'string' && r.id ? r.id : `document-${i}`,
      folder: (DOCUMENT_FOLDERS as readonly string[]).includes(str(r.folder)) ? (r.folder as DocumentFolder) : 'Plan',
      title: (r.title as string).trim(),
      expiryDate: isDateString(r.expiryDate) ? (r.expiryDate as string) : '',
      owner: str(r.owner), notes: str(r.notes), link: safeDocumentHref(r.link),
    }));
}

export function loadDocuments(): AdminDocument[] {
  return sanitizeDocuments(load(CHOMP_ADMIN_KEYS.documents, []));
}
export function saveDocuments(list: AdminDocument[]): boolean {
  return save(CHOMP_ADMIN_KEYS.documents, sanitizeDocuments(list));
}

export function documentsByFolder(list: AdminDocument[]): Record<DocumentFolder, AdminDocument[]> {
  const grouped = Object.fromEntries(DOCUMENT_FOLDERS.map((f) => [f, [] as AdminDocument[]])) as Record<DocumentFolder, AdminDocument[]>;
  for (const doc of list) grouped[doc.folder].push(doc);
  for (const folder of DOCUMENT_FOLDERS) {
    grouped[folder].sort((a, b) => (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999') || a.title.localeCompare(b.title));
  }
  return grouped;
}

export interface DocumentAlert {
  document: AdminDocument;
  state: 'expired' | 'due-soon';
  daysLeft: number;
  message: string;
}

/** Expired + expiring within `withinDays` (default 30, matching expiry.ts), most urgent first. */
export function documentAlerts(list: AdminDocument[], today: string, withinDays = 30): DocumentAlert[] {
  return list
    .filter((d) => d.expiryDate)
    .map((d): DocumentAlert | null => {
      const daysLeft = daysUntil(d.expiryDate, today);
      if (daysLeft > withinDays) return null;
      const label = `${d.title} (${d.folder})`;
      return {
        document: d,
        state: daysLeft < 0 ? 'expired' : 'due-soon',
        daysLeft,
        message: daysLeft < 0
          ? `${label} expired ${Math.abs(daysLeft)} day${daysLeft === -1 ? '' : 's'} ago (${d.expiryDate}).`
          : daysLeft === 0
            ? `${label} expires today (${d.expiryDate}).`
            : `${label} expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (${d.expiryDate}).`,
      };
    })
    .filter((a): a is DocumentAlert => a !== null)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

/* ------------------------------------------------------------------ */
/* Closed days: repeating weekly rules                                 */
/* (one-off ranges already exist in closedDays.ts)                     */
/* ------------------------------------------------------------------ */

export interface WeeklyClosedRule {
  id: string;
  /** 0 = Sunday … 6 = Saturday (JS getUTCDay convention). */
  weekdays: number[];
  note: string;
  /** Optional yyyy-MM-dd bounds; '' = unbounded. */
  from: string;
  until: string;
}

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function sanitizeWeeklyClosedRules(raw: unknown): WeeklyClosedRule[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && Array.isArray(r.weekdays))
    .map((r, i) => ({
      id: typeof r.id === 'string' && r.id ? r.id : `weekly-closed-${i}`,
      weekdays: [...new Set((r.weekdays as unknown[]).filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))].sort(),
      note: str(r.note),
      from: isDateString(r.from) ? (r.from as string) : '',
      until: isDateString(r.until) ? (r.until as string) : '',
    }))
    .filter((r) => r.weekdays.length > 0);
}

export function loadWeeklyClosedRules(): WeeklyClosedRule[] {
  return sanitizeWeeklyClosedRules(load(CHOMP_ADMIN_KEYS.closedWeekly, []));
}
export function saveWeeklyClosedRules(list: WeeklyClosedRule[]): boolean {
  return save(CHOMP_ADMIN_KEYS.closedWeekly, sanitizeWeeklyClosedRules(list));
}

export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function isWeeklyClosedDay(date: string, rules: WeeklyClosedRule[]): boolean {
  const weekday = weekdayOf(date);
  return rules.some((r) =>
    r.weekdays.includes(weekday) &&
    (!r.from || date >= r.from) &&
    (!r.until || date <= r.until));
}

/** One-off ranges OR weekly rules — the combined check coordinator should wire in. */
export function isClosedOn(date: string, ranges: ClosedRange[], rules: WeeklyClosedRule[]): boolean {
  return isClosedDay(date, ranges) || isWeeklyClosedDay(date, rules);
}

/** Every weekly-closed date in [from, to] inclusive, ascending. */
export function expandWeeklyClosed(from: string, to: string, rules: WeeklyClosedRule[]): string[] {
  const dates: string[] = [];
  if (!isDateString(from) || !isDateString(to) || from > to) return dates;
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end && dates.length <= 3660) {
    const date = cursor.toISOString().slice(0, 10);
    if (isWeeklyClosedDay(date, rules)) dates.push(date);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

/* ------------------------------------------------------------------ */
/* Team: app / no-app flag                                             */
/* ------------------------------------------------------------------ */

export interface TeamAccess {
  staffId: string;
  /** True = uses the Kaio app themselves; false = no-app (manager records for them). */
  hasApp: boolean;
  inviteStatus: 'not-invited' | 'invited' | 'active';
}

export function sanitizeTeamAccess(raw: unknown): TeamAccess[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof r.staffId === 'string' && r.staffId !== '')
    .map((r) => ({
      staffId: r.staffId as string,
      hasApp: r.hasApp === true,
      inviteStatus: r.inviteStatus === 'invited' || r.inviteStatus === 'active' ? r.inviteStatus : 'not-invited',
    }));
}

export function loadTeamAccess(): TeamAccess[] {
  return sanitizeTeamAccess(load(CHOMP_ADMIN_KEYS.teamAccess, []));
}
export function saveTeamAccess(list: TeamAccess[]): boolean {
  return save(CHOMP_ADMIN_KEYS.teamAccess, sanitizeTeamAccess(list));
}

/** Access for a staff member; unknown staff default to no-app / not-invited. */
export function teamAccessFor(list: TeamAccess[], staffId: string): TeamAccess {
  return list.find((a) => a.staffId === staffId) ?? { staffId, hasApp: false, inviteStatus: 'not-invited' };
}

export function upsertTeamAccess(list: TeamAccess[], access: TeamAccess): TeamAccess[] {
  return [...list.filter((a) => a.staffId !== access.staffId), access];
}

/* ------------------------------------------------------------------ */
/* Training: verify / reassign                                         */
/* (records themselves already exist in StaffTraining)                 */
/* ------------------------------------------------------------------ */

export type TrainingReviewStatus = 'pending' | 'verified' | 'reassigned';

export interface TrainingReview {
  trainingId: string;
  status: TrainingReviewStatus;
  verifiedBy: string;
  verifiedAt: string; // ISO timestamp, '' until verified
  reassignedToStaffId: string;
  note: string;
}

export interface TrainingAssignment {
  id: string;
  staffId: string;
  topic: string;
  assignedBy: string;
  assignedAt: string; // ISO timestamp
  dueDate: string; // yyyy-MM-dd or ''
  status: 'pending' | 'done';
  /** Training record this assignment came from, when created by reassign. */
  sourceTrainingId: string;
  /** ISO timestamp when marked complete ('' while pending). */
  completedAt: string;
  completedBy: string;
  /** Training record created/updated on completion (pending verification). */
  trainingId: string;
}

export function sanitizeTrainingReviews(raw: unknown): TrainingReview[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof r.trainingId === 'string' && r.trainingId !== '')
    .map((r) => ({
      trainingId: r.trainingId as string,
      status: r.status === 'verified' || r.status === 'reassigned' ? r.status : 'pending',
      verifiedBy: str(r.verifiedBy), verifiedAt: str(r.verifiedAt),
      reassignedToStaffId: str(r.reassignedToStaffId), note: str(r.note),
    }));
}

export function sanitizeTrainingAssignments(raw: unknown): TrainingAssignment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof r.staffId === 'string' && typeof r.topic === 'string' && r.topic.trim() !== '')
    .map((r, i) => ({
      id: typeof r.id === 'string' && r.id ? r.id : `assignment-${i}`,
      staffId: r.staffId as string,
      topic: (r.topic as string).trim(),
      assignedBy: str(r.assignedBy), assignedAt: str(r.assignedAt),
      dueDate: isDateString(r.dueDate) ? (r.dueDate as string) : '',
      status: r.status === 'done' ? 'done' : 'pending',
      sourceTrainingId: str(r.sourceTrainingId),
      completedAt: str(r.completedAt), completedBy: str(r.completedBy),
      trainingId: str(r.trainingId),
    }));
}

export function loadTrainingReviews(): TrainingReview[] {
  return sanitizeTrainingReviews(load(CHOMP_ADMIN_KEYS.trainingReviews, []));
}
export function saveTrainingReviews(list: TrainingReview[]): boolean {
  return save(CHOMP_ADMIN_KEYS.trainingReviews, sanitizeTrainingReviews(list));
}
export function loadTrainingAssignments(): TrainingAssignment[] {
  return sanitizeTrainingAssignments(load(CHOMP_ADMIN_KEYS.trainingAssignments, []));
}
export function saveTrainingAssignments(list: TrainingAssignment[]): boolean {
  return save(CHOMP_ADMIN_KEYS.trainingAssignments, sanitizeTrainingAssignments(list));
}

export function reviewFor(list: TrainingReview[], trainingId: string): TrainingReview {
  return list.find((r) => r.trainingId === trainingId)
    ?? { trainingId, status: 'pending', verifiedBy: '', verifiedAt: '', reassignedToStaffId: '', note: '' };
}

/** Mark a training record verified by a manager. Pure: returns the new list. */
export function verifyTraining(list: TrainingReview[], trainingId: string, verifiedBy: string, nowIso: string): TrainingReview[] {
  const review: TrainingReview = {
    trainingId, status: 'verified', verifiedBy: verifiedBy.trim(), verifiedAt: nowIso,
    reassignedToStaffId: '', note: reviewFor(list, trainingId).note,
  };
  return [...list.filter((r) => r.trainingId !== trainingId), review];
}

/**
 * Reassign a training topic to another staff member: the original record is
 * marked reassigned and a fresh pending assignment is created for the new
 * person. Pure: returns both new lists.
 */
export function reassignTraining(
  reviews: TrainingReview[],
  assignments: TrainingAssignment[],
  input: { trainingId: string; topic: string; toStaffId: string; assignedBy: string; nowIso: string; dueDate?: string; assignmentId: string },
): { reviews: TrainingReview[]; assignments: TrainingAssignment[] } {
  const review: TrainingReview = {
    trainingId: input.trainingId, status: 'reassigned', verifiedBy: '', verifiedAt: '',
    reassignedToStaffId: input.toStaffId, note: reviewFor(reviews, input.trainingId).note,
  };
  const assignment: TrainingAssignment = {
    id: input.assignmentId, staffId: input.toStaffId, topic: input.topic.trim(),
    assignedBy: input.assignedBy.trim(), assignedAt: input.nowIso,
    dueDate: input.dueDate && isDateString(input.dueDate) ? input.dueDate : '',
    status: 'pending', sourceTrainingId: input.trainingId,
    completedAt: '', completedBy: '', trainingId: '',
  };
  return {
    reviews: [...reviews.filter((r) => r.trainingId !== input.trainingId), review],
    assignments: [...assignments, assignment],
  };
}

export function pendingAssignmentsFor(list: TrainingAssignment[], staffId: string): TrainingAssignment[] {
  return list.filter((a) => a.staffId === staffId && a.status === 'pending');
}

/** Due-soon window for training assignments (days, inclusive). */
export const ASSIGNMENT_DUE_SOON_DAYS = 7;

export type AssignmentState = 'overdue' | 'due-soon' | 'pending' | 'done';

export function assignmentState(a: TrainingAssignment, today: string): AssignmentState {
  if (a.status === 'done') return 'done';
  if (!a.dueDate) return 'pending';
  const days = daysUntil(a.dueDate, today);
  if (days < 0) return 'overdue';
  if (days <= ASSIGNMENT_DUE_SOON_DAYS) return 'due-soon';
  return 'pending';
}

export interface AssignmentCounts { pending: number; overdue: number; dueSoon: number; done: number }

export function assignmentCounts(list: TrainingAssignment[], today: string): AssignmentCounts {
  const counts: AssignmentCounts = { pending: 0, overdue: 0, dueSoon: 0, done: 0 };
  for (const a of list) {
    const state = assignmentState(a, today);
    if (state === 'done') counts.done++;
    else {
      counts.pending++;
      if (state === 'overdue') counts.overdue++;
      if (state === 'due-soon') counts.dueSoon++;
    }
  }
  return counts;
}

/** Pending assignments, most urgent first (overdue, then due date, no-date last). */
export function sortedPendingAssignments(list: TrainingAssignment[], today: string): TrainingAssignment[] {
  const rank = (a: TrainingAssignment) => {
    const state = assignmentState(a, today);
    return state === 'overdue' ? 0 : state === 'due-soon' ? 1 : 2;
  };
  return list
    .filter((a) => a.status === 'pending')
    .sort((x, y) => rank(x) - rank(y)
      || (x.dueDate || '9999-12-31').localeCompare(y.dueDate || '9999-12-31')
      || x.topic.localeCompare(y.topic));
}

/** Create a direct assignment. Pure; throws a user-ready message on bad input. */
export function createAssignment(input: {
  id: string; staffId: string; topic: string; assignedBy: string;
  nowIso: string; dueDate?: string;
}): TrainingAssignment {
  if (!input.staffId) throw new Error('Choose a staff member first.');
  if (!input.topic.trim()) throw new Error('Choose a training topic first.');
  if (input.dueDate && !isDateString(input.dueDate)) {
    throw new Error('Due date must be a real date in dd/mm/yyyy format.');
  }
  return {
    id: input.id, staffId: input.staffId, topic: input.topic.trim(),
    assignedBy: input.assignedBy.trim(), assignedAt: input.nowIso,
    dueDate: input.dueDate ?? '', status: 'pending', sourceTrainingId: '',
    completedAt: '', completedBy: '', trainingId: '',
  };
}

/** Mark an assignment complete and link its training record. Pure. */
export function completeAssignment(
  list: TrainingAssignment[], id: string,
  input: { completedBy: string; nowIso: string; trainingId: string },
): TrainingAssignment[] {
  return list.map((a) => (a.id === id && a.status === 'pending'
    ? { ...a, status: 'done' as const, completedAt: input.nowIso, completedBy: input.completedBy.trim(), trainingId: input.trainingId }
    : a));
}

/* ------------------------------------------------------------------ */
/* Task Manager templates                                              */
/* (KitchenTaskManager already had Food/Equipment/Team/Facility +     */
/*  methodLines; Supporting, segment, photo policy and an explicit    */
/*  instructions field were missing)                                   */
/* ------------------------------------------------------------------ */

export const TASK_CATEGORIES = ['Food', 'Equipment', 'Team', 'Facility', 'Supporting'] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export const TASK_SEGMENTS = ['Kitchen', 'FOH'] as const;
export type TaskSegment = (typeof TASK_SEGMENTS)[number];

export const PHOTO_REQUIREMENTS = ['off', 'optional', 'required'] as const;
export type PhotoRequirement = (typeof PHOTO_REQUIREMENTS)[number];
export const PHOTO_REQUIREMENT_LABELS: Record<PhotoRequirement, string> = {
  off: 'Off', optional: 'Optional', required: 'Required',
};

export interface AdminTaskTemplate {
  id: string;
  name: string;
  category: TaskCategory;
  segment: TaskSegment;
  photoRequirement: PhotoRequirement;
  instructions: string;
  frequencyLabel: string;
  active: boolean;
}

export function sanitizeTaskTemplates(raw: unknown): AdminTaskTemplate[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof r.name === 'string' && r.name.trim() !== '')
    .map((r, i) => ({
      id: typeof r.id === 'string' && r.id ? r.id : `task-template-${i}`,
      name: (r.name as string).trim(),
      category: (TASK_CATEGORIES as readonly string[]).includes(str(r.category)) ? (r.category as TaskCategory) : 'Food',
      segment: r.segment === 'FOH' ? 'FOH' : 'Kitchen',
      photoRequirement: (PHOTO_REQUIREMENTS as readonly string[]).includes(str(r.photoRequirement))
        ? (r.photoRequirement as PhotoRequirement) : 'off',
      instructions: str(r.instructions),
      frequencyLabel: str(r.frequencyLabel),
      active: r.active !== false,
    }));
}

export function loadTaskTemplates(): AdminTaskTemplate[] {
  return sanitizeTaskTemplates(load(CHOMP_ADMIN_KEYS.taskTemplates, []));
}
export function saveTaskTemplates(list: AdminTaskTemplate[]): boolean {
  return save(CHOMP_ADMIN_KEYS.taskTemplates, sanitizeTaskTemplates(list));
}

/** A completion satisfies the template's photo policy. */
export function photoSatisfied(template: Pick<AdminTaskTemplate, 'photoRequirement'>, hasPhoto: boolean): boolean {
  return template.photoRequirement !== 'required' || hasPhoto;
}

export function tasksByCategory(list: AdminTaskTemplate[]): Record<TaskCategory, AdminTaskTemplate[]> {
  const grouped = Object.fromEntries(TASK_CATEGORIES.map((c) => [c, [] as AdminTaskTemplate[]])) as Record<TaskCategory, AdminTaskTemplate[]>;
  for (const task of list) grouped[task.category].push(task);
  return grouped;
}

/* ------------------------------------------------------------------ */

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function isDateString(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}
