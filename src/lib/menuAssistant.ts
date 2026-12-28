import { load, save } from './storage';
import {
  formatAsk,
  getAskStrings,
  getProvenanceStrings,
  normalizeAskQuestion,
  type AskLanguage,
  type MenuProvenance,
} from './askKaioI18n';
import {
  canonicalJson,
  matchPayloadFingerprint,
  payloadFingerprint,
  signPayloadText,
  verifyPayloadText,
} from './payloadSign';

export type { AskLanguage, MenuProvenance } from './askKaioI18n';

/**
 * Customer menu + plain-English menu assistant (data/logic only; UI elsewhere).
 *
 * Safety model:
 * - Only items a staff member has explicitly `approved` are ever shown to
 *   customers by askMenu / encodeMenuHash. Keyword inference is a drafting
 *   aid for staff, never proof: answers never guarantee an item is safe and
 *   always carry the severe-allergy "check with the kitchen" warning.
 * - "Free-from" matching excludes both `allergens` and `mayContain`, and a
 *   dietary tag that contradicts the allergen list (e.g. tagged gluten-free
 *   but listing gluten) is not trusted.
 *
 * Storage: JSON array under `kaio-menu-items` (the same key the allergen
 * register already uses, so loadMenu also sanitises/migrates that legacy
 * shape — {id,name,category,allergens:string[],notes} — into MenuItem with
 * approved:false, since legacy items were never customer-approved).
 */

export type Allergen =
  | 'gluten' | 'dairy' | 'egg' | 'peanut' | 'tree-nut' | 'soy' | 'sesame'
  | 'fish' | 'shellfish' | 'mustard' | 'celery' | 'lupin' | 'sulphites';

export type DietaryTag =
  | 'vegan' | 'vegetarian' | 'gluten-free' | 'dairy-free'
  | 'nut-free' | 'spicy' | 'caffeine' | 'kids';

/** Owner-entered nutrition per serve. Only shown to customers when
 *  `approved` is true (and the item itself is approved). */
export interface NutritionInfo {
  kcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  approved: boolean;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  ingredients: string[];
  price?: number;
  category: string;
  photo?: string;
  allergens: Allergen[];
  mayContain: Allergen[];
  dietary: DietaryTag[];
  approved: boolean;
  updatedAt: string;
  /** Nutrition estimate/values; customer-visible only if owner-approved. */
  nutrition?: NutritionInfo;
  /** Ingredients the owner says can be left out ("can make without X"). */
  removableIngredients?: string[];
  /** Owner-listed modifications, e.g. "swap milk for oat milk", "make it mild". */
  modifications?: string[];
}

export const MENU_KEY = 'kaio-menu-items';

const ALLERGENS: Allergen[] = [
  'gluten', 'dairy', 'egg', 'peanut', 'tree-nut', 'soy', 'sesame',
  'fish', 'shellfish', 'mustard', 'celery', 'lupin', 'sulphites',
];

const DIETARY_TAGS: DietaryTag[] = [
  'vegan', 'vegetarian', 'gluten-free', 'dairy-free',
  'nut-free', 'spicy', 'caffeine', 'kids',
];


/* ------------------------------------------------------------------ */
/* Sanitising / persistence                                            */
/* ------------------------------------------------------------------ */

/** Legacy allergen-register labels -> Allergen enum. */
const LEGACY_ALLERGENS: Record<string, Allergen> = {
  gluten: 'gluten', wheat: 'gluten', dairy: 'dairy', egg: 'egg', eggs: 'egg',
  peanut: 'peanut', peanuts: 'peanut', nut: 'tree-nut', nuts: 'tree-nut',
  'tree-nut': 'tree-nut', 'tree nuts': 'tree-nut', soy: 'soy', soya: 'soy',
  sesame: 'sesame', fish: 'fish', shellfish: 'shellfish',
  mollusc: 'shellfish', molluscs: 'shellfish', mustard: 'mustard',
  celery: 'celery', lupin: 'lupin', sulphite: 'sulphites',
  sulphites: 'sulphites', sulfite: 'sulphites', sulfites: 'sulphites',
};

function toAllergenList(value: unknown): Allergen[] {
  if (!Array.isArray(value)) return [];
  const out: Allergen[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const mapped = LEGACY_ALLERGENS[entry.trim().toLowerCase()];
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  return ALLERGENS.filter((a) => out.includes(a));
}

function toDietaryList(value: unknown): DietaryTag[] {
  if (!Array.isArray(value)) return [];
  const out = value.filter(
    (v): v is DietaryTag =>
      typeof v === 'string' && (DIETARY_TAGS as string[]).includes(v),
  );
  return DIETARY_TAGS.filter((t) => out.includes(t));
}

function toStringList(value: unknown): string[] {
  if (typeof value === 'string') {
    return value.split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === 'string')
    .map((s) => s.trim())
    .filter(Boolean);
}

function toNutrition(value: unknown): NutritionInfo | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const num = (v: unknown, max: number, decimals: number): number | undefined => {
    const n = typeof v === 'string' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return undefined;
    const factor = 10 ** decimals;
    return Math.min(max, Math.round(n * factor) / factor);
  };
  const nutrition: NutritionInfo = { approved: raw.approved === true };
  const kcal = num(raw.kcal, 5000, 0);
  const proteinG = num(raw.proteinG, 500, 1);
  const carbsG = num(raw.carbsG, 500, 1);
  const fatG = num(raw.fatG, 500, 1);
  if (kcal !== undefined) nutrition.kcal = kcal;
  if (proteinG !== undefined) nutrition.proteinG = proteinG;
  if (carbsG !== undefined) nutrition.carbsG = carbsG;
  if (fatG !== undefined) nutrition.fatG = fatG;
  const hasValue = [kcal, proteinG, carbsG, fatG].some((v) => v !== undefined);
  return hasValue ? nutrition : undefined;
}

function toShortStringList(value: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of toStringList(value)) {
    const clean = entry.slice(0, 120);
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 30) break;
  }
  return out;
}

/** Cap for a stored menu photo data URL (matches MenuSetup compression). */
export const MAX_MENU_PHOTO_CHARS = 200_000;

/**
 * L1: a menu photo may only ever be an inline raster image. Restored or
 * hand-edited storage must not load external/tracking images, javascript:/
 * data:text payloads, or script-bearing SVG. Base64 body only, size-capped.
 */
export function isAllowedMenuPhoto(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_MENU_PHOTO_CHARS &&
    /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  );
}

function sanitiseItem(value: unknown, index: number): MenuItem | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return null;
  const description =
    typeof raw.description === 'string'
      ? raw.description
      : typeof raw.notes === 'string'
        ? raw.notes
        : '';
  const price =
    typeof raw.price === 'number' && Number.isFinite(raw.price) && raw.price >= 0
      ? raw.price
      : undefined;
  const item: MenuItem = {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id
        : `menu-${index + 1}`,
    name,
    description,
    ingredients: toStringList(raw.ingredients),
    category:
      typeof raw.category === 'string' && raw.category.trim()
        ? raw.category.trim()
        : 'Menu',
    allergens: toAllergenList(raw.allergens),
    mayContain: toAllergenList(raw.mayContain),
    dietary: toDietaryList(raw.dietary),
    // Only an explicit true counts — legacy/unknown items stay unapproved.
    approved: raw.approved === true,
    removableIngredients: toShortStringList(raw.removableIngredients),
    modifications: toShortStringList(raw.modifications),
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt
        ? raw.updatedAt
        : new Date().toISOString(),
  };
  if (price !== undefined) item.price = price;
  if (isAllowedMenuPhoto(raw.photo)) item.photo = raw.photo;
  const nutrition = toNutrition(raw.nutrition);
  if (nutrition) item.nutrition = nutrition;
  return item;
}

