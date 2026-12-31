/**
 * mpiRules — the single shared MPI food-safety rules module.
 *
 * Source: MPI Template Food Control Plan S39-00006 (the brief numbers
 * below are the only limits this module encodes; do not add limits from
 * memory or from competitor apps). Every surface that judges a record —
 * cooking/cooling validation, weekly checks, calibration, reheating,
 * sickness return, allergen state, verification pack, dashboard/today
 * status — must call these helpers instead of re-stating a threshold.
 *
 * Pure and dependency-free (no storage, no DOM, no React) so node:test
 * can compile it directly. Strict TypeScript, no `any`: stored records
 * are untrusted, so inputs are `unknown` and parsed fail-closed —
 * a missing or unparseable value is never a pass.
 *
 * Rules (S39-00006 brief):
 *  - Fridge/chiller: at or below 5°C.
 *  - Cooking tiers: 65°C held 15 min, 70°C held 3 min, 75°C held 30 s.
 *    (The old 70°C/1 min and 65°C/10 min tiers were wrong and are gone;
 *    legacy records recorded against them no longer qualify.)
 *  - Reheating: above 75°C — strictly greater; exactly 75°C fails.
 *  - Cooling: 60→21°C within 2 hours, then 21→5°C within a further
 *    4 hours. All checkpoints (start/mid/end temp + time) are required;
 *    a start-only or otherwise incomplete attempt never passes.
 *  - Thermometer calibration: ice point −1..1°C and boiling point
 *    99..101°C, both inclusive.
 *  - Sickness: return to food work only 48 hours after symptoms stop.
 *  - Proven method: 3 CONSECUTIVE successful qualifying batches.
 *    ASSUMPTION (documented per brief): a non-qualifying proving
 *    attempt resets the streak, and a trial (isProvingRecord === false)
 *    is excluded from proof AND breaks the streak — three batches with
 *    a trial or a failure in between are not three consecutive batches.
 *    An incomplete/start-only cooling attempt likewise resets.
 *  - Weekly checks: incomplete is never a Pass.
 */

export const MPI_TEMPLATE_ID = 'S39-00006';

/** pass / fail / incomplete — incomplete must never render as Pass. */
export type RuleResult = 'pass' | 'fail' | 'incomplete';

/** Parse an untrusted stored value as a finite number, else null. */
export function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const n = Number(value.trim());
  return Number.isFinite(n) ? n : null;
}

/* ------------------------------------------------------------------ */
/* Fridge / chiller                                                    */
/* ------------------------------------------------------------------ */

export const FRIDGE_MAX_C = 5;

/** At or below 5°C passes; missing/unparseable is incomplete, not pass. */
export function assessFridge(tempC: unknown): RuleResult {
  const temp = parseNumber(tempC);
  if (temp === null) return 'incomplete';
  return temp <= FRIDGE_MAX_C ? 'pass' : 'fail';
}

export function fridgeOk(tempC: unknown): boolean {
  return assessFridge(tempC) === 'pass';
}

/* ------------------------------------------------------------------ */
/* Cooking tiers                                                       */
/* ------------------------------------------------------------------ */

export interface CookingTier {
  minTempC: number;
  holdSeconds: number;
}

/** S39-00006 cooking tiers, hottest/shortest first. */
export const COOKING_TIERS: readonly CookingTier[] = [
  { minTempC: 75, holdSeconds: 30 },
  { minTempC: 70, holdSeconds: 3 * 60 },
  { minTempC: 65, holdSeconds: 15 * 60 },
];

export const COOKING_TIERS_LABEL =
  '75°C held 30 seconds, 70°C held 3 minutes, or 65°C held 15 minutes';

/**
 * Hold-key → seconds. Legacy keys ('1m', '2m', '10m') still parse so old
 * records are assessed honestly — they simply no longer meet a tier at
 * 70°C/65°C. New UI must only offer '30s', '3m' and '15m'.
 */
export function cookingHoldSecondsFromKey(holdKey: unknown): number | null {
  switch (holdKey) {
    case '30s': return 30;
    case '1m': return 60;
    case '2m': return 120;
    case '3m': return 180;
    case '10m': return 600;
    case '15m': return 900;
    default: return null;
  }
}

