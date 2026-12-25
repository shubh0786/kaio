import { MODULES, type Tab } from './nav';

/**
 * Forgiving, synonym-aware search so kitchen words find the right checks:
 * "chiller", "fridge" and "temperature" all surface temperature checks
 * (the exact failure seen in Chomp's literal search).
 */

const SYNONYMS: Record<string, string[]> = {
  chiller: ['temperature', 'fridge', 'refrigeration'],
  fridge: ['temperature', 'chiller', 'refrigeration'],
  refrigeration: ['temperature', 'fridge', 'chiller'],
  freezer: ['temperature', 'frozen'],
  frozen: ['freezer', 'temperature'],
  temp: ['temperature'],
  temps: ['temperature'],
  temperature: ['fridge', 'chiller'],
  diary: ['opening', 'closing', 'daily'],
  opening: ['diary'],
  closing: ['diary'],
  clean: ['cleaning'],
  cleaning: ['sanitising', 'maintenance'],
  sanitise: ['cleaning'],
  sanitize: ['cleaning'],
  staff: ['training', 'sickness'],
  training: ['staff'],
  sick: ['sickness', 'staff'],
  sickness: ['staff'],
  supplier: ['suppliers', 'deliveries'],
  delivery: ['deliveries', 'suppliers'],
  deliveries: ['suppliers'],
  allergen: ['allergens'],
  allergy: ['allergens'],
  complaint: ['complaints'],
  incident: ['incidents'],
  cook: ['cooking'],
  cooking: ['validation'],
  cool: ['cooling'],
  calibrate: ['calibration', 'thermometer'],
  thermometer: ['calibration', 'temperature'],
  review: ['4-week'],
  task: ['kitchen tasks'],
  tasks: ['kitchen'],
};

/** Extra searchable keywords per module, beyond label/description. */
const MODULE_KEYWORDS: Partial<Record<Tab, string>> = {
  temps: 'fridge chiller freezer refrigeration temperature temp cold storage',
  diary: 'opening closing daily checks',
  cleaning: 'clean sanitising maintenance log schedule',
  cooking: 'cook validation poultry mince reheating proven methods prove',
  cooling: 'cool chill blast cooling',
  kitchen: 'tasks jobs roster prep',
  suppliers: 'delivery deliveries receiving goods invoices',
  staff: 'training sickness hygiene team',
  allergens: 'allergen allergy matrix menu',
  calibration: 'thermometer probe calibrate ice point',
  proven: 'proven cooking methods audit',
  complaints: 'complaint customer feedback',
  incidents: 'incident accident recall pest',
  review: '4-week review fcp verification',
  chomp: 'receiving sending pest recall hot holding reheating diary topics',
  'chomp-admin': 'documents admin supplier profiles team task templates schedule closed days',
};

export function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Query tokens plus their synonyms. */
export function expandQuery(query: string): string[] {
  const tokens = normalize(query).split(' ').filter(Boolean);
  const out = new Set<string>();
  for (const t of tokens) {
    out.add(t);
    for (const syn of SYNONYMS[t] ?? []) out.add(syn);
  }
  return [...out];
}

export function matchesSearch(query: string, haystack: string): boolean {
  const q = normalize(query);
  if (!q) return true;
  const hay = normalize(haystack);
  // Every typed word must match directly or via a synonym.
  return q.split(' ').filter(Boolean).every((token) => {
    if (hay.includes(token)) return true;
    return (SYNONYMS[token] ?? []).some((syn) => hay.includes(syn));
  });
}

export interface SearchHit {
  id: Tab | 'chiller-grid';
  label: string;
  desc: string;
}

export function searchModules(query: string): SearchHit[] {
  if (!normalize(query)) return [];
  const hits: SearchHit[] = [];
  if (matchesSearch(query, 'chiller grid all fridges temperature checks freezer refrigeration')) {
    hits.push({ id: 'chiller-grid', label: 'Chiller grid', desc: 'All fridges & freezers on one screen' });
  }
  for (const m of MODULES) {
    if (matchesSearch(query, `${m.label} ${m.short} ${m.desc} ${MODULE_KEYWORDS[m.id] ?? ''}`)) {
      hits.push({ id: m.id, label: m.label, desc: m.desc });
    }
  }
  return hits;
}
