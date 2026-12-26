import {
  estimateNutrition,
  inferProfile,
  type Allergen,
  type MenuItem,
} from '../src/lib/menuAssistant';

/**
 * Test-only menu fixture. This is NOT shipped in the app and is not a
 * menu seed offered to users — Menu setup only offers the Majestic menu.
 */

const SEED_UPDATED_AT = '2026-12-26T00:00:00.000Z';

function seedItem(
  id: string,
  name: string,
  description: string,
  ingredients: string[],
  price: number,
  category: string,
  mayContain: Allergen[] = [],
  extras: { removable?: string[]; modifications?: string[] } = {},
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
  const drafted = estimateNutrition(name, description, ingredients, category);
  const estimate = {
    kcal: drafted.kcal, proteinG: drafted.proteinG,
    carbsG: drafted.carbsG, fatG: drafted.fatG,
  };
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
    // Fixture nutrition is pre-approved so nutrition features are visible in tests.
    nutrition: { ...estimate, approved: true },
    removableIngredients: extras.removable ?? [],
    modifications: extras.modifications ?? [],
  };
}

export function testMenuItems(): MenuItem[] {
  return [
    seedItem(
      'test-flat-white', 'Flat White',
      'Double shot espresso with steamed milk.',
      ['espresso coffee', 'milk'], 5.5, 'Coffee', [],
      { modifications: ['swap milk for oat milk', 'swap milk for soy milk', 'make it decaf', 'extra shot'] },
    ),
    seedItem(
      'test-chicken-wrap', 'Chicken Wrap',
      'Grilled chicken, salad and mayo in a flour wrap.',
      ['flour wrap', 'chicken', 'lettuce', 'tomato', 'mayo'],
      14.5, 'Lunch', [],
      { removable: ['mayo', 'tomato', 'lettuce'], modifications: ['swap wrap for a lettuce cup'] },
    ),
    seedItem(
      'test-vegan-salad-bowl', 'Vegan Salad Bowl',
      'Quinoa, chickpeas, avocado and tahini dressing.',
      ['quinoa', 'chickpeas', 'avocado', 'spinach', 'tahini', 'lemon'],
      16, 'Lunch', [],
      { removable: ['tahini', 'avocado'], modifications: ['extra quinoa'] },
    ),
    seedItem(
      'test-gluten-free-brownie', 'Gluten-Free Brownie',
      'Rich chocolate brownie made without wheat flour.',
      ['cocoa', 'butter', 'egg', 'sugar', 'rice flour'],
      6, 'Cabinet', ['peanut', 'tree-nut'],
      { modifications: ['warm it up'] },
    ),
    seedItem(
      'test-eggs-benedict', 'Eggs Benedict',
      'Poached eggs and ham on toast with hollandaise.',
      ['egg', 'ham', 'bread', 'hollandaise'],
      19, 'Breakfast', [],
      { removable: ['ham', 'hollandaise'], modifications: ['swap ham for spinach'] },
    ),
    seedItem(
      'test-berry-smoothie', 'Berry Smoothie',
      'Mixed berries and banana blended with oat milk.',
      ['mixed berries', 'banana', 'oat milk'],
      9, 'Drinks', [],
      { removable: ['banana'], modifications: ['add spinach'] },
    ),
    seedItem(
      'test-kids-pancakes', 'Kids Pancakes',
      'Small pancakes with maple syrup, for children.',
      ['flour', 'egg', 'milk', 'maple syrup'],
      10, 'Kids', ['peanut'],
      { removable: ['maple syrup'] },
    ),
    seedItem(
      'test-salmon-bagel', 'Salmon Bagel',
      'Smoked salmon and cream cheese on a sesame bagel.',
      ['sesame bagel', 'salmon', 'cream cheese', 'capers'],
      17.5, 'Breakfast', [],
      { removable: ['capers', 'cream cheese'] },
    ),
    seedItem(
      'test-spicy-tofu-rice-bowl', 'Spicy Tofu Rice Bowl',
      'Chilli tofu and vegetables on rice.',
      ['tofu', 'rice', 'chilli', 'capsicum', 'sesame'],
      16.5, 'Lunch', [],
      { removable: ['chilli', 'sesame'], modifications: ['make it mild', 'extra tofu'] },
    ),
    seedItem(
      'test-almond-croissant', 'Almond Croissant',
      'Flaky croissant with almond filling.',
      ['croissant', 'almond', 'butter', 'egg'],
      7.5, 'Cabinet', [],
      { modifications: ['warm it up'] },
    ),
  ];
}

