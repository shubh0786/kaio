export type KaioRoute = 'landing' | 'app';
export type Area = 'today' | 'records' | 'verify' | 'settings';

export const AREAS: Area[] = ['today', 'records', 'verify', 'settings'];

const BASE = import.meta.env.BASE_URL.replace(/\/?$/, '');

export interface ParsedRoute {
  route: KaioRoute;
  /** View path after #/app/, e.g. "" | "today" | "temps" */
  view: string;
}

/**
 * Legacy view aliases (Phase 0 competitor-codename cleanup): the old
 * `#/app/chomp` / `#/app/chomp-admin` hashes redirect to the renamed
 * views so saved bookmarks, home-screen shortcuts and printed links
 * keep working. Storage keys (`kaio-chomp-*`) are unchanged — this is
 * a URL rename only, no data migration.
 */
export const LEGACY_VIEW_ALIASES: Record<string, string> = {
  chomp: 'daily-records',
  'chomp-admin': 'admin',
};

/** Canonical view for a raw hash view (legacy aliases resolved). */
export function canonicalAppView(view: string): string {
  return LEGACY_VIEW_ALIASES[view] ?? view;
}

/** Parse the current URL hash into a route + view. */
export function getRoute(): ParsedRoute {
  const hash = window.location.hash.replace(/^#\/?/, '');
  const parts = hash.split('/').filter(Boolean);
  if (parts[0] !== 'app') return { route: 'landing', view: '' };
  const rawView = parts.slice(1).join('/');
  const view = canonicalAppView(rawView);
  if (view !== rawView) {
    // Alias redirect: rewrite the address bar to the canonical hash
    // without adding a history entry or firing hashchange.
    window.history.replaceState(null, '', `#/app/${view}`);
  }
  return { route: 'app', view };
}

/** Resolved area for a view (used for nav highlighting). */
export function areaOfView(view: string): Area {
  if (view === '' || view === 'today' || view === 'checks' || view === 'quick-temp' || view === 'chiller-grid' || view === 'guided' || view === 'staff-home') return 'today';
  if (view === 'records') return 'records';
  if (view === 'verify') return 'verify';
  if (view === 'settings') return 'settings';
  // every module lives under Records
  return 'records';
}

export function appUrl(view = 'today'): string {
  return `${BASE}/#/app/${canonicalAppView(view)}`;
}

export function landingUrl(): string {
  return `${BASE}/`;
}

/** Navigate inside the app to a view (hash-based). */
export function navigateToApp(view = 'today'): void {
  const target = `#/app/${canonicalAppView(view)}`;
  if (window.location.hash !== target) {
    window.location.hash = target;
  } else {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
}

export function navigateTo(route: KaioRoute, view = 'today'): void {
  if (route === 'app') {
    navigateToApp(view);
  } else {
    window.history.pushState({}, '', landingUrl());
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}