function sanitiseItems(value: unknown): MenuItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry, i) => sanitiseItem(entry, i))
    .filter((item): item is MenuItem => item !== null);
}

export function loadMenu(): MenuItem[] {
  return sanitiseItems(load<unknown>(MENU_KEY, []));
}

export function saveMenu(items: MenuItem[]): void {
  save(MENU_KEY, sanitiseItems(items));
}

/* ------------------------------------------------------------------ */
/* Keyword inference (staff drafting aid, not proof)                   */
/* ------------------------------------------------------------------ */

interface KeywordRule {
  allergen?: Allergen;
  tag?: DietaryTag;
  /** Extra internal flags, e.g. meat for vegan/vegetarian derivation. */
  flag?: 'meat' | 'animal';
  keywords: string[];
}

const RULES: KeywordRule[] = [
  {
    allergen: 'gluten',
    keywords: [
      'gluten', 'wheat', 'bread', 'toast', 'flour', 'pasta', 'noodle',
      'bagel', 'bun', 'wrap', 'tortilla', 'croissant', 'muffin', 'cake',
      'biscuit', 'cookie', 'pancake', 'waffle', 'scone', 'pastry', 'pizza',
      'barley', 'rye', 'semolina', 'couscous', 'breadcrumb', 'batter',
      'soy sauce',
    ],
  },
  {
    allergen: 'dairy',
    flag: 'animal',
    keywords: [
      'dairy', 'milk', 'cheese', 'butter', 'cream', 'yoghurt', 'yogurt',
      'custard', 'ice cream', 'whey', 'casein', 'ghee', 'parmesan', 'feta',
      'mozzarella', 'hollandaise', 'buttermilk', 'latte', 'cappuccino',
      'flat white', 'mocha',
    ],
  },
  {
    allergen: 'egg',
    flag: 'animal',
    keywords: [
      'egg', 'mayo', 'mayonnaise', 'aioli', 'hollandaise', 'meringue',
      'custard', 'omelette', 'omelet', 'frittata',
    ],
  },
  { allergen: 'peanut', keywords: ['peanut'] },
  {
    allergen: 'tree-nut',
    keywords: [
      'almond', 'walnut', 'cashew', 'hazelnut', 'pistachio', 'pecan',
      'macadamia', 'brazil nut', 'pine nut', 'chestnut', 'nutella',
    ],
  },
  {
    allergen: 'soy',
    keywords: ['soy', 'soya', 'tofu', 'edamame', 'tempeh', 'miso'],
  },
  {
    allergen: 'sesame',
    keywords: ['sesame', 'tahini', 'hummus'],
  },
  {
    allergen: 'fish',
    flag: 'meat',
    keywords: [
      'fish', 'salmon', 'tuna', 'anchovy', 'anchovies', 'sardine',
      'mackerel', 'cod', 'snapper', 'terakihi', 'hoki',
    ],
  },
  {
    allergen: 'shellfish',
    flag: 'meat',
    keywords: [
      'shellfish', 'prawn', 'shrimp', 'crab', 'lobster', 'mussel',
      'oyster', 'clam', 'scallop', 'squid', 'calamari', 'mollusc',
    ],
  },
  { allergen: 'mustard', keywords: ['mustard'] },
  { allergen: 'celery', keywords: ['celery', 'celeriac'] },
  { allergen: 'lupin', keywords: ['lupin'] },
  {
    allergen: 'sulphites',
    keywords: ['sulphite', 'sulfite', 'sulphur dioxide', 'sulfur dioxide'],
  },
  {
    flag: 'meat',
    keywords: [
      'meat', 'chicken', 'beef', 'pork', 'bacon', 'ham', 'lamb', 'sausage',
      'salami', 'pepperoni', 'turkey', 'duck', 'venison', 'mince', 'steak',
      'gelatine', 'gelatin',
    ],
  },
  { flag: 'animal', keywords: ['honey'] },
  {
    tag: 'spicy',
    keywords: [
      'spicy', 'chilli', 'chili', 'jalapeno', 'jalapeño', 'sriracha',
      'hot sauce', 'cayenne', 'harissa', 'gochujang',
    ],
  },
  {
    tag: 'caffeine',
    keywords: [
      'caffeine', 'coffee', 'espresso', 'flat white', 'latte',
      'cappuccino', 'mocha', 'americano', 'long black', 'matcha',
      'energy drink',
    ],
  },
  {
    tag: 'kids',
    keywords: ['kids', 'kid', 'children', 'child', 'junior', 'little ones'],
  },
];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whole-word/phrase match, tolerating a simple trailing plural. */
function hasKeyword(text: string, keyword: string): boolean {
  const pattern = new RegExp(
    `(?:^|[^a-z0-9])${escapeRegExp(keyword)}(?:e?s)?(?:[^a-z0-9]|$)`,
  );
  return pattern.test(text);
}

/**
 * Remove phrases that would otherwise false-trigger a rule:
 * "gluten-free" is not gluten, "oat/almond/soy milk" is not dairy,
 * "peanut butter" is not dairy butter. Explicit "-free" claims are
 * remembered so they can be checked against the ingredients.
 */
function prepareText(raw: string): { text: string; claimedFree: Set<string> } {
  let text = ` ${raw.toLowerCase()} `;
  const claimedFree = new Set<string>();
  const freePattern =
    /\b(gluten|wheat|dairy|egg|peanut|nut|soy|soya|sesame|fish|shellfish|mustard|celery|lupin|sulphites?|sulfites?)[-\s]?free\b/g;
  text = text.replace(freePattern, (_match, what: string) => {
    claimedFree.add(what);
    return ' ';
  });
  text = text.replace(
    /\b(?:no|without|free of|free from)\s+(gluten|wheat|dairy|egg|peanut|nut|soy|soya|sesame|fish|shellfish|mustard|celery|lupin|sulphites?|sulfites?|milk|meat)(?:\s+flour)?\b/g,
    (_match, what: string) => {
      claimedFree.add(what);
      return ' ';
    },
  );
  // Gluten-free flours are not wheat flour (keep e.g. "almond" itself).
  text = text.replace(
    /\b(rice|almond|coconut|chickpea|buckwheat|tapioca|corn|potato|quinoa)\s+flour\b/g,
    '$1 ',
  );
  // A latte/flat white made with plant milk (or claimed dairy-free) is not
  // dairy just because of its name.
  if (
    claimedFree.has('dairy') || claimedFree.has('milk') ||
    /\b(?:oat|almond|soy|soya|coconut|rice|cashew|hazelnut|macadamia)\s+milk\b/.test(text)
  ) {
    text = text.replace(/\b(?:latte|cappuccino|flat white|mocha)\b/g, ' coffee ');
  }
  // Plant milks / nut butters: keep the plant/nut word, drop milk/butter.
  text = text.replace(
    /\b(oat|almond|soy|soya|coconut|rice|cashew|hazelnut|macadamia)\s+milk\b/g,
    '$1 ',
  );
  text = text.replace(
    /\b(peanut|almond|cashew|hazelnut|cocoa|cacao|sheanut|shea)\s+butter\b/g,
    '$1 ',
  );
  // "eggplant" / "butternut" must not read as egg / butter.
  text = text.replace(/\beggplant\b/g, ' aubergine ');
  text = text.replace(/\bbutternut\b/g, ' squash ');
  return { text, claimedFree };
}

