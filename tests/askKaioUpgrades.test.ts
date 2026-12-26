import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  approvedNutrition,
  askMenu,
  decodeMenuHash,
  encodeMenuHash,
  estimateNutrition,
  formatNutrition,
  loadMenu,
  saveMenu,
  type MenuItem,
} from '../src/lib/menuAssistant';
import { testMenuItems } from './menuFixture';
import {
  ASK_LANGUAGES,
  getAskStrings,
  loadAskLanguage,
  normalizeAskQuestion,
  saveAskLanguage,
  type AskLanguage,
} from '../src/lib/askKaioI18n';
import {
  clearResolvedUnanswered,
  loadUnanswered,
  logUnanswered,
  markUnansweredResolved,
  unansweredCounts,
  UNANSWERED_KEY,
  MAX_UNANSWERED_ENTRIES,
} from '../src/lib/askKaioLog';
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
    removableIngredients: [],
    modifications: [],
    ...overrides,
  };
}

/* ---------------- Nutrition ---------------- */

test('estimateNutrition: category base + ingredient adjustments, draft notes', () => {
  const wrap = estimateNutrition(
    'Chicken Wrap', '', ['flour wrap', 'chicken', 'lettuce', 'tomato', 'mayo'], 'Lunch',
  );
  assert.ok(wrap.kcal >= 600 && wrap.kcal <= 1000, String(wrap.kcal));
  assert.ok(wrap.proteinG >= 30, String(wrap.proteinG));
  assert.ok(wrap.carbsG > 0 && wrap.fatG > 0);
  assert.match(wrap.notes.join(' '), /draft estimate/i);
  assert.match(wrap.notes.join(' '), /approve/i);

  const black = estimateNutrition('Long Black', '', ['espresso coffee'], 'Coffee');
  assert.ok(black.kcal <= 10, String(black.kcal));

  const flatWhite = estimateNutrition('Flat White', '', ['espresso coffee', 'milk'], 'Coffee');
  assert.ok(flatWhite.kcal > black.kcal && flatWhite.kcal < 300);

  // Unknown category/ingredients still yields a sane draft.
  const mystery = estimateNutrition('Mystery', '', [], 'Specials');
  assert.ok(mystery.kcal > 0 && mystery.proteinG >= 0);
});

test('nutrition: shown only when owner-approved (item + values)', () => {
  const draft = item({
    name: 'Draft Bowl',
    nutrition: { kcal: 999, proteinG: 88, carbsG: 77, fatG: 66, approved: false },
  });
  const approvedItem = item({
    id: 'ok', name: 'Approved Bowl',
    nutrition: { kcal: 450, proteinG: 30, carbsG: 40, fatG: 15, approved: true },
  });
  const unapprovedItem = item({
    id: 'hidden', name: 'Hidden Bowl', approved: false,
    nutrition: { kcal: 111, approved: true },
  });

  assert.equal(approvedNutrition(draft), null);
  assert.equal(approvedNutrition(unapprovedItem), null);
  assert.equal(approvedNutrition(approvedItem)?.kcal, 450);
  assert.match(formatNutrition(approvedItem.nutrition!), /450 kcal/);
  assert.match(formatNutrition(approvedItem.nutrition!), /30g protein/);

  const menu = [draft, approvedItem, unapprovedItem];
  const namedDraft = askMenu(menu, 'How many calories in the Draft Bowl?');
  assert.doesNotMatch(namedDraft.answer, /999|88g/);
  assert.match(namedDraft.answer, /not been owner-approved/i);
  assert.equal(namedDraft.unanswered, true);
  assert.match(namedDraft.warning, /severe allergy/i);

  const namedOk = askMenu(menu, 'What is the nutrition of the Approved Bowl?');
  assert.match(namedOk.answer, /450 kcal/);
  assert.match(namedOk.answer, /30g protein/);
  assert.equal(namedOk.unanswered, false);

  // General nutrition lists approved values only.
  const general = askMenu(menu, 'Show me nutrition for the menu');
  assert.match(general.answer, /Approved Bowl/);
  assert.doesNotMatch(general.answer, /999|Draft Bowl|Hidden Bowl/);
  assert.deepEqual(general.matches.map((i) => i.name), ['Approved Bowl']);
});

