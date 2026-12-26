import {
  estimateNutrition,
  inferProfile,
  type MenuItem,
} from './menuAssistant';

/**
 * Majestic Tea Bar, Whangaparaoa — built-in menu seed for Ask Kaio.
 *
 * Names and prices (NZD) are from the cafe's published menu. Ingredients
 * are inferred from the item names/descriptions, and the allergen/dietary
 * profile and nutrition are machine-drafted (inferProfile /
 * estimateNutrition) — so every item starts UNAPPROVED and hidden from
 * staff and customers until the owner checks it in Menu setup and
 * approves it (one item at a time, or "Approve all" after review).
 * Nutrition likewise stays unapproved until the owner approves values.
 */

const SEED_UPDATED_AT = '2026-12-26T00:00:00.000Z';

type SeedRow = [
  name: string,
  description: string,
  ingredients: string[],
  price: number,
  category: string,
  extras?: { removable?: string[]; modifications?: string[] },
];

const MILK_SWAPS = {
  modifications: [
    'swap milk for oat milk',
    'swap milk for soy milk',
    'swap milk for almond milk',
    'make it decaf',
    'extra shot',
  ],
};

const TEA_POT = 'Served as a pot.';
const TEA_MODS = { modifications: ['add milk', 'add honey', 'add lemon'] };