export function inferProfile(
  name: string,
  description: string,
  ingredients: string[],
): { allergens: Allergen[]; dietary: DietaryTag[]; notes: string[] } {
  // ' . ' separators stop phrases forming across field/ingredient
  // boundaries (e.g. ingredients ['cocoa', 'butter'] is not cocoa butter).
  const raw = [name, description, ...ingredients].join(' . ');
  const notes: string[] = [];
  if (!raw.trim()) {
    return {
      allergens: [],
      dietary: [],
      notes: ['No name, description or ingredients given — nothing inferred.'],
    };
  }
  const { text, claimedFree } = prepareText(raw);

  const allergenHits = new Map<Allergen, string[]>();
  const tags = new Set<DietaryTag>();
  const flags = new Set<string>();
  for (const rule of RULES) {
    const hits = rule.keywords.filter((k) => hasKeyword(text, k));
    if (hits.length === 0) continue;
    if (rule.allergen) {
      const existing = allergenHits.get(rule.allergen) ?? [];
      allergenHits.set(rule.allergen, [...new Set([...existing, ...hits])]);
    }
    if (rule.tag) tags.add(rule.tag);
    if (rule.flag) flags.add(rule.flag);
  }
  const allergens = ALLERGENS.filter((a) => allergenHits.has(a));
  for (const allergen of allergens) {
    notes.push(
      `Contains ${allergen} (matched: ${(allergenHits.get(allergen) ?? []).join(', ')}).`,
    );
  }

  const has = (a: Allergen) => allergenHits.has(a);
  const claimedVegan = hasKeyword(text, 'vegan');
  const claimedVegetarian =
    hasKeyword(text, 'vegetarian') || hasKeyword(text, 'veggie');
  const meat = flags.has('meat');
  const animal = meat || flags.has('animal') || has('dairy') || has('egg');

  if (!has('gluten')) tags.add('gluten-free');
  if (!has('dairy')) tags.add('dairy-free');
  if (!has('peanut') && !has('tree-nut')) tags.add('nut-free');
  if (!animal) {
    tags.add('vegan');
    tags.add('vegetarian');
  } else if (!meat) {
    tags.add('vegetarian');
  }

  // Flag claims the ingredients contradict; the allergen list wins.
  for (const claim of claimedFree) {
    const allergen = LEGACY_ALLERGENS[claim];
    const contradicted =
      claim === 'nut'
        ? has('peanut') || has('tree-nut')
        : claim === 'milk'
          ? has('dairy')
          : allergen
            ? has(allergen)
            : false;
    if (contradicted) {
      notes.push(
        `Described as ${claim}-free but the words given suggest it ` +
          'contains it — check the recipe before approving.',
      );
    }
  }
  if (claimedVegan && animal) {
    notes.push(
      'Described as vegan but animal products were spotted — check the ' +
        'recipe before approving.',
    );
  }
  if (claimedVegetarian && meat) {
    notes.push(
      'Described as vegetarian but meat or seafood was spotted — check ' +
        'the recipe before approving.',
    );
  }
  notes.push(
    'Inferred from keywords only — check the full recipe and labels ' +
      'before approving for customers.',
  );

  return {
    allergens,
    dietary: DIETARY_TAGS.filter((t) => tags.has(t)),
    notes,
  };
}


/* ------------------------------------------------------------------ */
/* Nutrition (owner-approved only) + draft estimate                    */
/* ------------------------------------------------------------------ */

export interface NutritionEstimate {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  notes: string[];
}

const NUTRITION_BASE: Array<{
  match: RegExp;
  kcal: number; proteinG: number; carbsG: number; fatG: number;
}> = [
  { match: /^tea$|herbal/, kcal: 5, proteinG: 0, carbsG: 1, fatG: 0 },
  { match: /coffee|espresso/, kcal: 120, proteinG: 6, carbsG: 12, fatG: 6 },
  { match: /drink|smoothie|juice|shake/, kcal: 180, proteinG: 4, carbsG: 32, fatG: 3 },
  { match: /salad/, kcal: 420, proteinG: 18, carbsG: 36, fatG: 20 },
  { match: /soup/, kcal: 320, proteinG: 14, carbsG: 38, fatG: 11 },
  { match: /breakfast|brunch/, kcal: 560, proteinG: 24, carbsG: 48, fatG: 28 },
  { match: /kids|children/, kcal: 430, proteinG: 16, carbsG: 52, fatG: 16 },
  { match: /cabinet|bakery|dessert|sweet|cake/, kcal: 390, proteinG: 6, carbsG: 52, fatG: 17 },
  { match: /side|snack/, kcal: 330, proteinG: 6, carbsG: 38, fatG: 16 },
  { match: /main|dinner|burger|pizza|pasta/, kcal: 760, proteinG: 38, carbsG: 62, fatG: 36 },
  { match: /lunch|sandwich|wrap/, kcal: 620, proteinG: 28, carbsG: 58, fatG: 28 },
];

const NUTRITION_ADJUSTMENTS: Array<{
  keywords: string[];
  kcal: number; proteinG: number; carbsG: number; fatG: number;
}> = [
  { keywords: ['cheese'], kcal: 90, proteinG: 6, carbsG: 1, fatG: 7 },
  { keywords: ['bacon'], kcal: 110, proteinG: 7, carbsG: 0, fatG: 9 },
  { keywords: ['butter'], kcal: 70, proteinG: 0, carbsG: 0, fatG: 8 },
  { keywords: ['cream'], kcal: 80, proteinG: 1, carbsG: 3, fatG: 8 },
  { keywords: ['avocado'], kcal: 90, proteinG: 1, carbsG: 5, fatG: 8 },
  { keywords: ['peanut', 'almond', 'walnut', 'cashew', 'hazelnut', 'nut'], kcal: 90, proteinG: 3, carbsG: 4, fatG: 8 },
  { keywords: ['chicken', 'turkey'], kcal: 70, proteinG: 14, carbsG: 0, fatG: 3 },
  { keywords: ['egg'], kcal: 70, proteinG: 6, carbsG: 0, fatG: 5 },
  { keywords: ['salmon', 'fish', 'tuna'], kcal: 90, proteinG: 16, carbsG: 0, fatG: 4 },
  { keywords: ['tofu', 'tempeh'], kcal: 60, proteinG: 8, carbsG: 3, fatG: 3 },
  { keywords: ['bread', 'toast', 'bun', 'wrap', 'bagel', 'croissant', 'muffin', 'pancake'], kcal: 110, proteinG: 4, carbsG: 20, fatG: 2 },
  { keywords: ['rice', 'pasta', 'noodle', 'potato', 'fries'], kcal: 130, proteinG: 3, carbsG: 28, fatG: 1 },
  { keywords: ['sugar', 'syrup', 'honey', 'chocolate', 'cocoa'], kcal: 70, proteinG: 0, carbsG: 17, fatG: 1 },
  { keywords: ['salad', 'spinach', 'lettuce', 'vegetable', 'capsicum', 'tomato'], kcal: -60, proteinG: 2, carbsG: 4, fatG: -4 },
  { keywords: ['berries', 'berry', 'banana', 'apple', 'fruit'], kcal: 50, proteinG: 1, carbsG: 12, fatG: 0 },
  { keywords: ['milk', 'yoghurt', 'yogurt'], kcal: 60, proteinG: 4, carbsG: 6, fatG: 3 },
  { keywords: ['mayo', 'mayonnaise', 'aioli', 'hollandaise'], kcal: 80, proteinG: 0, carbsG: 1, fatG: 9 },
  { keywords: ['ham', 'sausage', 'beef', 'pork', 'lamb', 'salami'], kcal: 100, proteinG: 12, carbsG: 0, fatG: 6 },
  { keywords: ['quinoa', 'chickpea', 'beans', 'lentil'], kcal: 90, proteinG: 5, carbsG: 15, fatG: 2 },
];

/**
 * Draft nutrition estimate from category + ingredient keywords. This is a
 * starting point for the owner to check/edit — it is never shown to
 * customers until the owner approves the values (nutrition.approved).
 */