test('nutrition: lowest-calorie and high-protein ranking', () => {
  const menu = [
    item({ id: 'a', name: 'Light Salad', nutrition: { kcal: 300, proteinG: 10, approved: true } }),
    item({ id: 'b', name: 'Protein Plate', nutrition: { kcal: 700, proteinG: 55, approved: true } }),
    item({ id: 'c', name: 'Mid Bowl', nutrition: { kcal: 500, proteinG: 25, approved: true } }),
    item({ id: 'd', name: 'No Data Dish' }),
  ];
  const lowest = askMenu(menu, 'What are the lowest calorie options?');
  assert.deepEqual(
    lowest.matches.map((i) => i.name),
    ['Light Salad', 'Mid Bowl', 'Protein Plate'],
  );
  const protein = askMenu(menu, 'Any high protein options?');
  assert.equal(protein.matches[0].name, 'Protein Plate');

  const none = askMenu([item({ name: 'Plain' })], 'How many calories?');
  assert.deepEqual(none.matches, []);
  assert.equal(none.unanswered, true);
  assert.match(none.answer, /owner-approved nutrition/i);
});

test('nutrition + modifications survive save/load; bad values sanitised', () => {
  saveMenu([
    item({
      name: 'Saved Bowl',
      nutrition: { kcal: 450.6, proteinG: 30, carbsG: -5, fatG: Number.NaN, approved: true },
      removableIngredients: ['mayo', ' Mayo ', 'tomato'],
      modifications: ['make it mild', ''],
    }),
  ]);
  const [loaded] = loadMenu();
  assert.equal(loaded.nutrition?.kcal, 451);
  assert.equal(loaded.nutrition?.proteinG, 30);
  assert.equal(loaded.nutrition?.carbsG, undefined);
  assert.equal(loaded.nutrition?.fatG, undefined);
  assert.deepEqual(loaded.removableIngredients, ['mayo', 'tomato']);
  assert.deepEqual(loaded.modifications, ['make it mild']);

  // Unapproved nutrition never travels in a customer link; approved does.
  const hash = encodeMenuHash([
    item({ id: 'x', name: 'Draft Nutri', nutrition: { kcal: 999, approved: false } }),
    item({ id: 'y', name: 'Ok Nutri', nutrition: { kcal: 400, approved: true } }),
  ]);
  const decoded = decodeMenuHash(hash);
  assert.equal(decoded?.find((i) => i.name === 'Draft Nutri')?.nutrition, undefined);
  assert.equal(decoded?.find((i) => i.name === 'Ok Nutri')?.nutrition?.kcal, 400);
});

/* ---------------- Modifications ---------------- */

test('modifications: can make without X (named, general, not removable)', () => {
  const menu = testMenuItems();

  const yes = askMenu(menu, 'Can you make the Chicken Wrap without mayo?');
  assert.match(yes.answer, /without mayo/i);
  assert.match(yes.answer, /removable/i);
  assert.match(yes.answer, /cross-contact/i);
  assert.match(yes.warning, /severe allergy/i);
  assert.deepEqual(yes.matches.map((i) => i.name), ['Chicken Wrap']);
  assert.equal(yes.unanswered, false);

  // Ingredient present but not owner-listed as removable.
  const no = askMenu(menu, 'Can you make the Chicken Wrap without chicken?');
  assert.match(no.answer, /not listed as removable/i);
  assert.equal(no.unanswered, true);

  // Not an ingredient at all.
  const absent = askMenu(menu, 'Can you make the Chicken Wrap without peanuts?');
  assert.match(absent.answer, /not listed as an ingredient/i);

  // General: what can be made without tahini / cream cheese?
  const general = askMenu(menu, 'What can be made without tahini?');
  assert.deepEqual(general.matches.map((i) => i.name), ['Vegan Salad Bowl']);
  const generalNone = askMenu(menu, 'What can be made without bacon?');
  assert.deepEqual(generalNone.matches, []);
  assert.equal(generalNone.unanswered, true);

  // Allergen term via removable ingredient: salmon bagel without dairy
  // (cream cheese removable), eggs benedict without dairy (hollandaise).
  const dairy = askMenu(menu, 'Can you make the Salmon Bagel without dairy?');
  assert.match(dairy.answer, /can usually make Salmon Bagel without dairy/i);

  // Modification list + swap phrasing.
  const list = askMenu(menu, 'What modifications can I make to the Flat White?');
  assert.match(list.answer, /oat milk/);
  const swap = askMenu(menu, 'Can I swap milk for oat milk in the Flat White?');
  assert.match(swap.answer, /without milk|removable/i);
  assert.equal(swap.unanswered, false);

  // Named-item answer surfaces removable/modifications + approved nutrition.
  const named = askMenu(menu, 'What is in the Chicken Wrap?');
  assert.match(named.answer, /Can make without: mayo/);
  assert.match(named.answer, /kcal/);

  // Plain allergen-free filtering is unchanged by modification parsing.
  const withoutCheese = askMenu(menu, 'Anything without cheese?');
  assert.ok(withoutCheese.matches.length > 0);
  assert.ok(withoutCheese.matches.every((i) => !i.allergens.includes('dairy')));

  const glutenFree = askMenu(menu, 'Anything without gluten?');
  assert.ok(glutenFree.matches.length > 0);
  assert.ok(glutenFree.matches.every((i) => !i.allergens.includes('gluten')));
});

