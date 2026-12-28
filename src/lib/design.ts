import { loadStr, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
export type KaioDesign = 'old' | 'new';
/**
 * Beta-only design trial (Old default / New / Compare). __KAIO_BETA__ is a
 * build-time literal: in live builds getDesign() always returns 'old' and
 * applyDesign() is a no-op, so a 'new' preference saved by the beta build
 * can never change the live app's locked teal/sun design (and beta storage
 * is namespaced under `beta:` besides — see storageNamespace.ts). The dead
 * branches are stripped from live bundles.
 */
export function getDesign(): KaioDesign {
  if (!__KAIO_BETA__) return 'old';
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('design');
  if (q === 'new' || q === 'old') return q;
  return loadStr(STORAGE_KEYS.design) === 'new' ? 'new' : 'old';
}
export function applyDesign(d: KaioDesign) {
  if (!__KAIO_BETA__) return;
  document.documentElement.dataset.design = d;
  saveStr(STORAGE_KEYS.design, d);
  window.dispatchEvent(new CustomEvent('kaio-design', { detail: d }));
}
export function initDesign(): KaioDesign { const d = getDesign(); document.documentElement.dataset.design = d; return d; }
