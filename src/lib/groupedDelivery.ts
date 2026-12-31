import {
  receivingIssues,
  type GroupedDeliveryCheck,
  type ReceivingItem,
} from './chompRecords';

/**
 * Simple grouped delivery flow (Delivery arrived): an expected order is
 * auto-grouped Frozen / Chilled / Dry and checked as three groups, not
 * item-by-item temperatures:
 *  - Frozen: one "solid? Yes / Problem" answer for the group.
 *  - Chilled: probe ONE named item (≤5°C) + use-by OK + packaging OK.
 *    Over 5°C needs a corrective action and a 2- or 4-hour recheck.
 *  - Dry: count the items and confirm.
 * Exceptions stay per item: untick an item and mark it short, damaged
 * or missing (photo required, via the usual anything-wrong rules).
 * Hot / live-shellfish deliveries are NOT grouped — their limits differ
 * (≥60°C / ≤10°C), so they keep the per-item form.
 */

export type DeliveryGroupKey = 'frozen' | 'chilled' | 'dry';

export interface DeliveryGroups {
  frozen: ReceivingItem[];
  chilled: ReceivingItem[];
  dry: ReceivingItem[];
  /** Hot / live-shellfish — grouped flow does not apply. */
  other: ReceivingItem[];
}

export function groupDeliveryItems(items: ReceivingItem[]): DeliveryGroups {
  const groups: DeliveryGroups = { frozen: [], chilled: [], dry: [], other: [] };
  for (const item of items) {
    if (!item.name.trim()) continue;
    if (item.storageClass === 'frozen') groups.frozen.push(item);
    else if (item.storageClass === 'chilled') groups.chilled.push(item);
    else if (item.storageClass === 'dry' || item.storageClass === 'ambient') groups.dry.push(item);
    else groups.other.push(item);
  }
  return groups;
}

/** Grouped flow only when every named item is Frozen, Chilled or Dry. */
export function isGroupableDelivery(items: ReceivingItem[]): boolean {
  const groups = groupDeliveryItems(items);
  return groups.other.length === 0
    && groups.frozen.length + groups.chilled.length + groups.dry.length > 0;
}

export interface GroupedDeliveryState {
  /** Frozen group: solid? true = Yes, false = Problem, null = unanswered. */
  frozenSolid: boolean | null;
  /** The ONE chilled item probed; '' = auto (first chilled item present). */
  probeItemId: string;
  chilledTempC: number | null;
  chilledUseByOk: boolean | null;
  chilledPackagingOk: boolean | null;
  /** Over-5°C recheck: 2 or 4 hours. */
  recheckHours: 2 | 4 | null;
  dryCounted: boolean;
}

export const emptyGroupedDeliveryState = (): GroupedDeliveryState => ({
  frozenSolid: null,
  probeItemId: '',
  chilledTempC: null,
  chilledUseByOk: null,
  chilledPackagingOk: null,
  recheckHours: null,
  dryCounted: false,
});

const present = (items: ReceivingItem[]) => items.filter((i) => i.condition !== 'missing');

/** The named item actually probed: the chosen one, else first chilled present. */
export function effectiveProbeItem(
  items: ReceivingItem[],
  state: GroupedDeliveryState,
): ReceivingItem | null {
  const chilled = present(groupDeliveryItems(items).chilled);
  return chilled.find((i) => i.id === state.probeItemId) ?? chilled[0] ?? null;
}

/**
 * Stamp the group answers onto the items for the saved record: the frozen
 * answer applies to every frozen item present; the probe temperature is
 * recorded ONLY on the one named probed item (never copied to the rest).
 */
export function applyGroupedChecks(
  items: ReceivingItem[],
  state: GroupedDeliveryState,
): ReceivingItem[] {
  const probe = effectiveProbeItem(items, state);
  return items.map((item) => {
    if (item.condition === 'missing') return { ...item, tempC: null };
    if (item.storageClass === 'frozen') {
      return { ...item, frozenFirm: state.frozenSolid, tempC: null };
    }
    if (item.storageClass === 'chilled') {
      return { ...item, tempC: probe && item.id === probe.id ? state.chilledTempC : null };
    }
    if (item.storageClass === 'dry' || item.storageClass === 'ambient') {
      return { ...item, tempC: null };
    }
    return item;
  });
}

/** Out-of-limit / exception issues for the grouped check (drives corrective + photo). */
export function groupedDeliveryIssues(
  items: ReceivingItem[],
  state: GroupedDeliveryState,
): string[] {
  const issues = receivingIssues(applyGroupedChecks(items, state));
  const probe = effectiveProbeItem(items, state);
  if (state.chilledUseByOk === false) {
    issues.push(`Chilled use-by not OK${probe ? ` (${probe.name.trim()})` : ''}`);
  }
  if (state.chilledPackagingOk === false) {
    issues.push(`Chilled packaging not OK${probe ? ` (${probe.name.trim()})` : ''}`);
  }
  return issues;
}

export interface GroupedProgress {
  frozen: boolean;
  chilled: boolean;
  dry: boolean;
  done: boolean;
}

/** Per-group completion for the Done summary (empty groups count as done). */
export function groupedProgress(
  items: ReceivingItem[],
  state: GroupedDeliveryState,
): GroupedProgress {
  const groups = groupDeliveryItems(items);
  const frozen = present(groups.frozen).length === 0 || state.frozenSolid !== null;
  const chilledPresent = present(groups.chilled).length > 0;
  const chilled = !chilledPresent || (
    state.chilledTempC !== null
    && state.chilledUseByOk !== null
    && state.chilledPackagingOk !== null
    && (state.chilledTempC <= 5 || state.recheckHours !== null)
  );
  const dry = present(groups.dry).length === 0 || state.dryCounted;
  return { frozen, chilled, dry, done: frozen && chilled && dry };
}

/** The grouped check as stored on the receiving record, with who/when. */
export function toGroupedDeliveryCheck(
  items: ReceivingItem[],
  state: GroupedDeliveryState,
  completedBy: string,
  completedAt: string,
): GroupedDeliveryCheck {
  const probe = effectiveProbeItem(items, state);
  return {
    frozenSolid: state.frozenSolid,
    chilledProbeItemId: probe?.id ?? '',
    chilledProbeItemName: probe?.name.trim() ?? '',
    chilledTempC: state.chilledTempC,
    chilledUseByOk: state.chilledUseByOk,
    chilledPackagingOk: state.chilledPackagingOk,
    recheckHours: state.chilledTempC !== null && state.chilledTempC > 5 ? state.recheckHours : null,
    dryCounted: state.dryCounted,
    completedBy,
    completedAt,
  };
}
