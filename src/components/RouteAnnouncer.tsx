import { useEffect, useState, type MouseEvent } from 'react';

/**
 * Screen-reader route announcer: view changes in this hash-routed app
 * don't move focus or announce themselves, so keyboard/SR staff get
 * no signal that the screen changed. Render once with the current
 * view's label; each change is announced politely.
 */
export function RouteAnnouncer({ label }: { label: string }) {
  const [announced, setAnnounced] = useState('');
  useEffect(() => {
    // Brief delay so the new screen is in the accessibility tree
    // before the announcement lands.
    const timer = setTimeout(() => setAnnounced(label), 60);
    return () => clearTimeout(timer);
  }, [label]);
  return (
    <p className="sr-only" role="status" aria-live="polite">
      {announced}
    </p>
  );
}

/**
 * Skip link to the main content. Hash routing means a plain
 * href="#kaio-main" click would rewrite the route hash, so the click
 * is intercepted and focus/scroll are moved programmatically.
 * Styling (.kaio-skip-link in index.css) keeps it hidden until focused.
 */
export function SkipLink({ targetId = 'kaio-main' }: { targetId?: string }) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const target = document.getElementById(targetId);
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView();
  };
  return (
    <a href={`#${targetId}`} className="kaio-skip-link" onClick={onClick}>
      Skip to main content
    </a>
  );
}