export function estimateNutrition(
  name: string,
  description: string,
  ingredients: string[],
  category: string,
): NutritionEstimate {
  const text = [name, description, ...ingredients].join(' . ').toLowerCase();
  const cat = category.toLowerCase();
  // Black coffee / espresso with no milk or sugar is near-zero.
  if (
    /coffee|espresso|cold|drink/.test(cat) &&
    /\b(long black|espresso|americano|black coffee|filter coffee)\b/.test(text) &&
    !/\b(milk|cream|sugar|syrup|honey)\b/.test(text)
  ) {
    return {
      kcal: 5, proteinG: 0, carbsG: 1, fatG: 0,
      notes: ['Draft estimate for black coffee — check/edit and approve before customers see it.'],
    };
  }
  const base =
    NUTRITION_BASE.find((b) => b.match.test(cat)) ??
    { kcal: 520, proteinG: 20, carbsG: 55, fatG: 22 };
  const totals = { ...base };
  const matched: string[] = [];
  for (const adj of NUTRITION_ADJUSTMENTS) {
    const hit = adj.keywords.find((k) => hasKeyword(` ${text} `, k));
    if (!hit) continue;
    matched.push(hit);
    totals.kcal += adj.kcal;
    totals.proteinG += adj.proteinG;
    totals.carbsG += adj.carbsG;
    totals.fatG += adj.fatG;
  }
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));
  return {
    kcal: Math.max(0, Math.min(2000, Math.round(totals.kcal / 5) * 5)),
    proteinG: clamp(totals.proteinG, 120),
    carbsG: clamp(totals.carbsG, 250),
    fatG: clamp(totals.fatG, 150),
    notes: [
      `Draft estimate from the ${category || 'menu'} category` +
        (matched.length ? ` and ingredients (${matched.join(', ')})` : '') +
        ' — check/edit and approve before customers see it.',
    ],
  };
}

/** Nutrition that may be shown to customers, or null. Owner approval of
 *  both the item and the nutrition values is required. */
export function approvedNutrition(item: MenuItem): NutritionInfo | null {
  if (!item.approved || !item.nutrition?.approved) return null;
  const n = item.nutrition;
  const hasValue = [n.kcal, n.proteinG, n.carbsG, n.fatG].some((v) => v !== undefined);
  return hasValue ? n : null;
}

/** "approx. 450 kcal · 20g protein · 50g carbs · 15g fat" (parts present only). */
export function formatNutrition(
  nutrition: NutritionInfo,
  language: AskLanguage = 'en',
): string {
  const s = getAskStrings(language);
  const parts: string[] = [];
  if (nutrition.kcal !== undefined) parts.push(`${nutrition.kcal} kcal`);
  if (nutrition.proteinG !== undefined) parts.push(`${nutrition.proteinG}g ${s.protein}`);
  if (nutrition.carbsG !== undefined) parts.push(`${nutrition.carbsG}g ${s.carbs}`);
  if (nutrition.fatG !== undefined) parts.push(`${nutrition.fatG}g ${s.fat}`);
  return parts.join(' · ');
}

/* ------------------------------------------------------------------ */
/* Filtering                                                           */
/* ------------------------------------------------------------------ */

/** A dietary tag is only trusted when the allergen list agrees with it. */
function hasDietary(item: MenuItem, tag: DietaryTag): boolean {
  if (!item.dietary.includes(tag)) return false;
  const contains = (a: Allergen) =>
    item.allergens.includes(a) || item.mayContain.includes(a);
  switch (tag) {
    case 'gluten-free':
      return !contains('gluten');
    case 'dairy-free':
      return !contains('dairy');
    case 'nut-free':
      return !contains('peanut') && !contains('tree-nut');
    case 'vegan':
      return !contains('dairy') && !contains('egg') && !contains('fish') &&
        !contains('shellfish');
    case 'vegetarian':
      return !contains('fish') && !contains('shellfish');
    default:
      return true;
  }
}

