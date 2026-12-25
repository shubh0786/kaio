import { load, save } from './storage';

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
  | 'vegan' | 'vegetarian' | 'halal-friendly' | 'gluten-free' | 'dairy-free'
  | 'nut-free' | 'spicy' | 'caffeine' | 'kids';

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
}

export const MENU_KEY = 'kaio-menu-items';

const ALLERGENS: Allergen[] = [
  'gluten', 'dairy', 'egg', 'peanut', 'tree-nut', 'soy', 'sesame',
  'fish', 'shellfish', 'mustard', 'celery', 'lupin', 'sulphites',
];

const DIETARY_TAGS: DietaryTag[] = [
  'vegan', 'vegetarian', 'halal-friendly', 'gluten-free', 'dairy-free',
  'nut-free', 'spicy', 'caffeine', 'kids',
];

const WARNING =
  'Allergy warning: this is based on the menu information the café has ' +
  'approved and cannot guarantee any item is safe for you. Recipes and ' +
  'cross-contact can change, so if you have a severe allergy please check ' +
  'with the kitchen or staff before ordering.';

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
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt
        ? raw.updatedAt
        : new Date().toISOString(),
  };
  if (price !== undefined) item.price = price;
  if (typeof raw.photo === 'string' && raw.photo) item.photo = raw.photo;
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
  /** Extra internal flags, e.g. meat/alcohol for vegan/halal derivation. */
  flag?: 'meat' | 'animal' | 'pork-or-alcohol';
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
  {
    flag: 'pork-or-alcohol',
    keywords: [
      'pork', 'bacon', 'ham', 'salami', 'pepperoni', 'prosciutto',
      'alcohol', 'wine', 'beer', 'vodka', 'gin', 'rum', 'whisky', 'whiskey',
      'liqueur', 'champagne', 'prosecco',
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
  if (!flags.has('pork-or-alcohol')) {
    tags.add('halal-friendly');
    notes.push(
      'Halal-friendly only means no pork or alcohol was spotted in the ' +
        'words given — it is not halal certification; check meat sourcing.',
    );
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
  { words: ['gluten', 'wheat'], allergens: ['gluten'] },
  { words: ['dairy', 'milk', 'lactose'], allergens: ['dairy'] },
  { words: ['egg', 'eggs'], allergens: ['egg'] },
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

export function askMenu(
  items: MenuItem[],
  question: string,
): { answer: string; matches: MenuItem[]; warning: string } {
  const approved = items.filter((i) => i.approved);
  const q = ` ${question.toLowerCase().replace(/[?!.,]/g, ' ')} `;
  const done = (answer: string, matches: MenuItem[]) => ({
    answer,
    matches,
    warning: WARNING,
  });

  if (approved.length === 0) {
    return done(
      'There are no approved menu items to show yet — please ask the ' +
        'staff what is available today.',
      [],
    );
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
  if (hasKeyword(q, 'halal')) dietary.push('halal-friendly');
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

  if (named) {
    const allergenText = named.allergens.length
      ? `It contains: ${named.allergens.join(', ')}.`
      : 'No allergens are listed for it on the approved menu.';
    const mayText = named.mayContain.length
      ? ` It may contain: ${named.mayContain.join(', ')}.`
      : '';
    const ingredientsText = named.ingredients.length
      ? ` Ingredients: ${named.ingredients.join(', ')}.`
      : '';
    let lead = `${named.name}${formatPrice(named.price)} is on the menu ` +
      `(${named.category}).`;
    if (mentioned.size > 0) {
      const hits = [...mentioned].filter((a) => named.allergens.includes(a));
      const mayHits = [...mentioned].filter(
        (a) => !named.allergens.includes(a) && named.mayContain.includes(a),
      );
      if (hits.length > 0) {
        lead = `Yes — ${named.name} contains ${hits.join(', ')} according ` +
          'to the approved menu.';
      } else if (mayHits.length > 0) {
        lead = `${named.name} may contain ${mayHits.join(', ')} according ` +
          'to the approved menu.';
      } else {
        lead = `${[...mentioned].join(', ')} is not listed for ` +
          `${named.name} on the approved menu.`;
      }
    }
    return done(`${lead} ${allergenText}${mayText}${ingredientsText}`, [named]);
  }

  if (containsIntent && mentioned.size > 0) {
    const matches = approved.filter((i) =>
      [...mentioned].some((a) => i.allergens.includes(a)),
    );
    if (matches.length === 0) {
      return done(
        `No approved menu item lists ${[...mentioned].join(', ')} as an ` +
          'allergen, but please still check with the staff.',
        [],
      );
    }
    return done(
      `These approved items list ${[...mentioned].join(', ')}: ` +
        `${listItems(matches)}.`,
      matches,
    );
  }

  const wantsMenu =
    /\b(menu|options|available|what do you have|what have you got|show me|list)\b/.test(
      q,
    );
  const hasFilter =
    allergenFree.length > 0 || dietary.length > 0 || category !== undefined || noCaffeine;
  if (!hasFilter && !wantsMenu) {
    const cats = categories.join(', ');
    return done(
      'I can help with the approved menu — try asking for vegan, ' +
        'vegetarian, halal-friendly, gluten-free, dairy-free or nut-free ' +
        `options, a category (${cats}), or about a specific item by name.`,
      [],
    );
  }

  let matches = filterMenu(approved, { allergenFree, dietary });
  if (noCaffeine) matches = matches.filter((i) => !i.dietary.includes('caffeine'));
  if (category) matches = matches.filter((i) => i.category === category);

  const wanted: string[] = [];
  if (dietary.length > 0) wanted.push(dietary.join(' and '));
  if (allergenFree.length > 0) {
    wanted.push(`without ${allergenFree.join(', ')} listed`);
  }
  if (noCaffeine) wanted.push('with no caffeine listed');
  if (category) wanted.push(`in ${category}`);
  const wantedText = wanted.length ? ` ${wanted.join(', ')}` : '';

  if (matches.length === 0) {
    return done(
      `I could not find an approved menu item${wantedText}. Please ask ` +
        'the staff — they may be able to adapt something for you.',
      [],
    );
  }
  return done(
    `Here ${matches.length === 1 ? 'is 1 approved option' : `are ${matches.length} approved options`}${wantedText}: ${listItems(matches)}.`,
    matches,
  );
}

/* ------------------------------------------------------------------ */
/* Demo seed                                                           */
/* ------------------------------------------------------------------ */

const SEED_UPDATED_AT = '2026-12-26T00:00:00.000Z';

function seedItem(
  id: string,
  name: string,
  description: string,
  ingredients: string[],
  price: number,
  category: string,
  mayContain: Allergen[] = [],
): MenuItem {
  const profile = inferProfile(name, description, ingredients);
  // A mayContain must not sit next to a contradictory "-free" tag.
  const dietary = profile.dietary.filter((tag) => {
    if (tag === 'nut-free') {
      return !mayContain.includes('peanut') && !mayContain.includes('tree-nut');
    }
    if (tag === 'gluten-free') return !mayContain.includes('gluten');
    if (tag === 'dairy-free') return !mayContain.includes('dairy');
    return true;
  });
  return {
    id,
    name,
    description,
    ingredients,
    price,
    category,
    allergens: profile.allergens,
    mayContain,
    dietary,
    approved: true,
    updatedAt: SEED_UPDATED_AT,
  };
}

export function seedDemoMenu(): MenuItem[] {
  return [
    seedItem(
      'demo-flat-white', 'Flat White',
      'Double shot espresso with steamed milk.',
      ['espresso coffee', 'milk'], 5.5, 'Coffee',
    ),
    seedItem(
      'demo-chicken-wrap', 'Chicken Wrap',
      'Grilled chicken, salad and mayo in a flour wrap.',
      ['flour wrap', 'chicken', 'lettuce', 'tomato', 'mayo'],
      14.5, 'Lunch',
    ),
    seedItem(
      'demo-vegan-salad-bowl', 'Vegan Salad Bowl',
      'Quinoa, chickpeas, avocado and tahini dressing.',
      ['quinoa', 'chickpeas', 'avocado', 'spinach', 'tahini', 'lemon'],
      16, 'Lunch',
    ),
    seedItem(
      'demo-gluten-free-brownie', 'Gluten-Free Brownie',
      'Rich chocolate brownie made without wheat flour.',
      ['cocoa', 'butter', 'egg', 'sugar', 'rice flour'],
      6, 'Cabinet', ['peanut', 'tree-nut'],
    ),
    seedItem(
      'demo-eggs-benedict', 'Eggs Benedict',
      'Poached eggs and ham on toast with hollandaise.',
      ['egg', 'ham', 'bread', 'hollandaise'],
      19, 'Breakfast',
    ),
    seedItem(
      'demo-berry-smoothie', 'Berry Smoothie',
      'Mixed berries and banana blended with oat milk.',
      ['mixed berries', 'banana', 'oat milk'],
      9, 'Drinks',
    ),
    seedItem(
      'demo-kids-pancakes', 'Kids Pancakes',
      'Small pancakes with maple syrup, for children.',
      ['flour', 'egg', 'milk', 'maple syrup'],
      10, 'Kids', ['peanut'],
    ),
    seedItem(
      'demo-salmon-bagel', 'Salmon Bagel',
      'Smoked salmon and cream cheese on a sesame bagel.',
      ['sesame bagel', 'salmon', 'cream cheese', 'capers'],
      17.5, 'Breakfast',
    ),
    seedItem(
      'demo-spicy-tofu-rice-bowl', 'Spicy Tofu Rice Bowl',
      'Chilli tofu and vegetables on rice.',
      ['tofu', 'rice', 'chilli', 'capsicum', 'sesame'],
      16.5, 'Lunch',
    ),
    seedItem(
      'demo-almond-croissant', 'Almond Croissant',
      'Flaky croissant with almond filling.',
      ['croissant', 'almond', 'butter', 'egg'],
      7.5, 'Cabinet',
    ),
  ];
}

/* ------------------------------------------------------------------ */
/* Shareable menu hash (base64url JSON, approved items, no photos)     */
/* ------------------------------------------------------------------ */

/** Encoded hashes longer than this are refused (return '') rather than
 *  producing an unusable URL. */
const MAX_MENU_HASH_CHARS = 6000;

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

export function encodeMenuHash(items: MenuItem[]): string {
  const approved = sanitiseItems(items)
    .filter((i) => i.approved)
    .map((item) => {
      const copy: MenuItem = { ...item };
      delete copy.photo;
      return copy;
    });
  const json = JSON.stringify(approved);
  const encoded = bytesToBase64Url(new TextEncoder().encode(json));
  return encoded.length > MAX_MENU_HASH_CHARS ? '' : encoded;
}

export function decodeMenuHash(hash: string): MenuItem[] | null {
  if (typeof hash !== 'string') return null;
  let text = hash.trim();
  if (text.startsWith('#')) text = text.slice(1);
  if (text.startsWith('menu=')) text = text.slice('menu='.length);
  try {
    text = decodeURIComponent(text);
  } catch {
    return null;
  }
  if (!text || !/^[A-Za-z0-9_-]+={0,2}$/.test(text)) return null;
  const bytes = base64UrlToBytes(text);
  if (!bytes) return null;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(parsed)) return null;
    return sanitiseItems(parsed);
  } catch {
    return null;
  }
}