/** Temp + hold meets a cooking tier (missing either never qualifies). */
export function cookingTierMet(tempC: unknown, holdSeconds: unknown): boolean {
  const temp = parseNumber(tempC);
  const hold = parseNumber(holdSeconds);
  if (temp === null || hold === null) return false;
  return COOKING_TIERS.some((tier) => temp >= tier.minTempC && hold >= tier.holdSeconds);
}

export interface CookingAttemptInput {
  finalTemp?: unknown;
  temperature?: unknown;
  holdKey?: unknown;
  timeMinutes?: unknown;
  /** false = trial: excluded from proof and breaks the proven streak. */
  isProvingRecord?: unknown;
}

export function cookingAttemptHoldSeconds(
  attempt: CookingAttemptInput | null | undefined,
): number | null {
  if (!attempt) return null;
  const fromKey = cookingHoldSecondsFromKey(attempt.holdKey);
  if (fromKey !== null) return fromKey;
  const mins = parseNumber(attempt.timeMinutes);
  return mins === null ? null : mins * 60;
}

/** A proving attempt qualifies only if it is not a trial and meets a tier. */
export function cookingAttemptQualifies(
  attempt: CookingAttemptInput | null | undefined,
): boolean {
  if (!attempt || attempt.isProvingRecord === false) return false;
  return cookingTierMet(
    attempt.finalTemp ?? attempt.temperature,
    cookingAttemptHoldSeconds(attempt),
  );
}

/** Weekly cooking check: no temp or no hold is incomplete, never Pass. */
export function weeklyCookingStatus(
  check: CookingAttemptInput | null | undefined,
): RuleResult {
  if (!check) return 'incomplete';
  const temp = parseNumber(check.temperature ?? check.finalTemp);
  const hold = cookingAttemptHoldSeconds(check);
  if (temp === null || hold === null) return 'incomplete';
  return cookingTierMet(temp, hold) ? 'pass' : 'fail';
}

/* ------------------------------------------------------------------ */
/* Reheating                                                           */
/* ------------------------------------------------------------------ */

/** Reheat above 75°C: strictly greater than 75; exactly 75 fails. */
export const REHEAT_ABOVE_C = 75;

export function assessReheat(tempC: unknown): RuleResult {
  const temp = parseNumber(tempC);
  if (temp === null) return 'incomplete';
  return temp > REHEAT_ABOVE_C ? 'pass' : 'fail';
}

export function reheatOk(tempC: unknown): boolean {
  return assessReheat(tempC) === 'pass';
}

/* ------------------------------------------------------------------ */
/* Cooling                                                             */
/* ------------------------------------------------------------------ */

export const COOLING = {
  startC: 60,
  midC: 21,
  firstLegMinutes: 2 * 60,
  endC: 5,
  secondLegMinutes: 4 * 60,
} as const;

export const COOLING_LABEL =
  '60°C → 21°C within 2 hours, then 21°C → 5°C within a further 4 hours';

export interface CoolingAttemptInput {
  startTemp?: unknown;
  startTime?: unknown;
  midTemp?: unknown;
  midTime?: unknown;
  endTemp?: unknown;
  endTime?: unknown;
  /** false = trial: excluded from proof and breaks the proven streak. */
  isProvingRecord?: unknown;
}

function minutesOfDay(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}

/** Minutes from a to b, allowing one midnight crossing; null if absent. */
function elapsedMinutes(a: unknown, b: unknown): number | null {
  const start = minutesOfDay(a);
  const end = minutesOfDay(b);
  if (start === null || end === null) return null;
  const diff = end - start;
  return diff >= 0 ? diff : diff + 1440;
}

export interface CoolingAssessment {
  status: RuleResult;
  checkpointsComplete: boolean;
  firstLegMinutes: number | null;
  secondLegMinutes: number | null;
  problems: string[];
}

/**
 * Cooling assessment with all checkpoints required. Missing any
 * start/mid/end temperature or time is `incomplete` (never pass);
 * complete checkpoints that miss a limit are `fail`. A start below
 * 60°C does not demonstrate the 60→21 leg, so it fails.
 */