/* ---------------- Unanswered log ---------------- */

test('askMenu flags unanswered questions (no match / missing info)', () => {
  const menu = testMenuItems();
  assert.equal(askMenu(menu, 'Do you sell sushi?').unanswered, true);
  assert.equal(askMenu(menu, 'What vegan breakfast options are there?').unanswered, true);
  assert.equal(askMenu(menu, 'What vegan options do you have?').unanswered, false);
  assert.equal(askMenu(menu, 'Show me the menu').unanswered, false);
  assert.equal(askMenu([], 'What do you have?').unanswered, true);
  assert.equal(askMenu(menu, '').unanswered, false);
});

test('unanswered log: dedupe, counts, resolve, reopen, clear, cap, corrupt', () => {
  assert.deepEqual(loadUnanswered(), []);
  logUnanswered('Do you sell sushi?', '2026-12-26T01:00:00.000Z');
  logUnanswered('do you sell sushi', '2026-12-26T02:00:00.000Z');
  logUnanswered('Any kombucha?', '2026-12-26T03:00:00.000Z');
  logUnanswered('  ', '2026-12-26T03:00:00.000Z');

  let entries = loadUnanswered();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].question, 'Do you sell sushi?'); // most asked first
  assert.equal(entries[0].count, 2);
  assert.deepEqual(unansweredCounts(entries), {
    total: 2, open: 2, resolved: 0, totalAsks: 3,
  });

  const sushiId = entries[0].id;
  entries = markUnansweredResolved(sushiId, true, '2026-12-26T04:00:00.000Z');
  assert.equal(unansweredCounts(entries).open, 1);
  assert.equal(entries.find((e) => e.id === sushiId)?.resolved, true);
  assert.ok(entries.find((e) => e.id === sushiId)?.resolvedAt);

  // Asked again -> reopens with a bumped count.
  entries = logUnanswered('Do you sell sushi?', '2026-12-26T05:00:00.000Z');
  const sushi = entries.find((e) => e.id === sushiId);
  assert.equal(sushi?.resolved, false);
  assert.equal(sushi?.count, 3);
  assert.equal(sushi?.resolvedAt, undefined);

  // Resolve + clear resolved keeps open entries.
  markUnansweredResolved(sushiId);
  entries = clearResolvedUnanswered();
  assert.deepEqual(entries.map((e) => e.question), ['Any kombucha?']);

  // Corrupt storage is safe.
  store.setItem(UNANSWERED_KEY, '{not json');
  assert.deepEqual(loadUnanswered(), []);
  store.setItem(UNANSWERED_KEY, JSON.stringify([{ question: '' }, 'junk', { question: 'Real?' }]));
  assert.deepEqual(loadUnanswered().map((e) => e.question), ['Real?']);

  // Cap holds.
  store.setItem(UNANSWERED_KEY, '[]');
  for (let i = 0; i < MAX_UNANSWERED_ENTRIES + 25; i++) {
    logUnanswered(`Question number ${i}?`, '2026-12-26T06:00:00.000Z');
  }
  assert.ok(loadUnanswered().length <= MAX_UNANSWERED_ENTRIES);
});

/* ---------------- Multi-language ---------------- */

test('i18n: every language has greeting, filters, warning and templates', () => {
  assert.deepEqual(ASK_LANGUAGES.map((l) => l.id), ['en', 'mi', 'es', 'hi']);
  for (const { id } of ASK_LANGUAGES) {
    const s = getAskStrings(id);
    assert.ok(s.greeting.length > 0, id);
    assert.ok(s.warningShort.length > 0, id);
    assert.ok(s.examples.length >= 4, id);
    for (const filterId of ['gluten-free', 'dairy-free', 'nut-free', 'vegan',
      'vegetarian', 'kids', 'no-caffeine']) {
      assert.ok(s.filters[filterId]?.length > 0, `${id} ${filterId}`);
    }
    for (const key of ['gluten', 'dairy', 'egg', 'peanut', 'tree-nut', 'soy',
      'sesame', 'fish', 'shellfish', 'mustard', 'celery', 'lupin', 'sulphites']) {
      assert.ok(s.allergens[key]?.length > 0, `${id} allergen ${key}`);
    }
  }
  // Warnings actually differ per language and keep the severe-allergy point.
  const warnings = ASK_LANGUAGES.map((l) => getAskStrings(l.id).warning);
  assert.equal(new Set(warnings).size, 4);
  assert.match(getAskStrings('en').warning, /severe allergy/i);
  assert.match(getAskStrings('mi').warning, /pāwera kino/);
  assert.match(getAskStrings('es').warning, /alergia grave/);
  assert.match(getAskStrings('hi').warning, /गंभीर एलर्जी/);

  saveAskLanguage('es');
  assert.equal(loadAskLanguage(), 'es');
  store.setItem('kaio-ask-language', 'xx');
  assert.equal(loadAskLanguage(), 'en');
});

