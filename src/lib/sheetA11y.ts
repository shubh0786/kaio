/**
 * Pure helpers for sheet/modal keyboard behaviour (unit-testable).
 * The React hook that wires these to the DOM lives in
 * src/components/useSheetA11y.ts.
 */

/** Elements that can receive keyboard focus inside a sheet. */
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function isSheetCloseKey(key: string): boolean {
  return key === 'Escape';
}

/**
 * Focus-trap wrap decision for a Tab keypress inside a sheet.
 *
 * Returns the index to focus explicitly, or null to let the browser's
 * natural tab order move focus (the common case mid-sheet).
 *
 * - No focusable elements: null (caller keeps focus on the container).
 * - Focus outside the sheet / on the container (currentIndex < 0):
 *   pull it to the first element, or the last on Shift+Tab.
 * - Tab on the last element wraps to the first; Shift+Tab on the
 *   first wraps to the last.
 */
export function trapTargetIndex({
  count,
  currentIndex,
  shiftKey,
}: {
  count: number;
  currentIndex: number;
  shiftKey: boolean;
}): number | null {
  if (count <= 0) return null;
  if (currentIndex < 0) return shiftKey ? count - 1 : 0;
  if (shiftKey && currentIndex === 0) return count - 1;
  if (!shiftKey && currentIndex === count - 1) return 0;
  return null;
}