export function assessCoolingCheckpoints(
  attempt: CoolingAttemptInput | null | undefined,
): CoolingAssessment {
  const a: CoolingAttemptInput = attempt ?? {};
  const startTemp = parseNumber(a.startTemp);
  const midTemp = parseNumber(a.midTemp);
  const endTemp = parseNumber(a.endTemp);
  const firstLegMinutes = elapsedMinutes(a.startTime, a.midTime);
  const secondLegMinutes = elapsedMinutes(a.midTime, a.endTime);
  const checkpointsComplete =
    startTemp !== null && minutesOfDay(a.startTime) !== null &&
    midTemp !== null && minutesOfDay(a.midTime) !== null &&
    endTemp !== null && minutesOfDay(a.endTime) !== null;

  if (!checkpointsComplete) {
    return {
      status: 'incomplete',
      checkpointsComplete,
      firstLegMinutes,
      secondLegMinutes,
      problems: ['All cooling checkpoints (start, 21°C and 5°C temps and times) are required'],
    };
  }

  const problems: string[] = [];
  if (startTemp < COOLING.startC) problems.push('Start temp below 60°C — 60→21°C leg not shown');
  if (midTemp > COOLING.midC) problems.push('Stage 1 did not reach 21°C');
  if (firstLegMinutes === null || firstLegMinutes > COOLING.firstLegMinutes) {
    problems.push('Stage 1 took over 2 hours');
  }
  if (endTemp > COOLING.endC) problems.push('Stage 2 did not reach 5°C');
  if (secondLegMinutes === null || secondLegMinutes > COOLING.secondLegMinutes) {
    problems.push('Stage 2 took over 4 hours');
  }
  return {
    status: problems.length === 0 ? 'pass' : 'fail',
    checkpointsComplete,
    firstLegMinutes,
    secondLegMinutes,
    problems,
  };
}

export function coolingCheckpointsComplete(
  attempt: CoolingAttemptInput | null | undefined,
): boolean {
  return assessCoolingCheckpoints(attempt).checkpointsComplete;
}

export function coolingAttemptQualifies(
  attempt: CoolingAttemptInput | null | undefined,
): boolean {
  if (!attempt || attempt.isProvingRecord === false) return false;
  return assessCoolingCheckpoints(attempt).status === 'pass';
}

/** Weekly cooling check: incomplete checkpoints are never a Pass. */
export function weeklyCoolingStatus(
  check: CoolingAttemptInput | null | undefined,
): RuleResult {
  return assessCoolingCheckpoints(check).status;
}

/* ------------------------------------------------------------------ */
/* Thermometer calibration                                             */
/* ------------------------------------------------------------------ */

export const CALIBRATION = {
  iceMinC: -1,
  iceMaxC: 1,
  boilingMinC: 99,
  boilingMaxC: 101,
  toleranceC: 1,
} as const;

/** Ice point −1..1°C inclusive. */
export function icePointOk(readingC: unknown): boolean {
  const reading = parseNumber(readingC);
  return reading !== null && reading >= CALIBRATION.iceMinC && reading <= CALIBRATION.iceMaxC;
}

/** Boiling point 99..101°C inclusive (sea level; see altitude variant). */
export function boilingPointOk(readingC: unknown): boolean {
  const reading = parseNumber(readingC);
  return reading !== null &&
    reading >= CALIBRATION.boilingMinC && reading <= CALIBRATION.boilingMaxC;
}

/** Both points in range — a missing reading is not accurate. */
export function calibrationPairOk(iceReadingC: unknown, boilingReadingC: unknown): boolean {
  return icePointOk(iceReadingC) && boilingPointOk(boilingReadingC);
}

/**
 * Within ±1°C of an expected reading (inclusive). Used for the
 * altitude-adjusted boiling point, where expected is below 100°C;
 * at sea level this is exactly the 99..101°C band above.
 */
export function calibrationWithinTolerance(readingC: unknown, expectedC: unknown): boolean {
  const reading = parseNumber(readingC);
  const expected = parseNumber(expectedC);
  return reading !== null && expected !== null &&
    Math.abs(reading - expected) <= CALIBRATION.toleranceC;
}

/* ------------------------------------------------------------------ */
/* Sickness return                                                     */
/* ------------------------------------------------------------------ */

export const SICKNESS_RETURN_HOURS = 48;

function toMillis(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof value !== 'string' || value.trim() === '') return null;
  const t = Date.parse(value.trim());
  return Number.isFinite(t) ? t : null;
}

/**
 * Return to food work is allowed only at or after 48 hours from when
 * symptoms stopped. Exactly 48 hours passes; anything less, or an
 * unparseable time, does not.
 */
