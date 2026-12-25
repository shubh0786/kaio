import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  askMenu,
  decodeMenuHash,
  encodeMenuHash,
  filterMenu,
  inferProfile,
  loadMenu,
  MENU_KEY,
  saveMenu,
  seedDemoMenu,
  type MenuItem,
} from '../src/lib/menuAssistant';
import { installLocalStorageStub, type LocalStorageStub } from './localStorageStub';

let store: LocalStorageStub;
beforeEach(() => {
  store = installLocalStorageStub();
});

function item(overrides: Partial<MenuItem>): MenuItem {
  return {
    id: 'item-1',
    name: 'Test Item',
    description: '',
    ingredients: [],
    category: 'Lunch',
    allergens: [],
    mayContain: [],
    dietary: [],
    approved: true,
    updatedAt: '2026-12-26T00:00:00.000Z',
    ...overrides,
  };
}

test('inferProfile: core allergen keywords', () => {
  const profile = inferProfile(
    'Chicken Wrap',
    'With cheese and mayo',
    ['flour wrap', 'chicken', 'cheese', 'mayo'],
  );
  assert.deepEqual(profile.allergens, ['gluten', 'dairy', 'egg']);
  assert.ok(!profile.dietary.includes('gluten-free'));
  assert.ok(!profile.dietary.includes('dairy-free'));
  assert.ok(profile.dietary.includes('nut-free'));
  // Chicken: not vegan/vegetarian, but halal-friendly (no pork/alcohol).
  assert.ok(!profile.dietary.includes('vegan'));
  assert.ok(!profile.dietary.includes('vegetarian'));
  assert.ok(profile.dietary.includes('halal-friendly'));
  assert.ok(profile.notes.some((n) => n.includes('Contains gluten')));
});

test('inferProfile: nuts, soy, sesame, seafood, mustard, celery', () => {
  assert.deepEqual(
    inferProfile('Satay', '', ['peanut', 'soy sauce']).allergens,
    ['gluten', 'peanut', 'soy'],
  );
  assert.deepEqual(
    inferProfile('Slice', '', ['almond', 'walnut', 'cashew', 'hazelnut'])
      .allergens,
    ['tree-nut'],
  );
  assert.deepEqual(
    inferProfile('Bowl', '', ['tofu', 'tahini', 'sesame']).allergens,
    ['soy', 'sesame'],
  );
  assert.deepEqual(
    inferProfile('Platter', '', ['salmon', 'prawn', 'mustard', 'celery'])
      .allergens,
    ['fish', 'shellfish', 'mustard', 'celery'],
  );
  assert.deepEqual(
    inferProfile('Pasta', '', ['pasta', 'cream', 'butter', 'yoghurt', 'egg'])
      .allergens,
    ['gluten', 'dairy', 'egg'],
  );
  assert.deepEqual(
    inferProfile('Toast', '', ['bread', 'milk']).allergens,
    ['gluten', 'dairy'],
  );
});

test('inferProfile: vegan/vegetarian/halal derivation', () => {
  const vegan = inferProfile('Vegan Salad Bowl', '', [
    'quinoa', 'chickpeas', 'avocado', 'tahini',
  ]);
  assert.deepEqual(vegan.allergens, ['sesame']);
  for (const tag of ['vegan', 'vegetarian', 'gluten-free', 'dairy-free',
    'nut-free', 'halal-friendly'] as const) {
    assert.ok(vegan.dietary.includes(tag), tag);
  }

  const eggs = inferProfile('Eggs Benedict', '', ['egg', 'ham', 'bread']);
  assert.ok(!eggs.dietary.includes('vegan'));
  assert.ok(!eggs.dietary.includes('vegetarian'));
  assert.ok(!eggs.dietary.includes('halal-friendly')); // ham

  const bacon = inferProfile('Breakfast', '', ['bacon', 'beef sausage']);
  assert.ok(!bacon.dietary.includes('halal-friendly'));
  assert.ok(!bacon.dietary.includes('vegetarian'));

  const wine = inferProfile('Sauce', '', ['red wine', 'tomato']);
  assert.ok(!wine.dietary.includes('halal-friendly'));

  const fish = inferProfile('Salmon Bagel', '', ['bagel', 'salmon']);
  assert.ok(!fish.dietary.includes('vegetarian'));
  assert.ok(fish.dietary.includes('halal-friendly'));

  // Dairy/egg alone: vegetarian but not vegan.
  const flatWhite = inferProfile('Flat White', '', ['espresso coffee', 'milk']);
  assert.ok(flatWhite.dietary.includes('vegetarian'));
  assert.ok(!flatWhite.dietary.includes('vegan'));
  assert.ok(flatWhite.dietary.includes('caffeine'));
});