export function filterMenu(
  items: MenuItem[],
  filters: { query?: string; allergenFree?: Allergen[]; dietary?: DietaryTag[] },
): MenuItem[] {
  const query = filters.query?.trim().toLowerCase() ?? '';
  const allergenFree = filters.allergenFree ?? [];
  const dietary = filters.dietary ?? [];
  return items.filter((item) => {
    if (
      allergenFree.some(
        (a) => item.allergens.includes(a) || item.mayContain.includes(a),
      )
    ) {
      return false;
    }
    if (!dietary.every((tag) => hasDietary(item, tag))) return false;
    if (query) {
      const haystack = [
        item.name, item.description, item.category, ...item.ingredients,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* Ask the menu (approved items only)                                  */
/* ------------------------------------------------------------------ */

const ALLERGEN_WORDS: Array<{ words: string[]; allergens: Allergen[] }> = [
  { words: ['gluten', 'wheat', 'bread', 'toast', 'pasta'], allergens: ['gluten'] },
  { words: ['dairy', 'milk', 'lactose', 'cheese', 'butter', 'cream'], allergens: ['dairy'] },
  { words: ['egg', 'eggs', 'mayo', 'mayonnaise', 'aioli'], allergens: ['egg'] },
  { words: ['peanut', 'peanuts'], allergens: ['peanut'] },
  {
    words: ['tree nut', 'tree nuts', 'almond', 'walnut', 'cashew', 'hazelnut'],
    allergens: ['tree-nut'],
  },
  // Bare "nut/nuts" means both peanut and tree nuts to most customers.
  { words: ['nut', 'nuts'], allergens: ['peanut', 'tree-nut'] },
  { words: ['soy', 'soya'], allergens: ['soy'] },
  { words: ['sesame'], allergens: ['sesame'] },
  { words: ['fish'], allergens: ['fish'] },
  { words: ['shellfish', 'prawn', 'prawns', 'shrimp'], allergens: ['shellfish'] },
  { words: ['mustard'], allergens: ['mustard'] },
  { words: ['celery'], allergens: ['celery'] },
  { words: ['lupin'], allergens: ['lupin'] },
  { words: ['sulphite', 'sulphites', 'sulfite', 'sulfites'], allergens: ['sulphites'] },
];

function formatPrice(price: number | undefined): string {
  return price === undefined ? '' : ` ($${price.toFixed(2)})`;
}

function listItems(items: MenuItem[]): string {
  return items.map((i) => `${i.name}${formatPrice(i.price)}`).join(', ');
}

export interface AskMenuResult {
  answer: string;
  matches: MenuItem[];
  warning: string;
  /**
   * True when nothing matched, or the requested info (approved nutrition,
   * a removable ingredient) is not available — the UI logs these locally
   * for the owner (see askKaioLog).
   */
  unanswered: boolean;
}

/* Modification ("can make without X") helpers */

function singular(word: string): string {
  return word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word;
}

function termTokens(term: string): string[] {
  return term.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(singular);
}

/** Does a listed ingredient/modification phrase cover the asked-for term? */
function phraseMatchesTerm(phrase: string, term: string): boolean {
  const phraseTokens = termTokens(phrase);
  const wanted = termTokens(term);
  if (wanted.length === 0) return false;
  return wanted.every((w) => phraseTokens.includes(w));
}

function allergensForTerm(term: string): Allergen[] {
  const clean = term.trim().toLowerCase();
  for (const entry of ALLERGEN_WORDS) {
    if (entry.words.includes(clean) || entry.words.includes(singular(clean))) {
      return entry.allergens;
    }
  }
  return [];
}

/** Owner says this item can be made without `term` (removable list or a
 *  listed modification). A removable ingredient that contains the asked
 *  allergen counts too ("without dairy" via removable cheese). */
function canMakeWithout(item: MenuItem, term: string): boolean {
  const allergens = allergensForTerm(term);
  const removable = item.removableIngredients ?? [];
  if (removable.some((r) => phraseMatchesTerm(r, term))) return true;
  if (
    allergens.length > 0 &&
    removable.some((r) =>
      inferProfile('', '', [r]).allergens.some((a) => allergens.includes(a)),
    )
  ) {
    return true;
  }
  return (item.modifications ?? []).some((m) => phraseMatchesTerm(m, term));
}

function ingredientListed(item: MenuItem, term: string): boolean {
  if (item.ingredients.some((i) => phraseMatchesTerm(i, term))) return true;
  const allergens = allergensForTerm(term);
  return allergens.some(
    (a) => item.allergens.includes(a) || item.mayContain.includes(a),
  );
}

const MOD_STOP_WORDS = new Set([
  'please', 'thanks', 'thank', 'you', 'in', 'on', 'from', 'the', 'a', 'an',
  'it', 'that', 'this', 'my', 'me',
]);

function cleanModTerm(raw: string, namedName?: string): string {
  let term = raw.trim().replace(/\s+/g, ' ');
  if (namedName) {
    term = term.replace(namedName.toLowerCase(), ' ').replace(/\s+/g, ' ').trim();
  }
  const words = term.split(' ').filter(Boolean);
  while (words.length > 0 && MOD_STOP_WORDS.has(words[words.length - 1])) words.pop();
  while (words.length > 0 && MOD_STOP_WORDS.has(words[0])) words.shift();
  // A term is a short ingredient phrase; drop trailing question filler.
  return words.slice(0, 4).join(' ');
}

/** Extract "without X" / "remove X" / "swap X for Y" from a normalised
 *  question, or null. */
function parseModification(
  q: string,
  namedName?: string,
): { term: string; swapTo?: string } | null {
  const swap = q.match(
    /\b(?:swap|replace|change)\s+(?:the\s+)?([a-z][a-z' -]*?)\s+(?:for|to|with)\s+([a-z][a-z' -]*?)(?=\s+please\b|\s*$)/,
  );
  if (swap) {
    const term = cleanModTerm(swap[1], namedName);
    const swapTo = cleanModTerm(swap[2], namedName);
    if (term) return { term, swapTo: swapTo || undefined };
  }
  const without = q.match(
    /\b(?:without|remove|leave out|hold|omit|skip|no)\s+(?:the\s+)?([a-z][a-z' -]*?)(?=\s+(?:in|on|from|please|thanks)\b|\s*$)/,
  );
  if (without) {
    const term = cleanModTerm(without[1], namedName);
    // "no caffeine" / "no gluten" style filters are not modifications
    // unless an item is named or the phrasing asks to make/remove.
    if (term) return { term };
  }
  return null;
}

export function askMenu(
  items: MenuItem[],
  question: string,
  options?: { language?: AskLanguage; provenance?: MenuProvenance },
): AskMenuResult {
  const language = options?.language ?? 'en';
  // Link menus must not borrow "approved menu" trust language (audit H6):
  // unverified links say so, signed links say "signed" + fingerprint check.
  const s = getProvenanceStrings(language, options?.provenance ?? 'device');
  const approved = items.filter((i) => i.approved);
  // Translate common non-English phrases to parser keywords; item names
  // (English, owner-entered) pass through unchanged.
  const normalised = normalizeAskQuestion(question);
  const q = ` ${normalised.replace(/[?!.,¿¡;:"()]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const done = (answer: string, matches: MenuItem[], unanswered?: boolean): AskMenuResult => ({
    answer,
    matches,
    warning: s.warning,
    unanswered:
      unanswered ?? (matches.length === 0 && question.trim().length >= 3),
  });
  const allergenLabel = (a: Allergen) => (s.allergens[a] ?? a).toLowerCase();
  const allergenList = (list: Allergen[]) => list.map(allergenLabel).join(', ');

  if (approved.length === 0) {
    return done(s.noApprovedAnswer, [], question.trim().length >= 3);
  }

  // Which allergens does the question mention, and in what way?
  const mentioned = new Set<Allergen>();
  for (const entry of ALLERGEN_WORDS) {
    if (entry.words.some((w) => hasKeyword(q, w))) {
      entry.allergens.forEach((a) => mentioned.add(a));
    }
  }
  const freeIntent =
    /\b(free|without|no|avoid|allergic|allergy|allergies|cannot have|can't have|cant have|intolerant|intolerance|coeliac|celiac)\b/.test(
      q,
    );
  const containsIntent =
    !freeIntent && /\b(contain|contains|have|has|with|in it)\b/.test(q);

  // Dietary wishes.
  const dietary: DietaryTag[] = [];
  if (hasKeyword(q, 'vegan')) dietary.push('vegan');
  if (hasKeyword(q, 'vegetarian') || hasKeyword(q, 'veggie')) {
    dietary.push('vegetarian');
  }
  if (hasKeyword(q, 'spicy') || hasKeyword(q, 'chilli') || hasKeyword(q, 'chili')) {
    dietary.push('spicy');
  }
  const noCaffeine = /\b(no|without|avoid|free)\b[^?]*\b(caffeine|coffee)\b/.test(q) || hasKeyword(q, 'decaf');
  if (!noCaffeine && (
    hasKeyword(q, 'caffeine') || hasKeyword(q, 'coffee') ||
    hasKeyword(q, 'espresso')
  )) {
    dietary.push('caffeine');
  }
  if (
    hasKeyword(q, 'kids') || hasKeyword(q, 'kid') ||
    hasKeyword(q, 'children') || hasKeyword(q, 'child')
  ) {
    dietary.push('kids');
  }
  // "-free" dietary tags double as allergen-free filters below.
  if (/\bgluten[-\s]?free\b/.test(q)) dietary.push('gluten-free');
  if (/\bdairy[-\s]?free\b/.test(q)) dietary.push('dairy-free');
  if (/\bnut[-\s]?free\b/.test(q)) dietary.push('nut-free');

  const allergenFree: Allergen[] =
    mentioned.size > 0 && (freeIntent || dietary.length > 0)
      ? [...mentioned]
      : [];

  // Category mentioned? Match against categories actually on the menu.
  const categories = [...new Set(approved.map((i) => i.category))];
  const category = categories.find((c) => {
    const lower = c.toLowerCase();
    return hasKeyword(q, lower) || hasKeyword(q, lower.replace(/s$/, ''));
  });

  // A specific approved item named in the question?
  const named = approved
    .filter((i) => q.includes(i.name.toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length)[0];

  const nutritionIntent =
    /\b(calories?|kcal|nutrition|nutritional|protein|carbs?|carbohydrates?|fat|macros?)\b/.test(q);
  const modification = parseModification(q, named?.name);
  const modificationListIntent =
    /\b(modifications?|modify|removable|customise|customize|adapt)\b/.test(q) ||
    /\bwhat can (?:you|i) change\b/.test(q);

  /* ---- Named item: modification / nutrition first ---- */
  if (named && modification && !noCaffeine) {
    const { term } = modification;
    // "without gluten-free ..." style terms are filters, not ingredients.
    if (!/^(gluten|dairy|nut)-free$/.test(term)) {
      if (canMakeWithout(named, term)) {
        const mods = named.modifications ?? [];
        const extra = mods.length
          ? ` ${s.modifications}: ${mods.join('; ')}.`
          : '';
        return done(
          formatAsk(s.modificationYes, { name: named.name, term }) + extra,
          [named],
          false,
        );
      }
      if (ingredientListed(named, term)) {
        return done(
          formatAsk(s.modificationNo, { name: named.name, term }),
          [named],
          true,
        );
      }
      return done(
        formatAsk(s.modificationNotIngredient, { name: named.name, term }),
        [named],
        false,
      );
    }
  }

  if (named && modificationListIntent) {
    const removable = named.removableIngredients ?? [];
    const mods = named.modifications ?? [];
    if (removable.length === 0 && mods.length === 0) {
      return done(formatAsk(s.modificationNone, { name: named.name }), [named], true);
    }
    return done(
      formatAsk(s.modificationList, {
        name: named.name,
        removable: removable.join(', ') || '—',
        mods: mods.join('; ') || '—',
      }),
      [named],
      false,
    );
  }

  if (named && nutritionIntent) {
    const nutrition = approvedNutrition(named);
    if (!nutrition) {
      return done(
        formatAsk(s.nutritionNotApproved, { name: named.name }),
        [named],
        true,
      );
    }
    return done(
      `${named.name}: ${s.nutritionApprox.toLowerCase()} ${formatNutrition(nutrition, language)}. ${s.nutritionEstimateNote}`,
      [named],
      false,
    );
  }

  if (named) {
    const allergenText = named.allergens.length
      ? formatAsk(s.allergenList, { list: allergenList(named.allergens) })
      : s.noAllergensForItem;
    const mayText = named.mayContain.length
      ? formatAsk(s.mayContainList, { list: allergenList(named.mayContain) })
      : '';
    const ingredientsText = named.ingredients.length
      ? formatAsk(s.ingredientsList, { list: named.ingredients.join(', ') })
      : '';
    let lead = formatAsk(s.namedOnMenu, {
      name: named.name,
      price: formatPrice(named.price),
      category: named.category,
    });
    if (mentioned.size > 0) {
      const hits = [...mentioned].filter((a) => named.allergens.includes(a));
      const mayHits = [...mentioned].filter(
        (a) => !named.allergens.includes(a) && named.mayContain.includes(a),
      );
      if (hits.length > 0) {
        lead = formatAsk(s.namedContains, {
          name: named.name, list: allergenList(hits),
        });
      } else if (mayHits.length > 0) {
        lead = formatAsk(s.namedMayContain, {
          name: named.name, list: allergenList(mayHits),
        });
      } else {
        lead = formatAsk(s.namedNotListed, {
          name: named.name, list: allergenList([...mentioned]),
        });
      }
    }
    const nutrition = approvedNutrition(named);
    const nutritionText = nutrition
      ? ` ${s.nutritionApprox}: ${formatNutrition(nutrition, language)}.`
      : '';
    const removable = named.removableIngredients ?? [];
    const mods = named.modifications ?? [];
    const modText =
      (removable.length ? ` ${s.canMakeWithout}: ${removable.join(', ')}.` : '') +
      (mods.length ? ` ${s.modifications}: ${mods.join('; ')}.` : '');
    return done(
      `${lead} ${allergenText}${mayText}${ingredientsText}${nutritionText}${modText}`,
      [named],
      false,
    );
  }

  /* ---- General modification: "what can be made without cheese?" ---- */
  const generalModIntent =
    modification !== null &&
    /\b(can|made|make|remove|leave out|hold|omit|skip|swap|replace)\b/.test(q) &&
    !noCaffeine &&
    !/^(gluten|dairy|nut)-free$/.test(modification.term);
  if (generalModIntent && modification) {
    const capable = approved.filter((i) => canMakeWithout(i, modification.term));
    if (capable.length > 0) {
      return done(
        formatAsk(s.modificationGeneral, {
          term: modification.term, items: listItems(capable),
        }),
        capable,
        false,
      );
    }
    // Pure allergen term ("made without dairy") with nothing removable:
    // fall through to the allergen-free filter below instead of a dead end.
    if (allergensForTerm(modification.term).length === 0) {
      return done(
        formatAsk(s.modificationGeneralNone, { term: modification.term }),
        [],
        true,
      );
    }
  }

  /* ---- General nutrition ---- */
  if (nutritionIntent) {
    let pool = filterMenu(approved, { allergenFree, dietary });
    if (noCaffeine) pool = pool.filter((i) => !i.dietary.includes('caffeine'));
    if (category) pool = pool.filter((i) => i.category === category);
    const withNutrition = pool.filter((i) => approvedNutrition(i) !== null);
    const lowestCalorie =
      /\b(lowest|least|fewest|lightest|low)\b[^.]*\b(calories?|kcal)\b/.test(q) ||
      /\blow[-\s]?calorie/.test(q);
    const highProtein =
      /\b(high|highest|most|more)\b[^.]*\bprotein\b/.test(q) ||
      /\bhigh[-\s]?protein/.test(q);
    let ranked = withNutrition;
    if (lowestCalorie) {
      ranked = withNutrition
        .filter((i) => approvedNutrition(i)?.kcal !== undefined)
        .sort((a, b) => (approvedNutrition(a)?.kcal ?? 0) - (approvedNutrition(b)?.kcal ?? 0));
    } else if (highProtein) {
      ranked = withNutrition
        .filter((i) => approvedNutrition(i)?.proteinG !== undefined)
        .sort((a, b) => (approvedNutrition(b)?.proteinG ?? 0) - (approvedNutrition(a)?.proteinG ?? 0));
    }
    if (ranked.length === 0) {
      return done(s.nutritionNoneApproved, [], true);
    }
    const shown = ranked.slice(0, 10);
    const intro = lowestCalorie
      ? s.lowestCalorieIntro
      : highProtein
        ? s.highProteinIntro
        : s.nutritionListIntro;
    const lines = shown
      .map((i) => `${i.name} (${formatNutrition(approvedNutrition(i) as NutritionInfo, language)})`)
      .join('; ');
    return done(`${intro} ${lines}. ${s.nutritionEstimateNote}`, shown, false);
  }

  if (containsIntent && mentioned.size > 0) {
    const matches = approved.filter((i) =>
      [...mentioned].some((a) => i.allergens.includes(a)),
    );
    if (matches.length === 0) {
      return done(
        formatAsk(s.containsNoneAnswer, { list: allergenList([...mentioned]) }),
        [],
      );
    }
    return done(
      formatAsk(s.containsListAnswer, {
        list: allergenList([...mentioned]), items: listItems(matches),
      }),
      matches,
      false,
    );
  }

  const wantsMenu =
    /\b(menu|options|available|what do you have|what have you got|show me|list)\b/.test(
      q,
    );
  const hasFilter =
    allergenFree.length > 0 || dietary.length > 0 || category !== undefined || noCaffeine;
  if (!hasFilter && !wantsMenu) {
    return done(
      formatAsk(s.helpAnswer, { categories: categories.join(', ') }),
      [],
    );
  }

  let matches = filterMenu(approved, { allergenFree, dietary });
  if (noCaffeine) matches = matches.filter((i) => !i.dietary.includes('caffeine'));
  if (category) matches = matches.filter((i) => i.category === category);

  const wanted: string[] = [];
  if (dietary.length > 0) {
    wanted.push(
      dietary.map((d) => (s.dietary[d] ?? d).toLowerCase()).join(language === 'en' ? ' and ' : ', '),
    );
  }
  if (allergenFree.length > 0) {
    wanted.push(formatAsk(s.wantedWithout, { list: allergenList(allergenFree) }));
  }
  if (noCaffeine) wanted.push(s.wantedNoCaffeine);
  if (category) wanted.push(formatAsk(s.wantedInCategory, { category }));
  const wantedText = wanted.length ? ` ${wanted.join(', ')}` : '';

  if (matches.length === 0) {
    return done(formatAsk(s.noMatchAnswer, { wanted: wantedText }), []);
  }
  return done(
    formatAsk(matches.length === 1 ? s.optionsAnswerOne : s.optionsAnswerMany, {
      count: matches.length, wanted: wantedText, items: listItems(matches),
    }),
    matches,
    false,
  );
}

/* ------------------------------------------------------------------ */
/* Shareable menu hash (base64url JSON, approved items, no photos)     */
/*                                                                     */
/* v3 envelope (encodeMenuLink): {v:3,b:business,g:generatedAt,        */
/* e:expiresAt,i:[compact items],s:signature,k:publicKey,              */
/* f:fingerprint}. The signature covers canonicalJson({v,b,g,e,i}),    */
/* so the expiry cannot be extended. Legacy v2 envelopes (no expiry)   */
/* still decode, labelled legacy. See payloadSign.ts for               */
/* the honest limits: a valid signature is tamper-evidence, not proof  */
/* of venue — an attacker can sign a false menu with their own key;    */
/* protection is the fingerprint matching the café's printed card.     */
/* Hosted menu (Cloudflare) is the real provenance fix. Legacy v1      */
/* payloads (bare item array, already-printed QRs) still decode,       */
/* labelled unverified.                                                */
/* ------------------------------------------------------------------ */

/** Encoded hashes longer than this are refused (return '') rather than
 *  producing an unusable URL. */
const MAX_MENU_HASH_CHARS = 6000;

/** Decode-side caps (audit M7): reject before decoding/rendering. Encode
 *  already caps at 6000; allow a little headroom for legacy links. */
export const MAX_MENU_DECODE_CHARS = 8000;
export const MAX_MENU_LINK_ITEMS = 200;
const MAX_LINK_NAME_CHARS = 200;
const MAX_LINK_DESCRIPTION_CHARS = 1000;
const MAX_LINK_CATEGORY_CHARS = 100;
const MAX_LINK_ID_CHARS = 100;
const MAX_LINK_INGREDIENTS = 50;
const MAX_LINK_INGREDIENT_CHARS = 200;
export const MENU_STALE_DAYS = 30;
/** New menu links expire this many days after generation (reprint QR). */
export const MENU_LINK_TTL_DAYS = 90;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text: string): Uint8Array | null {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Compact link encoding: short keys + nutrition as a tuple, so a typical
 * café menu (now including nutrition/modifications) still fits a QR link.
 * Only approved items are encoded, photos are stripped, and unapproved
 * nutrition values never travel. decodeMenuHash also reads the older
 * verbose JSON form.
 */
function compactForHash(item: MenuItem): Record<string, unknown> {
  const compact: Record<string, unknown> = {
    i: item.id,
    n: item.name,
    d: item.description,
    g: item.ingredients,
    c: item.category,
    a: item.allergens,
    m: item.mayContain,
    t: item.dietary,
  };
  if (item.price !== undefined) compact.p = item.price;
  if (item.nutrition?.approved) {
    const n = item.nutrition;
    compact.u = [n.kcal ?? null, n.proteinG ?? null, n.carbsG ?? null, n.fatG ?? null];
  }
  if (item.removableIngredients?.length) compact.r = item.removableIngredients;
  if (item.modifications?.length) compact.o = item.modifications;
  return compact;
}

function expandFromHash(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const raw = value as Record<string, unknown>;
  if (typeof raw.name === 'string' || typeof raw.n !== 'string') return value;
  const expanded: Record<string, unknown> = {
    id: raw.i,
    name: raw.n,
    description: raw.d,
    ingredients: raw.g,
    category: raw.c,
    allergens: raw.a,
    mayContain: raw.m,
    dietary: raw.t,
    // Only approved items are ever encoded.
    approved: true,
    // Not carried in the link; fixed value keeps decodes deterministic.
    updatedAt: '1970-01-01T00:00:00.000Z',
  };
  if (raw.p !== undefined) expanded.price = raw.p;
  if (Array.isArray(raw.u)) {
    const [kcal, proteinG, carbsG, fatG] = raw.u as unknown[];
    expanded.nutrition = { approved: true, kcal, proteinG, carbsG, fatG };
  }
  if (raw.r !== undefined) expanded.removableIngredients = raw.r;
  if (raw.o !== undefined) expanded.modifications = raw.o;
  return expanded;
}

/**
 * Legacy v1 encoder (unsigned bare item array). Kept for compatibility and
 * as the unsigned fallback shape; new customer links use encodeMenuLink.
 */
export function encodeMenuHash(items: MenuItem[]): string {
  const approved = sanitiseItems(items)
    .filter((i) => i.approved)
    .map(compactForHash);
  const json = JSON.stringify(approved);
  const encoded = bytesToBase64Url(new TextEncoder().encode(json));
  return encoded.length > MAX_MENU_HASH_CHARS ? '' : encoded;
}

/** Strip any hash/query wrapping and enforce the decode size cap (M7)
 *  before any base64/JSON work happens. */
function extractMenuPayload(hash: string): string | null {
  if (typeof hash !== 'string') return null;
  // Reject oversized input before trimming/decoding copies of it.
  if (hash.length > MAX_MENU_DECODE_CHARS + 16) return null;
  let text = hash.trim();
  if (text.startsWith('#')) text = text.slice(1);
  if (text.startsWith('menu=')) text = text.slice('menu='.length);
  if (text.length > MAX_MENU_DECODE_CHARS) return null;
  try {
    text = decodeURIComponent(text);
  } catch {
    return null;
  }
  if (text.length > MAX_MENU_DECODE_CHARS) return null;
  if (!text || !/^[A-Za-z0-9_-]+={0,2}$/.test(text)) return null;
  return text;
}

function parseMenuPayload(hash: string): unknown | null {
  const text = extractMenuPayload(hash);
  if (!text) return null;
  const bytes = base64UrlToBytes(text);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
}

/** Field-length / count caps for link items (M7). Oversized fields reject
 *  the whole payload rather than truncating allergen-relevant text. */
function linkItemsWithinCaps(rawItems: unknown[]): boolean {
  if (rawItems.length > MAX_MENU_LINK_ITEMS) return false;
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue; // sanitiser drops these
    const item = expandFromHash(raw) as Record<string, unknown>;
    const tooLong = (v: unknown, max: number) => typeof v === 'string' && v.length > max;
    if (
      tooLong(item.id, MAX_LINK_ID_CHARS) ||
      tooLong(item.name, MAX_LINK_NAME_CHARS) ||
      tooLong(item.description, MAX_LINK_DESCRIPTION_CHARS) ||
      tooLong(item.category, MAX_LINK_CATEGORY_CHARS)
    ) {
      return false;
    }
    const ingredients = item.ingredients;
    if (Array.isArray(ingredients)) {
      if (ingredients.length > MAX_LINK_INGREDIENTS) return false;
      if (ingredients.some((v) => tooLong(v, MAX_LINK_INGREDIENT_CHARS))) return false;
    } else if (tooLong(ingredients, MAX_LINK_INGREDIENTS * MAX_LINK_INGREDIENT_CHARS)) {
      return false;
    }
    for (const key of ['removableIngredients', 'modifications'] as const) {
      const list = item[key];
      if (Array.isArray(list) && list.length > 30) return false;
    }
  }
  return true;
}

function sanitiseLinkItems(rawItems: unknown[]): MenuItem[] | null {
  if (!linkItemsWithinCaps(rawItems)) return null;
  // Photos never travel in links; strip any a crafted/legacy payload
  // carries so a link cannot load arbitrary external images (audit L1).
  return sanitiseItems(rawItems.map(expandFromHash)).map((item) => {
    const rest = { ...item };
    delete rest.photo;
    return rest;
  });
}

/**
 * Legacy synchronous decoder: v1 unsigned payloads only. A v2 signed
 * envelope returns null here — it must go through decodeMenuLink so the
 * signature is actually checked before items are shown.
 */
export function decodeMenuHash(hash: string): MenuItem[] | null {
  const parsed = parseMenuPayload(hash);
  if (!Array.isArray(parsed)) return null;
  return sanitiseLinkItems(parsed);
}

export type MenuLinkVerification = 'verified' | 'unverified' | 'failed';

export interface DecodedMenuLink {
  /** Empty when verification failed — allergen answers are blocked. */
  items: MenuItem[];
  /** Venue name carried in the payload ('' for legacy links). Only trust
   *  it as far as `verification` + fingerprint comparison allow. */
  businessName: string;
  /** ISO generated-at from the payload, null for legacy links. */
  generatedAt: string | null;
  verification: MenuLinkVerification;
  /** Public-key fingerprint for signed links, null otherwise. */
  fingerprint: string | null;
  /** True when generatedAt is over MENU_STALE_DAYS old (or in the future),
   *  or when the menu's age is unknown (legacy/no-date — see ageUnknown). */
  stale: boolean;
  /** M6: true for legacy v1 / no-date menus whose age cannot be known.
   *  UI must say so and tell customers to confirm allergens with staff. */
  ageUnknown: boolean;
  /** ISO expiry carried by new links; null on legacy links. */
  expiresAt: string | null;
  /** True when the link carries an expiry that has passed. */
  expired: boolean;
  /** True for links issued before expiry existed — label them legacy. */
  legacyNoExpiry: boolean;
  /** True when the fingerprint is the legacy 32-bit form. */
  fingerprintLegacy: boolean;
}

export interface EncodedMenuLink {
  payload: string;
  businessName: string;
  generatedAt: string;
  /** False when WebCrypto was unavailable and the link is unsigned —
   *  the UI must label it unverified, never verified. */
  signed: boolean;
  fingerprint: string | null;
  /** ISO expiry of this link; the QR should be reprinted by then. */
  expiresAt: string;
}

function isStaleMenu(generatedAt: string | null, now: Date): boolean {
  // No date = age unknown = treat as stale (M6), never as fresh.
  if (!generatedAt) return true;
  const generated = Date.parse(generatedAt);
  if (!Number.isFinite(generated)) return true;
  const ageMs = now.getTime() - generated;
  return ageMs < 0 || ageMs > MENU_STALE_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * Encode the approved menu as a v3 link payload: business name +
 * generated-at + expiry + items, signed with this device's key
 * (payloadSign.ts). Returns null when there are no approved items or
 * the payload would exceed the link cap. If signing is unavailable
 * (non-secure context) the envelope is still produced unsigned with
 * signed:false so the UI can warn honestly instead of claiming
 * verification (its expiry is then unsigned and only a label).
 */
export async function encodeMenuLink(
  items: MenuItem[],
  options: { businessName: string; generatedAt?: string; expiresAt?: string },
): Promise<EncodedMenuLink | null> {
  const approved = sanitiseItems(items)
    .filter((i) => i.approved)
    .map(compactForHash);
  if (approved.length === 0 || approved.length > MAX_MENU_LINK_ITEMS) return null;
  const businessName = options.businessName.trim().slice(0, MAX_LINK_NAME_CHARS);
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const expiresAt = options.expiresAt ?? new Date(
    Date.parse(generatedAt) + MENU_LINK_TTL_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  const signedBody = { v: 3, b: businessName, g: generatedAt, e: expiresAt, i: approved };
  let envelope: Record<string, unknown> = { ...signedBody };
  let signed = false;
  let fingerprint: string | null = null;
  try {
    const result = await signPayloadText(canonicalJson(signedBody));
    envelope = {
      ...signedBody,
      s: result.signature,
      k: result.publicKey,
      f: result.fingerprint,
    };
    signed = true;
    fingerprint = result.fingerprint;
  } catch {
    // WebCrypto unavailable: unsigned envelope, labelled unverified by UI.
  }
  const encoded = bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify(envelope)),
  );
  if (encoded.length > MAX_MENU_HASH_CHARS) return null;
  return { payload: encoded, businessName, generatedAt, signed, fingerprint, expiresAt };
}

/**
 * Decode a customer menu link (v2 signed/unsigned envelope or legacy v1).
 * - Signature present and valid (+ fingerprint matches): 'verified'.
 * - Signature present but invalid/mismatched: 'failed', items withheld so
 *   no allergen answer can be given from a tampered menu.
 * - No signature (legacy printed QRs, unsigned fallback): 'unverified' —
 *   items decode but the UI must label them unverified with no "approved"
 *   trust language.
 * Returns null for garbage/oversized payloads.
 */
export async function decodeMenuLink(
  hash: string,
  now: Date = new Date(),
): Promise<DecodedMenuLink | null> {
  const parsed = parseMenuPayload(hash);
  if (parsed === null) return null;

  if (Array.isArray(parsed)) {
    const items = sanitiseLinkItems(parsed);
    if (!items) return null;
    return {
      items,
      businessName: '',
      generatedAt: null,
      verification: 'unverified',
      fingerprint: null,
      stale: true,
      ageUnknown: true,
      expiresAt: null,
      expired: false,
      legacyNoExpiry: true,
      fingerprintLegacy: false,
    };
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const raw = parsed as Record<string, unknown>;
  if ((raw.v !== 2 && raw.v !== 3) || !Array.isArray(raw.i)) return null;
  const businessName =
    typeof raw.b === 'string' ? raw.b.trim().slice(0, MAX_LINK_NAME_CHARS) : '';
  const generatedAt =
    typeof raw.g === 'string' && Number.isFinite(Date.parse(raw.g)) ? raw.g : null;
  // v3 must carry a sane expiry; v2 (legacy) must not carry one, so its
  // signature is never reinterpreted as covering an expiry.
  let expiresAt: string | null = null;
  if (raw.v === 3) {
    if (typeof raw.e !== 'string' || !generatedAt) return null;
    const expMs = Date.parse(raw.e);
    const genMs = Date.parse(generatedAt);
    if (!Number.isFinite(expMs) || expMs <= genMs || expMs > genMs + 366 * 24 * 60 * 60 * 1000) {
      return null;
    }
    expiresAt = raw.e;
  } else if (raw.e !== undefined) {
    return null;
  }
  const expired = expiresAt !== null && now.getTime() > Date.parse(expiresAt);
  const items = sanitiseLinkItems(raw.i);
  if (!items) return null;

  const hasSignature = typeof raw.s === 'string' && typeof raw.k === 'string';
  if (!hasSignature) {
    return {
      items,
      businessName,
      generatedAt,
      verification: 'unverified',
      fingerprint: null,
      stale: isStaleMenu(generatedAt, now),
      ageUnknown: generatedAt === null,
      expiresAt,
      expired,
      legacyNoExpiry: expiresAt === null,
      fingerprintLegacy: false,
    };
  }

  const signature = raw.s as string;
  const publicKey = raw.k as string;
  // Verify over the payload exactly as received (canonical form), not the
  // sanitised copy — any alteration to business/date/expiry/items breaks it.
  const signedBody = raw.v === 3
    ? { v: 3, b: raw.b, g: raw.g, e: raw.e, i: raw.i }
    : { v: 2, b: raw.b, g: raw.g, i: raw.i };
  // Show the fingerprint the link carries (that is what was printed);
  // legacy links carry the short 32-bit form and are labelled as such.
  let fingerprint: string | null = typeof raw.f === 'string' ? raw.f : null;
  let fingerprintLegacy = false;
  let verified = false;
  try {
    if (fingerprint === null) fingerprint = await payloadFingerprint(publicKey);
    const match = await matchPayloadFingerprint(fingerprint, publicKey);
    fingerprintLegacy = match === 'legacy';
    verified =
      match !== 'mismatch' &&
      (await verifyPayloadText(canonicalJson(signedBody), signature, publicKey));
  } catch {
    verified = false;
  }
  if (!verified || !generatedAt) {
    return {
      items: [],
      businessName: '',
      generatedAt: null,
      verification: 'failed',
      fingerprint,
      stale: false,
      ageUnknown: false,
      expiresAt: null,
      expired: false,
      legacyNoExpiry: false,
      fingerprintLegacy,
    };
  }
  return {
    items,
    businessName,
    generatedAt,
    verification: 'verified',
    fingerprint,
    stale: isStaleMenu(generatedAt, now),
    ageUnknown: false,
    expiresAt,
    expired,
    legacyNoExpiry: expiresAt === null,
    fingerprintLegacy,
  };
}