export function sicknessReturnOk(symptomsStoppedAt: unknown, returnAt: unknown): boolean {
  const stopped = toMillis(symptomsStoppedAt);
  const back = toMillis(returnAt);
  if (stopped === null || back === null) return false;
  return back - stopped >= SICKNESS_RETURN_HOURS * 60 * 60 * 1000;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Earliest return date (yyyy-MM-dd) for a date-only sickness record:
 * sickness date + 2 calendar days. Date-only records have no symptom-
 * stop time, so this is a minimum gate, not a clearance guarantee —
 * staff must still be 48 hours symptom-free.
 */
export function earliestSicknessReturnDate(sicknessDate: unknown): string | null {
  if (typeof sicknessDate !== 'string') return null;
  const m = DATE_RE.exec(sicknessDate.trim());
  if (!m) return null;
  const base = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!Number.isFinite(base)) return null;
  return new Date(base + SICKNESS_RETURN_HOURS * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

export function sicknessReturnDateOk(sicknessDate: unknown, returnDate: unknown): boolean {
  const earliest = earliestSicknessReturnDate(sicknessDate);
  if (earliest === null || typeof returnDate !== 'string') return false;
  const back = returnDate.trim().slice(0, 10);
  return DATE_RE.test(back) && back >= earliest;
}

/* ------------------------------------------------------------------ */
/* Proven methods: 3 consecutive qualifying batches                    */
/* ------------------------------------------------------------------ */

export const PROVEN_REQUIRED_CONSECUTIVE = 3;

/**
 * Current consecutive-qualifying streak, capped at the required 3 for
 * progress display ("2/3"). Any non-qualifying entry — failure, trial,
 * incomplete/start-only attempt — resets the streak to 0 (see the
 * documented assumption in the header). Attempts are judged in stored
 * order, oldest first, as the components append them.
 */
export function provenStreak<T>(
  attempts: readonly T[] | null | undefined,
  qualifies: (attempt: T) => boolean,
): number {
  let streak = 0;
  for (const attempt of attempts ?? []) {
    streak = qualifies(attempt) ? streak + 1 : 0;
  }
  return Math.min(streak, PROVEN_REQUIRED_CONSECUTIVE);
}

export function isProven<T>(
  attempts: readonly T[] | null | undefined,
  qualifies: (attempt: T) => boolean,
): boolean {
  return provenStreak(attempts, qualifies) >= PROVEN_REQUIRED_CONSECUTIVE;
}

export function cookingProvenStreak(
  attempts: readonly CookingAttemptInput[] | null | undefined,
): number {
  return provenStreak(attempts, cookingAttemptQualifies);
}

export function isCookingProvenRule(
  attempts: readonly CookingAttemptInput[] | null | undefined,
): boolean {
  return cookingProvenStreak(attempts) >= PROVEN_REQUIRED_CONSECUTIVE;
}

export function coolingProvenStreak(
  attempts: readonly CoolingAttemptInput[] | null | undefined,
): number {
  return provenStreak(attempts, coolingAttemptQualifies);
}

export function isCoolingProvenRule(
  attempts: readonly CoolingAttemptInput[] | null | undefined,
): boolean {
  return coolingProvenStreak(attempts) >= PROVEN_REQUIRED_CONSECUTIVE;
}

/* ------------------------------------------------------------------ */
/* Allergens (K02): four states, name-only is never allergen-free      */
/* ------------------------------------------------------------------ */

/**
 * The four allergen states. Precedence: contains > may-contain >
 * reviewed-none > not-assessed. An item with only a name (no lists, no
 * explicit assessment) is `not-assessed` — never "allergen-free".
 */
export type AllergenState = 'not-assessed' | 'reviewed-none' | 'contains' | 'may-contain';

export interface AllergenInput {
  allergens?: unknown;
  mayContain?: unknown;
  /** Explicit review flag; only `true` with empty lists means none. */
  allergensAssessed?: unknown;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
    : [];
}

export function allergenState(item: AllergenInput | null | undefined): AllergenState {
  if (!item) return 'not-assessed';
  if (stringList(item.allergens).length > 0) return 'contains';
  if (stringList(item.mayContain).length > 0) return 'may-contain';
  return item.allergensAssessed === true ? 'reviewed-none' : 'not-assessed';
}

export function allergenStateLabel(item: AllergenInput | null | undefined): string {
  const contains = stringList(item?.allergens);
  const mayContain = stringList(item?.mayContain);
  switch (allergenState(item)) {
    case 'contains':
      return mayContain.length > 0
        ? `Contains: ${contains.join(', ')}; May contain: ${mayContain.join(', ')}`
        : `Contains: ${contains.join(', ')}`;
    case 'may-contain':
      return `May contain: ${mayContain.join(', ')}`;
    case 'reviewed-none':
      return 'Reviewed — none';
    case 'not-assessed':
      return 'Not assessed';
  }
}

export interface AllergenStateCounts {
  total: number;
  'not-assessed': number;
  'reviewed-none': number;
  contains: number;
  'may-contain': number;
}

/** Counts per state; the four states always sum to `total`. */
export function allergenStateCounts(
  items: readonly (AllergenInput | null | undefined)[] | null | undefined,
): AllergenStateCounts {
  const counts: AllergenStateCounts = {
    total: 0, 'not-assessed': 0, 'reviewed-none': 0, contains: 0, 'may-contain': 0,
  };
  for (const item of items ?? []) {
    counts[allergenState(item)] += 1;
    counts.total += 1;
  }
  return counts;
}

/* ------------------------------------------------------------------ */
/* One compliance status (0.5)                                         */
/* ------------------------------------------------------------------ */

/**
 * The one status calculation used by records, dashboard and today:
 * Not started / In progress / Needs action / Complete.
 * Precedence: needs-action beats everything (a failure or overdue item
 * is never hidden behind partial or even full completion), then
 * complete, then in-progress, then not-started. Incomplete work is
 * never Complete.
 */
export type ComplianceStatus = 'not-started' | 'in-progress' | 'needs-action' | 'complete';

export const COMPLIANCE_STATUS_LABELS: Record<ComplianceStatus, string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  'needs-action': 'Needs action',
  complete: 'Complete',
};

export function complianceStatusLabel(status: ComplianceStatus): string {
  return COMPLIANCE_STATUS_LABELS[status];
}

export interface ComplianceCounts {
  total: number;
  completed: number;
  /** Failures / overdue / corrective items needing a person. */
  needsAction?: number;
  /** Work begun but nothing completed yet (e.g. partial diary ticks). */
  started?: boolean;
}

export function complianceStatusFromCounts(counts: ComplianceCounts): ComplianceStatus {
  const total = Math.max(0, Math.floor(counts.total) || 0);
  const completed = Math.max(0, Math.floor(counts.completed) || 0);
  const needsAction = Math.max(0, Math.floor(counts.needsAction ?? 0) || 0);
  if (needsAction > 0) return 'needs-action';
  if (total > 0 && completed >= total) return 'complete';
  if (completed > 0 || counts.started === true) return 'in-progress';
  return 'not-started';
}

const COMPLETE_STATUSES: ReadonlySet<string> = new Set(['completed', 'complete', 'exported']);
const NEEDS_ACTION_STATUSES: ReadonlySet<string> = new Set([
  'overdue', 'failed', 'needs_action', 'needs-action', 'missing',
]);
const PENDING_STATUSES: ReadonlySet<string> = new Set([
  'due', 'draft', 'in-progress', 'in_progress', 'not-started',
]);

/**
 * Status from a list of per-task/per-record statuses (today tasks,
 * record badges). All due with nothing done is Not started; some done
 * with the rest due is In progress; any overdue/failed/needs-action —
 * or any unrecognised status, fail-closed — is Needs action.
 */
export function complianceStatusFromStatuses(
  statuses: readonly (string | null | undefined)[] | null | undefined,
): ComplianceStatus {
  const list = (statuses ?? []).filter(
    (s): s is string => typeof s === 'string' && s !== '',
  );
  if (list.length === 0) return 'not-started';
  let completed = 0;
  let needsAction = 0;
  for (const status of list) {
    if (COMPLETE_STATUSES.has(status)) completed += 1;
    else if (NEEDS_ACTION_STATUSES.has(status)) needsAction += 1;
    else if (!PENDING_STATUSES.has(status)) needsAction += 1; // unknown: fail closed
  }
  return complianceStatusFromCounts({ total: list.length, completed, needsAction });
}

/**
 * Status for a single record badge (recordsStatus). A lone `due`/`draft`
 * or absent badge has no partial-progress information, so it reads
 * Not started; In progress only comes from counts/status lists where
 * partial completion is actually known.
 */
export function complianceStatusFromBadge(
  status: string | null | undefined,
): ComplianceStatus {
  if (status === null || status === undefined || status === '') return 'not-started';
  return complianceStatusFromStatuses([status]);
}
