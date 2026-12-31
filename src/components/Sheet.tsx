import { useId, type ReactNode } from 'react';
import { useSheetA11y } from './useSheetA11y';

/**
 * Shared bottom sheet: overlay + panel with dialog semantics, Escape
 * close, focus trap and return-focus (see useSheetA11y). New sheets
 * should use this; existing call sites spread useSheetA11y onto their
 * current markup so their layout is untouched.
 *
 * Accessible name: pass `title` to render a visible heading wired up
 * with aria-labelledby (ids from useId, so stacked sheets never
 * collide), or just `label` for an aria-label-only dialog.
 * `description` renders under the title and is wired as
 * aria-describedby.
 */
export function Sheet({
  open,
  onClose,
  label,
  title,
  description,
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Accessible name for the dialog, e.g. "New calibration record".
   *  Ignored when `title` is given (the heading names the dialog). */
  label: string;
  /** Visible heading; also becomes the dialog's accessible name. */
  title?: string;
  /** Optional visible sub-heading, announced as the description. */
  description?: string;
  className?: string;
  children: ReactNode;
}) {
  const sheetProps = useSheetA11y(open, onClose);
  const uid = useId().replace(/:/g, '');
  const titleId = `kaio-sheet-${uid}-title`;
  const descriptionId = `kaio-sheet-${uid}-description`;
  if (!open) return null;
  return (
    <>
      <div className="sheet-overlay" onClick={onClose} aria-hidden />
      <div
        className={`sheet ${className}`}
        {...sheetProps}
        aria-label={title ? undefined : label}
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
      >
        <div className="sheet-handle" aria-hidden />
        {title && (
          <div className="sheet-head">
            <h2 id={titleId} className="text-lg font-bold" style={{ color: 'var(--text)' }}>
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                {description}
              </p>
            )}
          </div>
        )}
        {children}
      </div>
    </>
  );
}
