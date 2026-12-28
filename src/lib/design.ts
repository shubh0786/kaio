import { saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';
export type KaioDesign = 'old' | 'new';
/**
 * Flat paper/lime design — MAIN, not beta-gated (Shubh override,
 * 28 Dec 2026: "NO BETA, MAIN ONLY"). Every build defaults to 'new';
 * ?design=old in the hash query opts out for testing/comparison, and
 * ?design=new forces it explicitly. A stored preference is deliberately
 * NOT read: the old/new toggle only exists in beta builds, so honouring
 * a stored 'old' could strand a live user on the old design with no way
 * back. applyDesign() remains for the beta toggle/compare screens.
 * The data-design attribute mechanism is kept so screens can gate
 * new-layout rules on html[data-design="new"].
 */
export function getDesign(): KaioDesign {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('design');
  if (q === 'new' || q === 'old') return q;
  return 'new';
}
export function applyDesign(d: KaioDesign) {
  document.documentElement.dataset.design = d;
  saveStr(STORAGE_KEYS.design, d);
  window.dispatchEvent(new CustomEvent('kaio-design', { detail: d }));
}
export function initDesign(): KaioDesign { const d = getDesign(); document.documentElement.dataset.design = d; return d; }
