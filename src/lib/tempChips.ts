import type { Unit } from '../temp-log/types';

/**
 * Smart temperature chips (automation move 2).
 *
 * Old carousel: whole degrees centred on the critical limit (max temp), so a
 * fridge offered 1°…9° — staff either rounded their real reading (3.5° → 3°
 * or 4°) or typed the exact value. These chips are centred on the unit's
 * NORMAL range instead, with 0.5° steps where readings actually land, the
 * safe limit still present, and out-of-range values on both ends so a
 * failure is just as tappable as a pass. Exact entry stays available for
 * anything between/off the chips.
 *
 * Fridge  (0…5):     -1, 1, 2, 3, 3.5, 4, 4.5, 5, 6
 * Chiller (-2…2):    -3, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3
 * Freezer (-25…-18): -26, -23, -21, -20.5, -20, -19.5, -19, -18, -16
 */

const PRESETS: { min: number; max: number; chips: number[] }[] = [
  { min: 0, max: 5, chips: [-1, 1, 2, 3, 3.5, 4, 4.5, 5, 6] },
  { min: -2, max: 2, chips: [-3, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3] },
  { min: -25, max: -18, chips: [-26, -23, -21, -20.5, -20, -19.5, -19, -18, -16] },
];

const round1 = (n: number) => Math.round(n * 10) / 10;
const roundHalf = (n: number) => Math.round(n * 2) / 2;

/**
 * Chips for any unit. Known presets get hand-tuned sets; custom ranges get
 * the same shape generated around a normal centre (~65% up the safe range,
 * e.g. 3.5° for a 0–5 fridge, −20° for a freezer): coarse steps at the
 * edges, 0.5° steps around the centre, limit included, one out-of-range
 * value beyond each end.
 */
export function smartTempChips(unit: Unit): number[] {
  const preset = PRESETS.find((p) => p.min === unit.minTemp && p.max === unit.maxTemp);
  if (preset) return [...preset.chips];

  const min = Number.isFinite(unit.minTemp) ? unit.minTemp : 0;
  const max = Number.isFinite(unit.maxTemp) ? unit.maxTemp : 5;
  const span = max - min;
  if (!(span > 0)) return [round1(min)];

  const step = span <= 8 ? 1 : span <= 16 ? 2 : 5;
  const decimalStep = step >= 5 ? 1 : 0.5;
  const centre = roundHalf(min + span * 0.65);

  const values = [
    min - step,
    min + step,
    centre - step,
    centre - decimalStep,
    centre,
    centre + decimalStep,
    centre + step,
    max,
    max + step,
  ].map(round1);

  // Sorted, de-duplicated (narrow ranges collapse some positions together).
  return [...new Set(values)].sort((a, b) => a - b);
}

/** Chip label: whole degrees stay whole (3°), halves show (3.5°). */
export function formatTempChip(n: number): string {
  return `${Number.isInteger(n) ? n : n.toFixed(1)}°`;
}

/**
 * The chip matching the unit's last recorded temperature, if one is on the
 * chip set — used to ring/highlight it so staff can spot "same as last
 * time" at a glance without it being pre-selected for them.
 */
export function lastValueChip(unit: Unit, lastValue: number | null | undefined): number | null {
  if (lastValue === null || lastValue === undefined || isNaN(lastValue)) return null;
  const match = smartTempChips(unit).find((n) => Math.abs(n - lastValue) < 0.05);
  return match ?? null;
}