test('inferProfile: spicy, caffeine and kids tags', () => {
  const spicy = inferProfile('Spicy Tofu Bowl', 'with chilli', ['tofu']);
  assert.ok(spicy.dietary.includes('spicy'));
  assert.ok(inferProfile('Kids Pancakes', 'for children', ['flour'])
    .dietary.includes('kids'));
  assert.ok(inferProfile('Long Black', '', ['coffee'])
    .dietary.includes('caffeine'));
});

test('inferProfile: free-from claims and plant milks do not self-trigger', () => {
  const brownie = inferProfile(
    'Gluten-Free Brownie',
    'Made without wheat flour',
    ['cocoa', 'butter', 'egg', 'rice flour'],
  );
  assert.deepEqual(brownie.allergens, ['dairy', 'egg']);
  assert.ok(brownie.dietary.includes('gluten-free'));

  const smoothie = inferProfile('Berry Smoothie', '', [
    'berries', 'banana', 'oat milk',
  ]);
  assert.deepEqual(smoothie.allergens, []);
  assert.ok(smoothie.dietary.includes('vegan'));
  assert.ok(smoothie.dietary.includes('dairy-free'));

  // Almond milk is a tree nut, not dairy; peanut butter is not dairy.
  assert.deepEqual(
    inferProfile('Latte', '', ['coffee', 'almond milk']).allergens,
    ['tree-nut'],
  );
  assert.deepEqual(
    inferProfile('Snack', '', ['peanut butter']).allergens,
    ['peanut'],
  );
  assert.deepEqual(inferProfile('Eggplant Bake', '', ['eggplant']).allergens, []);

  // A contradicted claim is flagged and the allergen wins.
  const conflict = inferProfile('Gluten-Free Cake', '', ['wheat flour', 'egg']);
  assert.ok(conflict.allergens.includes('gluten'));
  assert.ok(!conflict.dietary.includes('gluten-free'));
  assert.ok(conflict.notes.some((n) => n.includes('gluten-free but')));
});

test('loadMenu/saveMenu round-trip under kaio-menu-items; corrupt data is safe', () => {
  assert.equal(MENU_KEY, 'kaio-menu-items');
  assert.deepEqual(loadMenu(), []);

  const items = seedDemoMenu().slice(0, 2);
  saveMenu(items);
  assert.ok(store.getItem(MENU_KEY)?.includes('Flat White'));
  assert.deepEqual(loadMenu(), items);

  store.setItem(MENU_KEY, '{not json');
  assert.deepEqual(loadMenu(), []);
  store.setItem(MENU_KEY, '{"not":"an array"}');
  assert.deepEqual(loadMenu(), []);
});

test('loadMenu migrates the legacy allergen-register shape as unapproved', () => {
  store.setItem(
    MENU_KEY,
    JSON.stringify([
      {
        id: 'legacy-1',
        name: 'Old Muffin',
        category: 'Cabinet',
        allergens: ['Gluten', 'Eggs', 'Nuts', 'Molluscs', 'Bogus'],
        notes: 'Baked daily',
      },
      { name: '' },
      'garbage',
    ]),
  );
  const loaded = loadMenu();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].name, 'Old Muffin');
  assert.equal(loaded[0].description, 'Baked daily');
  assert.deepEqual(loaded[0].allergens, ['gluten', 'egg', 'tree-nut', 'shellfish']);
  assert.equal(loaded[0].approved, false);
});

test('seedDemoMenu: 8-10 approved cafe items with prices and categories', () => {
  const seed = seedDemoMenu();
  assert.ok(seed.length >= 8 && seed.length <= 10, String(seed.length));
  assert.ok(seed.every((i) => i.approved));
  assert.equal(new Set(seed.map((i) => i.id)).size, seed.length);
  const names = seed.map((i) => i.name);
  for (const expected of ['Flat White', 'Chicken Wrap', 'Vegan Salad Bowl',
    'Gluten-Free Brownie', 'Eggs Benedict', 'Berry Smoothie',
    'Kids Pancakes', 'Salmon Bagel']) {
    assert.ok(names.includes(expected), expected);
  }
  for (const seeded of seed) {
    assert.ok(seeded.ingredients.length > 0, seeded.name);
    assert.ok((seeded.price ?? 0) > 0, seeded.name);
    assert.ok(seeded.category.length > 0, seeded.name);
    assert.ok(seeded.updatedAt.length > 0, seeded.name);
  }
  const brownie = seed.find((i) => i.name === 'Gluten-Free Brownie');
  assert.ok(brownie?.dietary.includes('gluten-free'));
  assert.ok(!brownie?.allergens.includes('gluten'));
  const bowl = seed.find((i) => i.name === 'Vegan Salad Bowl');
  assert.ok(bowl?.dietary.includes('vegan'));
});

