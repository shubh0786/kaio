import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedMajesticMenu } from '../src/lib/majesticMenu';
import { askMenu, approvedNutrition } from '../src/lib/menuAssistant';

test('Majestic seed: full menu with NZD prices, all unapproved for owner check', () => {
  const menu = seedMajesticMenu();
  assert.equal(menu.length, 62, `expected exactly the 62 online-menu items, got ${menu.length}`);
  assert.equal(new Set(menu.map((i) => i.id)).size, menu.length, 'ids unique');
  for (const item of menu) {
    assert.equal(item.approved, false, `${item.name} must start unapproved`);
    assert.ok(item.price !== undefined && item.price > 0, `${item.name} has a price`);
    assert.ok(item.ingredients.length > 0, `${item.name} has ingredients`);
    assert.equal(approvedNutrition(item), null, `${item.name} nutrition hidden until approved`);
  }
  const byName = new Map(menu.map((i) => [i.name, i]));
  assert.equal(byName.get('Flat White')?.price, 5.5);
  assert.equal(byName.get('Majestic Breakfast Tea')?.price, 6.2);
  assert.equal(byName.get('Eggs Benedict')?.price, 24.9);
  assert.equal(byName.get('Big Majestic Breakfast')?.price, 27.9);
  assert.equal(byName.get('Fish and Chips')?.price, 26.9);
  assert.equal(byName.get('Chicken Caesar Salad')?.price, 25.9);
  assert.equal(byName.get('Garlic Bread')?.price, 9.9);
  assert.equal(byName.get('Chicken Salad')?.price, 24.9);
  assert.equal(byName.get('Hibiscus Tea')?.price, 6.2);
  assert.equal(byName.get('Greek Salad')?.price, 19.9);
  // Nothing that is not on the published online menu.
  for (const absent of ['Roast Vegetable Salad', 'Salmon Salad', 'Creamy Chicken Pasta',
    'Mushroom Risotto', 'Beef Nachos', 'Vegan Salad Bowl', 'Salmon Bagel',
    'Spicy Tofu Rice Bowl', 'Almond Croissant', 'Gluten-Free Brownie']) {
    assert.ok(!byName.has(absent), `${absent} must not be seeded`);
  }
  const categories = new Set(menu.map((i) => i.category));
  for (const c of ['Tea', 'Coffee', 'Cold Drinks', 'Breakfast', 'Lunch']) {
    assert.ok(categories.has(c), `category ${c} present`);
  }
});

test('Majestic seed: drafted allergen/dietary profiles are sane', () => {
  const menu = seedMajesticMenu();
  const byName = new Map(menu.map((i) => [i.name, i]));
  assert.ok(byName.get('Flat White')?.allergens.includes('dairy'));
  assert.ok(byName.get('Flat White')?.dietary.includes('caffeine'));
  assert.ok(byName.get('Chamomile Tea')?.dietary.includes('vegan'));
  assert.ok(!byName.get('Chamomile Tea')?.dietary.includes('caffeine'));
  assert.ok(byName.get('Sencha Tea')?.dietary.includes('caffeine'));
  assert.ok(byName.get('Fish and Chips')?.allergens.includes('fish'));
  assert.ok(byName.get('Fish and Chips')?.allergens.includes('gluten'));
  assert.ok(byName.get('Calamari')?.allergens.includes('shellfish'));
  assert.ok(byName.get('Avocado on Toast')?.allergens.includes('egg'));
  assert.ok(byName.get('Nachos')?.dietary.includes('spicy'));
  assert.ok(byName.get('Kids Breakfast')?.dietary.includes('kids'));
  // Plain tea nutrition draft is near-zero, not a meal estimate.
  assert.ok((byName.get('Earl Grey Tea')?.nutrition?.kcal ?? 999) <= 20);
  assert.ok((byName.get('Iced Americano')?.nutrition?.kcal ?? 999) <= 20);
});

test('Majestic seed: hidden from Ask Kaio until approved, then answers', () => {
  const menu = seedMajesticMenu();
  const before = askMenu(menu, 'what teas do you have?');
  assert.equal(before.matches.length, 0, 'unapproved items never shown');
  const approved = menu.map((i) => ({ ...i, approved: true }));
  const teas = askMenu(approved, 'what is in the Tea category?');
  assert.ok(teas.matches.length >= 13);
  assert.ok(teas.matches.every((i) => i.category === 'Tea'));
  const flatWhite = askMenu(approved, 'does the Flat White contain dairy?');
  assert.equal(flatWhite.matches[0]?.name, 'Flat White');
  assert.match(flatWhite.answer, /dairy/i);
  const vegan = askMenu(approved, 'vegan options');
  assert.ok(vegan.matches.length > 0);
  assert.ok(vegan.matches.every((i) => i.dietary.includes('vegan')));
});
