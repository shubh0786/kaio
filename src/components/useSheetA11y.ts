import { useEffect, useRef, type RefObject } from 'react';
import { FOCUSABLE_SELECTOR, isSheetCloseKey, trapTargetIndex } from '../lib/sheetA11y';

/**
 * Shared sheet/modal accessibility behaviour (audit 2026-12-28 §6):
 * role="dialog" + aria-modal, Escape to close, Tab focus trap, focus
 * moved into the sheet on open and returned to the opener on close.
 *
 * Usage — call unconditionally at the top of the component that owns
 * the sheet, spread the result onto the sheet element, and give the
 * sheet an accessible name (aria-label / aria-labelledby):
 *
 *   const sheetProps = useSheetA11y(showSheet, () => setShowSheet(false));
 *   {showSheet && (
 *     <>
 *       <div className="sheet-overlay" onClick={close} aria-hidden />
 *       <div className="sheet" {...sheetProps} aria-label="New record">
 *         …
 *       </div>
 *     </>
 *   )}
 *
 * Sheets mounted only while open (About, backup, PIN prompt) pass
 * `true` for open; unmounting runs the same close cleanup.
 *
 * Initial focus goes to the sheet container, not the first field, so
 * touch staff don't get the on-screen keyboard thrown over the sheet
 * and screen readers announce the dialog name first. If something
 * inside already took focus (autoFocus), it is left alone.
 */

// Stack of open sheets so only the topmost one answers Escape/Tab
// (e.g. a PIN prompt opened over a record sheet).
const openSheets: object[] = [];

export interface SheetA11yProps<T extends HTMLElement> {
  ref: RefObject<T | null>;
  role: 'dialog';
  'aria-modal': true;
  tabIndex: -1;
}

export function useSheetA11y<T extends HTMLElement = HTMLDivElement>(
  open: boolean,
  onClose: () => void,
  options?: {
    closeOnEscape?: boolean;
    /** Element to refocus on close when the opener unmounts while
     *  the sheet is open (e.g. a FAB replaced by its panel). */
    returnFocusRef?: RefObject<HTMLElement | null>;
  },
): SheetA11yProps<T> {
  const ref = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  // Latest close handler without re-running the trap effect (callers
  // pass inline arrows that change identity every render).
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const closeOnEscape = options?.closeOnEscape ?? true;
  const returnFocusRef = options?.returnFocusRef;

  useEffect(() => {
    if (!open) return;
    const container = ref.current;
    if (!container) return;

    const token = {};
    openSheets.push(token);
    const isTopmost = () => openSheets[openSheets.length - 1] === token;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement &&
      !container.contains(document.activeElement)
        ? document.activeElement
        : null;

    // Move focus in unless an autoFocus field already claimed it.
    if (!container.contains(document.activeElement)) {
      container.focus({ preventScroll: true });
    }

    const focusable = (): HTMLElement[] =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) =>
          !el.hasAttribute('disabled') &&
          el.getAttribute('aria-hidden') !== 'true' &&
          el.offsetParent !== null,
      );

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopmost() || event.defaultPrevented) return;
      if (closeOnEscape && isSheetCloseKey(event.key)) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) {
        // Nothing to tab to: keep focus on the dialog itself.
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const currentIndex = items.indexOf(document.activeElement as HTMLElement);
      const target = trapTargetIndex({
        count: items.length,
        currentIndex,
        shiftKey: event.shiftKey,
      });
      if (target !== null) {
        event.preventDefault();
        items[target].focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const index = openSheets.indexOf(token);
      if (index >= 0) openSheets.splice(index, 1);
      // Return focus to the opener, unless focus has deliberately
      // moved somewhere else in the meantime (another sheet, toast).
      const active = document.activeElement;
      const focusStillOurs =
        active === document.body || active === container || container.contains(active);
      // Deliberately read at cleanup time: the opener may have
      // remounted as a new node while the sheet was open.
      const returnNode = returnFocusRef?.current; // eslint-disable-line react-hooks/exhaustive-deps -- read at cleanup by design, see above
      const returnTarget = returnNode?.isConnected ? returnNode : previouslyFocused;
      if (focusStillOurs && returnTarget?.isConnected) {
        returnTarget.focus({ preventScroll: true });
      }
    };
  }, [open, closeOnEscape, returnFocusRef]);

  return { ref, role: 'dialog', 'aria-modal': true, tabIndex: -1 };
}