const ROWS: SeedRow[] = [
  /* ---------------- Teas — $6.20 a pot ---------------- */
  ['Majestic Breakfast Tea', `House black tea blend. ${TEA_POT}`, ['black tea leaves', 'caffeine'], 6.2, 'Tea', TEA_MODS],
  ['Earl Grey Tea', `Black tea with bergamot. ${TEA_POT}`, ['black tea leaves', 'bergamot', 'caffeine'], 6.2, 'Tea', TEA_MODS],
  ['Lady Blue Tea', `Fragrant black tea blend. ${TEA_POT}`, ['black tea leaves', 'caffeine'], 6.2, 'Tea', TEA_MODS],
  ['Darjeeling Tea', `Light, floral black tea. ${TEA_POT}`, ['black tea leaves', 'caffeine'], 6.2, 'Tea', TEA_MODS],
  ['Assam Tea', `Strong, malty black tea. ${TEA_POT}`, ['black tea leaves', 'caffeine'], 6.2, 'Tea', TEA_MODS],
  ['Green Jasmine Tea', `Green tea scented with jasmine. ${TEA_POT}`, ['green tea leaves', 'jasmine', 'caffeine'], 6.2, 'Tea', TEA_MODS],
  ['Moroccan Mint Tea', `Green tea with mint. ${TEA_POT}`, ['green tea leaves', 'mint', 'caffeine'], 6.2, 'Tea', TEA_MODS],
  ['Sencha Tea', `Japanese green tea. ${TEA_POT}`, ['green tea leaves', 'caffeine'], 6.2, 'Tea', TEA_MODS],
  ['Chamomile Tea', `Herbal tea. ${TEA_POT}`, ['chamomile flowers'], 6.2, 'Tea', TEA_MODS],
  ['Peppermint Tea', `Herbal tea. ${TEA_POT}`, ['peppermint leaves'], 6.2, 'Tea', TEA_MODS],
  ['Rooibos Tea', `South African red tea. ${TEA_POT}`, ['rooibos'], 6.2, 'Tea', TEA_MODS],
  ['Lemon and Ginger Tea', `Warming herbal tea. ${TEA_POT}`, ['lemon', 'ginger'], 6.2, 'Tea', TEA_MODS],
  ['Hibiscus Tea', `Fruit herbal tea. ${TEA_POT}`, ['hibiscus flowers'], 6.2, 'Tea', TEA_MODS],

  /* ---------------- Coffee & hot drinks ---------------- */
  ['Espresso', 'Short black coffee.', ['espresso coffee'], 4.5, 'Coffee', { modifications: ['make it decaf', 'extra shot'] }],
  ['Long Black', 'Espresso over hot water.', ['espresso coffee', 'water'], 4.9, 'Coffee', { modifications: ['make it decaf', 'extra shot', 'add milk on the side'] }],
  ['Flat White', 'Espresso with steamed milk.', ['espresso coffee', 'milk'], 5.5, 'Coffee', MILK_SWAPS],
  ['Cappuccino', 'Espresso, steamed milk and foam, dusted with cocoa.', ['espresso coffee', 'milk', 'cocoa'], 5.5, 'Coffee', MILK_SWAPS],
  ['Latte', 'Espresso with steamed milk.', ['espresso coffee', 'milk'], 5.5, 'Coffee', MILK_SWAPS],
  ['Mochaccino', 'Espresso, chocolate and steamed milk.', ['espresso coffee', 'milk', 'chocolate'], 6.0, 'Coffee', MILK_SWAPS],
  ['Hot Chocolate', 'Chocolate with steamed milk.', ['chocolate', 'milk'], 6.0, 'Coffee', { modifications: ['swap milk for oat milk', 'swap milk for soy milk', 'swap milk for almond milk'] }],
  ['Chai Latte', 'Spiced chai with steamed milk.', ['chai tea', 'milk', 'sugar', 'caffeine'], 6.0, 'Coffee', { modifications: ['swap milk for oat milk', 'swap milk for soy milk', 'swap milk for almond milk'] }],
  ['Matcha Latte', 'Matcha green tea with steamed milk.', ['matcha', 'milk', 'sugar'], 6.5, 'Coffee', { modifications: ['swap milk for oat milk', 'swap milk for soy milk', 'swap milk for almond milk'] }],
  ['Turmeric Latte', 'Golden turmeric blend with steamed milk.', ['turmeric', 'milk', 'sugar', 'cinnamon'], 6.5, 'Coffee', { modifications: ['swap milk for oat milk', 'swap milk for soy milk', 'swap milk for almond milk'] }],
  ['Vienna Coffee', 'Espresso topped with whipped cream.', ['espresso coffee', 'cream'], 6.5, 'Coffee', { removable: ['cream'], modifications: ['make it decaf', 'extra shot'] }],
  ['Affogato', 'Espresso poured over vanilla ice cream.', ['espresso coffee', 'vanilla ice cream', 'milk', 'egg'], 7.5, 'Coffee', { modifications: ['make it decaf', 'extra shot'] }],

  /* ---------------- Cold drinks ---------------- */
  ['Iced Latte', 'Espresso and cold milk over ice.', ['espresso coffee', 'milk', 'ice'], 7.5, 'Cold Drinks', MILK_SWAPS],
  ['Iced Americano', 'Espresso and cold water over ice.', ['espresso coffee', 'water', 'ice'], 6.5, 'Cold Drinks', { modifications: ['make it decaf', 'extra shot', 'add milk'] }],
  ['Smoothie', 'Blended fruit smoothie — ask staff for today\u2019s flavours.', ['fruit', 'yoghurt', 'milk', 'honey'], 9.9, 'Cold Drinks', { removable: ['honey', 'yoghurt'], modifications: ['swap milk for oat milk', 'swap milk for soy milk'] }],
  ['Fresh Juice', 'Freshly squeezed juice — ask staff for today\u2019s options.', ['orange', 'apple'], 8.5, 'Cold Drinks', { modifications: ['no ice'] }],

  /* ---------------- Breakfast ---------------- */
  ['Eggs on Toast', 'Eggs cooked your way on toasted bread.', ['egg', 'bread', 'butter'], 14.9, 'Breakfast', { removable: ['butter'], modifications: ['poached eggs', 'scrambled eggs', 'fried eggs', 'swap toast for gluten-free toast'] }],
  ['Eggs Benedict', 'Poached eggs and ham on toast with hollandaise.', ['egg', 'ham', 'bread', 'hollandaise', 'butter'], 24.9, 'Breakfast', { removable: ['ham', 'hollandaise'], modifications: ['swap ham for spinach', 'swap ham for salmon', 'swap toast for gluten-free toast'] }],
  ['Big Majestic Breakfast', 'The full works — eggs, bacon, sausages, mushrooms, tomato, hash browns and toast.', ['egg', 'bacon', 'sausage', 'mushroom', 'tomato', 'potato', 'bread', 'butter'], 27.9, 'Breakfast', { removable: ['bacon', 'sausage', 'mushroom', 'tomato'], modifications: ['poached eggs', 'scrambled eggs', 'fried eggs', 'swap toast for gluten-free toast'] }],
  ['Vegetarian Breakfast', 'Eggs, mushrooms, tomato, spinach, avocado, hash browns and toast.', ['egg', 'mushroom', 'tomato', 'spinach', 'avocado', 'potato', 'bread', 'butter'], 25.9, 'Breakfast', { removable: ['avocado', 'mushroom', 'tomato', 'spinach'], modifications: ['poached eggs', 'scrambled eggs', 'fried eggs', 'swap toast for gluten-free toast'] }],
  ['Omelette', 'Three-egg omelette with your choice of fillings, served with toast.', ['egg', 'cheese', 'bread', 'butter'], 22.9, 'Breakfast', { removable: ['cheese'], modifications: ['add ham', 'add mushroom', 'add spinach', 'add tomato', 'swap toast for gluten-free toast'] }],
  ['Pancakes', 'Fluffy pancakes with maple syrup and cream.', ['flour', 'egg', 'milk', 'butter', 'maple syrup', 'cream'], 22.9, 'Breakfast', { removable: ['maple syrup', 'cream'] }],
  ['French Toast', 'Brioche French toast with maple syrup and cream.', ['bread', 'egg', 'milk', 'butter', 'maple syrup', 'cream', 'cinnamon'], 22.9, 'Breakfast', { removable: ['maple syrup', 'cream'] }],
  ['Granola / Muesli Bowl', 'Granola with yoghurt, fruit and honey.', ['oats', 'almond', 'honey', 'yoghurt', 'fruit', 'milk'], 18.9, 'Breakfast', { removable: ['honey', 'yoghurt'] }],
  ['Avocado on Toast', 'Smashed avocado and poached egg on toasted bread.', ['avocado', 'egg', 'seeds', 'bread', 'lemon'], 19.9, 'Breakfast', { modifications: ['add poached egg', 'swap toast for gluten-free toast'] }],
  ['Mushrooms on Toast', 'Garlic mushrooms on toasted bread.', ['mushroom', 'bread', 'butter', 'garlic', 'cream'], 19.9, 'Breakfast', { removable: ['cream'], modifications: ['add poached egg', 'swap toast for gluten-free toast'] }],
  ['Bacon and Egg Buttie', 'Bacon and egg in a toasted bun.', ['bacon', 'egg', 'bun', 'butter'], 16.9, 'Breakfast', { removable: ['bacon', 'butter'] }],
  ['Kids Breakfast', 'Smaller breakfast for children — egg, bacon and toast.', ['egg', 'bacon', 'bread', 'butter'], 12.9, 'Breakfast', { removable: ['bacon', 'butter'] }],

  /* ---------------- Lunch ---------------- */
  ['Soup of the Day', 'Ask staff for today\u2019s soup, served with bread.', ['vegetable', 'bread', 'butter'], 16.9, 'Lunch', { removable: ['bread', 'butter'], modifications: ['swap bread for gluten-free toast'] }],
  ['Seafood Chowder', 'Creamy seafood chowder served with bread.', ['fish', 'prawn', 'mussel', 'cream', 'milk', 'potato', 'bread', 'butter'], 22.9, 'Lunch', { removable: ['bread'] }],
  ['Fish and Chips', 'Battered fish with fries, salad and tartare sauce.', ['fish', 'batter', 'flour', 'potato', 'lettuce', 'mayonnaise', 'egg'], 26.9, 'Lunch', { removable: ['tartare sauce', 'salad'] }],
  ['Calamari', 'Crumbed calamari with salad and aioli.', ['calamari', 'breadcrumb', 'flour', 'egg', 'lettuce', 'aioli'], 24.9, 'Lunch', { removable: ['aioli', 'salad'] }],
  ['Chicken Burger', 'Grilled chicken burger with salad and mayo, served with fries.', ['chicken', 'bun', 'lettuce', 'tomato', 'mayonnaise', 'egg', 'potato'], 24.9, 'Lunch', { removable: ['mayonnaise', 'tomato', 'lettuce'], modifications: ['add cheese', 'add bacon'] }],
  ['Beef Burger', 'Beef patty burger with cheese, salad and sauce, served with fries.', ['beef', 'bun', 'cheese', 'lettuce', 'tomato', 'mayonnaise', 'egg', 'potato'], 25.9, 'Lunch', { removable: ['cheese', 'mayonnaise', 'tomato', 'lettuce'], modifications: ['add bacon', 'add egg'] }],
  ['Steak Sandwich', 'Steak sandwich with salad and sauce, served with fries.', ['steak', 'beef', 'bread', 'lettuce', 'tomato', 'mayonnaise', 'egg', 'potato'], 26.9, 'Lunch', { removable: ['mayonnaise', 'tomato', 'lettuce'], modifications: ['add cheese'] }],
  ['BLT', 'Bacon, lettuce and tomato sandwich with mayo.', ['bacon', 'lettuce', 'tomato', 'bread', 'mayonnaise', 'egg'], 21.9, 'Lunch', { removable: ['mayonnaise', 'tomato', 'lettuce'], modifications: ['swap bread for gluten-free toast'] }],
  ['Club Sandwich', 'Triple-decker club sandwich with chicken, bacon, egg, lettuce and tomato.', ['chicken', 'bacon', 'egg', 'lettuce', 'tomato', 'bread', 'mayonnaise'], 23.9, 'Lunch', { removable: ['bacon', 'mayonnaise', 'tomato'], modifications: ['swap bread for gluten-free toast'] }],
  ['Chicken Wrap', 'Chicken, salad and mayo in a flour wrap.', ['chicken', 'wrap', 'lettuce', 'tomato', 'mayonnaise', 'egg'], 21.9, 'Lunch', { removable: ['mayonnaise', 'tomato', 'lettuce'] }],
  ['Caesar Salad', 'Cos lettuce, parmesan, croutons, egg and Caesar dressing.', ['lettuce', 'parmesan', 'cheese', 'croutons', 'bread', 'egg', 'anchovy', 'fish'], 21.9, 'Lunch', { removable: ['egg', 'parmesan', 'croutons'], modifications: ['add chicken'] }],
  ['Chicken Caesar Salad', 'Caesar salad topped with grilled chicken.', ['chicken', 'lettuce', 'parmesan', 'cheese', 'croutons', 'bread', 'egg', 'anchovy', 'fish'], 25.9, 'Lunch', { removable: ['egg', 'parmesan', 'croutons'] }],
  ['Garden Salad', 'Fresh garden salad with house dressing.', ['lettuce', 'tomato', 'cucumber', 'capsicum', 'carrot'], 19.9, 'Lunch', { removable: ['tomato', 'cucumber'], modifications: ['add chicken', 'add avocado'] }],
  ['Greek Salad', 'Tomato, cucumber, olives and feta.', ['tomato', 'cucumber', 'olives', 'feta', 'cheese', 'lettuce'], 19.9, 'Lunch', { removable: ['feta', 'olives'] }],
  ['Chicken Salad', 'Grilled chicken over fresh salad greens with house dressing.', ['chicken', 'lettuce', 'tomato', 'cucumber', 'capsicum', 'carrot'], 24.9, 'Lunch', { removable: ['tomato', 'cucumber'], modifications: ['add avocado'] }],
  ['Pasta of the Day', 'Ask staff for today\u2019s pasta.', ['pasta', 'cream', 'cheese', 'garlic'], 24.9, 'Lunch', { removable: ['cheese'], modifications: ['add chicken', 'add mushroom', 'add spinach'] }],
  ['Risotto', 'Ask staff for today\u2019s risotto — mushroom or chicken options.', ['rice', 'mushroom', 'parmesan', 'cheese', 'cream', 'butter'], 24.9, 'Lunch', { removable: ['parmesan'], modifications: ['add chicken'] }],
  ['Nachos', 'Corn chips with beef or bean, cheese, salsa, sour cream, guacamole and jalapeno.', ['corn chips', 'beef', 'cheese', 'tomato', 'sour cream', 'cream', 'jalapeno'], 22.9, 'Lunch', { removable: ['jalapeno', 'sour cream', 'cheese'], modifications: ['make it mild'] }],
  ['Wedges', 'Potato wedges with sour cream and sweet chilli sauce.', ['potato', 'sour cream', 'cream', 'chilli'], 14.9, 'Lunch', { removable: ['sour cream', 'sweet chilli sauce'] }],
  ['Fries', 'Golden fries with tomato sauce.', ['potato', 'tomato sauce'], 9.9, 'Lunch', { removable: ['tomato sauce'], modifications: ['add aioli'] }],
  ['Garlic Bread', 'Toasted garlic bread.', ['bread', 'butter', 'garlic'], 9.9, 'Lunch', { modifications: ['add cheese'] }],
];

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** The Majestic menu, all items unapproved for owner review. */
export function seedMajesticMenu(): MenuItem[] {
  return ROWS.map(([name, description, ingredients, price, category, extras]) => {
    const profile = inferProfile(name, description, ingredients);
    const drafted = estimateNutrition(name, description, ingredients, category);
    return {
      id: `majestic-${slug(name)}`,
      name,
      description,
      ingredients,
      price,
      category,
      allergens: profile.allergens,
      mayContain: [],
      dietary: profile.dietary,
      // Safety: inferred ingredients/allergens must be owner-checked
      // before staff or customers can see these items.
      approved: false,
      updatedAt: SEED_UPDATED_AT,
      nutrition: {
        kcal: drafted.kcal,
        proteinG: drafted.proteinG,
        carbsG: drafted.carbsG,
        fatG: drafted.fatG,
        approved: false,
      },
      removableIngredients: extras?.removable ?? [],
      modifications: extras?.modifications ?? [],
    };
  });
}
