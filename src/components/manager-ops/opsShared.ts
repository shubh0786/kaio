import { useCallback, useRef, useState } from 'react';
import { load, save } from '../../lib/storage';
import { appendAudit } from '../../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../../lib/pinAuth';
import { deleteListItemWithUndo } from '../../lib/undoDelete';

/**
 * Shared plumbing for the manager-ops panels (roster / prep / stock /
 * labels / waste). Same patterns as the rest of Kaio: localStorage lists,
 * undoable deletes, and audit entries stamped with the PIN session when one
 * is signed in (otherwise the recorder name, unsigned). Manager ops lives
 * outside Staff mode, so there is no extra PIN prompt here — the manager
 * PIN already gates leaving Staff mode.
 */

export const OPS_AUDIT_MODULE = 'manager-ops';

/** Who is acting: PIN-signed staff member if a session is live, else recorder. */
export function actorName(recorder: string): string {
  return pinSessionSignOff()?.staffName || recorder.trim() || 'Manager';
}

export function opsAudit(
  recorder: string,
  action: 'create' | 'edit' | 'complete' | 'delete',
  refId: string,
  detail: string,
): void {
  appendAudit(pinSessionSignOff() ?? unsignedSignOff(actorName(recorder)), OPS_AUDIT_MODULE, refId, action, detail);
}

/** localStorage-backed list, sanitised on load, persisted on every change. */
export function useOpsList<T extends { id: string }>(
  key: string,
  sanitize: (raw: unknown) => T[],
): { items: T[]; persist: (next: T[]) => void; itemsRef: React.RefObject<T[]> } {
  const [items, setItems] = useState<T[]>(() => sanitize(load(key, [])));
  const itemsRef = useRef(items);
  const persist = useCallback((next: T[]) => {
    itemsRef.current = next;
    setItems(next);
    save(key, next);
  }, [key]);
  return { items, persist, itemsRef };
}

/** Undoable delete + audit, matching Suppliers/Menu screens. */
export function deleteOpsItem<T extends { id: string }>(opts: {
  label: string;
  id: string;
  getItems: () => T[];
  persist: (next: T[]) => void;
  recorder: string;
  detail: string;
}): void {
  deleteListItemWithUndo({
    label: opts.label,
    id: opts.id,
    getItems: opts.getItems,
    persist: opts.persist,
    onDelete: (removed) => opsAudit(opts.recorder, 'delete', removed.id, opts.detail),
    onUndo: (removed) => opsAudit(opts.recorder, 'create', removed.id, `Restored (undo delete): ${opts.detail}`),
  });
}

/** Number input value → number, or null when blank/invalid. */
export function parseNum(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

