import type { ReactNode } from 'react';
import { useSheetA11y } from './useSheetA11y';

/**
 * Shared bottom sheet: overlay + panel with dialog semantics, Escape
 * close, focus trap and return-focus (see useSheetA11y). New sheets
 * should use this; existing call sites spread useSheetA11y onto their
 * current markup so their layout is untouched.
 */
export function Sheet({
  open,
  onClose,
  label,
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Accessible name for the dialog, e.g. "New calibration record". */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const sheetProps = useSheetA11y(open, onClose);
  if (!open) return null;
  return (
    <>
      <div className="sheet-overlay" onClick={onClose} aria-hidden />
      <div className={`sheet ${className}`} {...sheetProps} aria-label={label}>
        <div className="sheet-handle" />
        {children}
      </div>
    </>
  );
}