test('askMenu: only approved items, whatever the question', () => {
  const menu = [
    ...seedDemoMenu(),
    item({
      id: 'secret',
      name: 'Secret Vegan Bowl',
      ingredients: ['quinoa'],
      dietary: ['vegan', 'vegetarian', 'gluten-free', 'dairy-free', 'nut-free'],
      approved: false,
    }),
  ];
  const vegan = askMenu(menu, 'What vegan options do you have?');
  assert.ok(vegan.matches.length > 0);
  assert.ok(vegan.matches.every((i) => i.approved));
  assert.ok(!vegan.matches.some((i) => i.id === 'secret'));
  assert.ok(!vegan.answer.includes('Secret'));

  // Naming an unapproved item does not reveal it.
  const named = askMenu(menu, 'What is in the Secret Vegan Bowl?');
  assert.ok(!named.matches.some((i) => i.id === 'secret'));
  assert.ok(!named.answer.includes('Secret Vegan Bowl'));

  const all = askMenu(menu, 'Show me the menu');
  assert.equal(all.matches.length, seedDemoMenu().length);
});

test('askMenu: allergen-free, dietary, category and named-item questions', () => {
  const menu = seedDemoMenu();

  const glutenFree = askMenu(menu, 'Do you have anything gluten free?');
  assert.ok(glutenFree.matches.some((i) => i.name === 'Gluten-Free Brownie'));
  assert.ok(glutenFree.matches.every(
    (i) => !i.allergens.includes('gluten') && !i.mayContain.includes('gluten'),
  ));

  const nutFree = askMenu(menu, 'I have a nut allergy, what can I eat?');
  assert.ok(nutFree.matches.length > 0);
  assert.ok(nutFree.matches.every(
    (i) =>
      !i.allergens.includes('peanut') && !i.allergens.includes('tree-nut') &&
      !i.mayContain.includes('peanut') && !i.mayContain.includes('tree-nut'),
  ));
  // Brownie/kids pancakes only *may* contain nuts — still excluded.
  assert.ok(!nutFree.matches.some((i) => i.name === 'Gluten-Free Brownie'));

  const noDairy = askMenu(menu, 'Anything without dairy?');
  assert.ok(noDairy.matches.every((i) => !i.allergens.includes('dairy')));

  const halal = askMenu(menu, 'What is halal?');
  assert.ok(halal.matches.length > 0);
  assert.ok(!halal.matches.some((i) => i.name === 'Eggs Benedict'));

  const breakfast = askMenu(menu, 'What breakfast options are there?');
  assert.deepEqual(
    breakfast.matches.map((i) => i.name).sort(),
    ['Eggs Benedict', 'Salmon Bagel'],
  );

  const kids = askMenu(menu, 'Anything for kids?');
  assert.deepEqual(kids.matches.map((i) => i.name), ['Kids Pancakes']);

  const named = askMenu(menu, 'Does the Chicken Wrap contain egg?');
  assert.deepEqual(named.matches.map((i) => i.name), ['Chicken Wrap']);
  assert.match(named.answer, /contains egg/);

  const ingredients = askMenu(menu, 'What is in the Salmon Bagel?');
  assert.match(ingredients.answer, /salmon/);
  assert.match(ingredients.answer, /contains: gluten, sesame, fish|contains:/);

  const none = askMenu(menu, 'What vegan breakfast options are there?');
  assert.deepEqual(none.matches, []);
  assert.match(none.answer, /could not find/i);
});

