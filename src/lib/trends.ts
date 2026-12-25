import type { Unit, TemperatureRecord } from '../temp-log/types';
import { isInRange } from './chillerGrid';

/**
 * Temperature trend warnings: spot a unit creeping toward its limit before
 * it fails. Plain-English, advisory only — never fills or changes records.
 */

export interface TrendWarning {
  unitId: string;
  unitName: string;
  severity: 'warn' | 'bad';
  kind: 'out-of-range' | 'creeping' | 'near-limit';
  message: string;
}

interface Reading {
  date: string;
  temp: number;
}

function readingsFor(unit: Unit, records: TemperatureRecord[]): Reading[] {
  return records
    .filter((r) => r.unitId === unit.id && r.temperature !== '' && r.temperature != null)
    .map((r) => ({ date: r.date, temp: parseFloat(r.temperature) }))
    .filter((r) => !isNaN(r.temp))
    .sort((a, b) => a.date.localeCompare(b.date));
}

const fmt = (n: number) => `${Number(n.toFixed(1))}°C`;

/**
 * One warning per unit, highest priority first:
 * out-of-range in last 7 days > creeping up (3 rising readings) >
 * repeatedly within 1°C of the limit.
 */
export function analyseTrends(
  units: Unit[],
  records: TemperatureRecord[],
  today: string,
): TrendWarning[] {
  const warnings: TrendWarning[] = [];
  const cutoff = new Date(`${today}T00:00:00`);
  cutoff.setDate(cutoff.getDate() - 7);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  for (const unit of units) {
    const readings = readingsFor(unit, records);
    if (!readings.length) continue;
    const recent = readings.filter((r) => r.date >= cutoffStr);
    const last3 = readings.slice(-3);

    const badRecent = recent.filter((r) => !isInRange(r.temp, unit));
    if (badRecent.length) {
      const latest = badRecent[badRecent.length - 1];
      warnings.push({
        unitId: unit.id,
        unitName: unit.name,
        severity: 'bad',
        kind: 'out-of-range',
        message: `${unit.name} was out of range ${badRecent.length} time${badRecent.length === 1 ? '' : 's'} in the last 7 days (latest ${fmt(latest.temp)} on ${latest.date}, limit ${fmt(unit.maxTemp)}). Check the unit and your corrective actions.`,
      });
      continue;
    }

    if (last3.length === 3) {
      const [a, b, c] = last3;
      const rising = b.temp > a.temp && c.temp > b.temp;
      const totalRise = c.temp - a.temp;
      if (rising && totalRise >= 1 && c.temp > unit.maxTemp - 2) {
        warnings.push({
          unitId: unit.id,
          unitName: unit.name,
          severity: 'warn',
          kind: 'creeping',
          message: `${unit.name} creeping up: ${fmt(a.temp)} → ${fmt(b.temp)} → ${fmt(c.temp)}, limit ${fmt(unit.maxTemp)}. Worth checking seals, loading and thermostat before it fails.`,
        });
        continue;
      }

      const nearCount = last3.filter((r) => r.temp > unit.maxTemp - 1).length;
      if (nearCount >= 2) {
        warnings.push({
          unitId: unit.id,
          unitName: unit.name,
          severity: 'warn',
          kind: 'near-limit',
          message: `${unit.name} is running close to its ${fmt(unit.maxTemp)} limit (${last3.map((r) => fmt(r.temp)).join(', ')}). A warm day could push it out of range.`,
        });
      }
    }
  }

  return warnings.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'bad' ? -1 : 1));
}