test('i18n: answers in te reo / Spanish / Hindi, item names unchanged', () => {
  const menu = testMenuItems();

  const es = askMenu(menu, '¿Qué hay sin gluten?', { language: 'es' });
  assert.ok(es.matches.some((i) => i.name === 'Gluten-Free Brownie'));
  assert.match(es.answer, /opciones aprobadas|opción aprobada/);
  assert.match(es.warning, /alergia grave/);
  assert.equal(es.unanswered, false);

  const mi = askMenu(menu, 'He aha ngā kai kore gluten?', { language: 'mi' });
  assert.ok(mi.matches.some((i) => i.name === 'Gluten-Free Brownie'));
  assert.match(mi.answer, /kōwhiringa/);
  assert.match(mi.warning, /pāwera kino/);

  const hi = askMenu(menu, 'ग्लूटेन-मुक्त क्या है?', { language: 'hi' });
  assert.ok(hi.matches.some((i) => i.name === 'Gluten-Free Brownie'));
  assert.match(hi.answer, /स्वीकृत विकल्प/);
  assert.match(hi.warning, /गंभीर एलर्जी/);

  // Vegan / kids / no-caffeine phrases in each language.
  assert.ok(askMenu(menu, '¿Opciones veganas?', { language: 'es' })
    .matches.some((i) => i.name === 'Vegan Salad Bowl'));
  assert.ok(askMenu(menu, 'He kai mō ngā tamariki?', { language: 'mi' })
    .matches.some((i) => i.name === 'Kids Pancakes'));
  assert.ok(askMenu(menu, 'बच्चों के लिए विकल्प?', { language: 'hi' })
    .matches.some((i) => i.name === 'Kids Pancakes'));
  const noCaffeineEs = askMenu(menu, '¿Qué hay sin cafeína?', { language: 'es' });
  assert.ok(noCaffeineEs.matches.length > 0);
  assert.ok(noCaffeineEs.matches.every((i) => !i.dietary.includes('caffeine')));

  // Nutrition + modification answers localise; names stay English.
  const nutritionEs = askMenu(menu, '¿Cuántas calorías tiene el Chicken Wrap?', { language: 'es' });
  assert.match(nutritionEs.answer, /Chicken Wrap/);
  assert.match(nutritionEs.answer, /kcal/);
  assert.match(nutritionEs.answer, /proteína/);

  const modEs = askMenu(menu, '¿Pueden hacer el Chicken Wrap sin mayonesa?', { language: 'es' });
  assert.match(modEs.answer, /Chicken Wrap sin mayo/);
  assert.equal(modEs.unanswered, false);

  const modHi = askMenu(menu, 'Chicken Wrap बिना चीज़ के बन सकता है?', { language: 'hi' });
  // Cheese is not listed in the wrap — answered, not a crash, warning kept.
  assert.match(modHi.warning, /गंभीर एलर्जी/);
  assert.ok(modHi.answer.includes('Chicken Wrap'));

  // English default unchanged.
  const en = askMenu(menu, "What's gluten-free?");
  assert.match(en.warning, /severe allergy/i);
  assert.match(en.answer, /approved options/);
});

test('i18n: normalizeAskQuestion maps common phrases to parser keywords', () => {
  assert.match(normalizeAskQuestion('¿Qué hay sin gluten?'), /gluten-free/);
  assert.match(normalizeAskQuestion('He kai kore miraka?'), /dairy-free/);
  assert.match(normalizeAskQuestion('शाकाहारी विकल्प'), /vegetarian/);
  assert.match(normalizeAskQuestion('sin queso'), /without cheese/);
  // Item names pass through.
  assert.match(normalizeAskQuestion('Chicken Wrap sin mayonesa'), /chicken wrap without mayo/);
});

test('test fixture carries approved nutrition + modifications and fits a link', () => {
  const seed = testMenuItems();
  assert.ok(seed.every((i) => approvedNutrition(i) !== null));
  assert.ok(seed.some((i) => (i.removableIngredients?.length ?? 0) > 0));
  assert.ok(seed.some((i) => (i.modifications?.length ?? 0) > 0));
  const hash = encodeMenuHash(seed);
  assert.ok(hash.length > 0 && hash.length <= 6000, String(hash.length));
  const decoded = decodeMenuHash(hash);
  assert.equal(decoded?.length, seed.length);
  assert.ok(decoded?.every((i) => approvedNutrition(i) !== null));
  // Language type is exported for UI use.
  const lang: AskLanguage = 'mi';
  assert.equal(getAskStrings(lang).filters.vegan, 'Kore hua kararehe');
});