test('askMenu: always warns, never guarantees safety', () => {
  const menu = seedDemoMenu();
  for (const question of [
    'What vegan options do you have?',
    'Anything gluten free?',
    'Does the Chicken Wrap contain egg?',
    'Show me the menu',
    'blah blah',
    '',
  ]) {
    const result = askMenu(menu, question);
    assert.match(result.warning, /severe allergy/i, question);
    assert.match(result.warning, /check with the kitchen/i, question);
    assert.match(result.warning, /cannot guarantee/i, question);
    assert.doesNotMatch(
      result.answer,
      /guaranteed safe|100% safe|completely safe|safe for you to eat/i,
      question,
    );
  }
  // Even with nothing approved.
  const empty = askMenu([], 'What do you have?');
  assert.deepEqual(empty.matches, []);
  assert.match(empty.warning, /severe allergy/i);
});

test('filterMenu: query, allergenFree (incl. mayContain) and dietary', () => {
  const menu = [
    ...seedDemoMenu(),
    item({
      id: 'draft',
      name: 'Draft Salad',
      ingredients: ['quinoa'],
      dietary: ['vegan'],
      approved: false,
    }),
  ];
  assert.deepEqual(
    filterMenu(menu, { query: 'salmon' }).map((i) => i.name),
    ['Salmon Bagel'],
  );
  assert.ok(filterMenu(menu, { query: 'QUINOA' }).length >= 2);

  const nutFree = filterMenu(menu, { allergenFree: ['peanut', 'tree-nut'] });
  assert.ok(nutFree.every(
    (i) =>
      !i.allergens.includes('peanut') && !i.mayContain.includes('peanut') &&
      !i.allergens.includes('tree-nut') && !i.mayContain.includes('tree-nut'),
  ));

  // Staff filtering keeps unapproved items (askMenu is the customer gate).
  const vegan = filterMenu(menu, { dietary: ['vegan'] });
  assert.ok(vegan.some((i) => i.id === 'draft'));
  assert.ok(vegan.some((i) => i.name === 'Vegan Salad Bowl'));

  // A tag contradicted by the allergen list is not trusted.
  const lying = item({
    id: 'lying',
    name: 'Lying Cake',
    allergens: ['gluten'],
    dietary: ['gluten-free'],
  });
  assert.deepEqual(filterMenu([lying], { dietary: ['gluten-free'] }), []);
  assert.deepEqual(filterMenu(menu, {}).length, menu.length);
});

test('encodeMenuHash/decodeMenuHash: approved only, photos stripped, round-trips', () => {
  const menu = [
    ...seedDemoMenu(),
    item({ id: 'draft', name: 'Draft Item', approved: false }),
  ];
  menu[0] = { ...menu[0], photo: 'data:image/jpeg;base64,AAAA' };

  const hash = encodeMenuHash(menu);
  assert.ok(hash.length > 0);
  assert.ok(hash.length <= 6000, String(hash.length));
  assert.match(hash, /^[A-Za-z0-9_-]+$/); // base64url, no padding

  const decoded = decodeMenuHash(hash);
  assert.ok(decoded);
  assert.equal(decoded.length, seedDemoMenu().length);
  assert.ok(decoded.every((i) => i.approved));
  assert.ok(!decoded.some((i) => i.id === 'draft'));
  assert.ok(decoded.every((i) => i.photo === undefined));
  assert.deepEqual(
    decoded.map((i) => i.name),
    seedDemoMenu().map((i) => i.name),
  );

  // Hash-prefix forms decode too.
  assert.deepEqual(decodeMenuHash(`#${hash}`), decoded);
  assert.deepEqual(decodeMenuHash(`#menu=${hash}`), decoded);

  // Unicode survives the round-trip.
  const unicode = [item({ id: 'u', name: 'Café — jalapeño poppers' })];
  assert.equal(decodeMenuHash(encodeMenuHash(unicode))?.[0].name,
    'Café — jalapeño poppers');
});

test('encodeMenuHash refuses oversized menus; decodeMenuHash rejects garbage', () => {
  const huge = Array.from({ length: 60 }, (_, i) =>
    item({
      id: `huge-${i}`,
      name: `Very Long Menu Item Number ${i} With Extra Words`,
      description: 'A generously described dish. '.repeat(4),
      ingredients: ['ingredient one', 'ingredient two', 'ingredient three'],
    }),
  );
  assert.equal(encodeMenuHash(huge), '');

  assert.equal(decodeMenuHash(''), null);
  assert.equal(decodeMenuHash('!!!not base64!!!'), null);
  assert.equal(decodeMenuHash('aGVsbG8'), null); // "hello", not JSON array
  assert.equal(decodeMenuHash('eyJub3QiOiJhbiBhcnJheSJ9'), null); // JSON object
});
