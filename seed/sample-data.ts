// Sample starting data for a brand-new database (and the in-browser demo).
// Sections are listed in the order you'd walk a typical neighborhood market. Items under `guessed`
// start as aisle guesses until you move or confirm them in the app.
// Replace these stores, aisles, items and meals with your own before your first start, or edit them in the app.

export interface SeedSection {
  key: string;
  name: string;
  items: string[];
  guessed?: string[];
}

export interface SeedStore {
  key: string;
  name: string;
  sections: SeedSection[];
}

export interface SeedEntry {
  item: string;
  qty?: string;
  note?: string;
  /** Buy at a different store than the item's usual one, just this trip. */
  store?: string;
}

export const stores: SeedStore[] = [
  {
    key: 'market',
    name: 'Neighborhood Market',
    sections: [
      {
        key: 'bread',
        name: 'Bread / Cold Fruit Aisle',
        items: [
          'Fresh cranberries', 'Tortillas', 'Corn tortillas', 'Buns', 'Bread rolls', 'Sub rolls',
          'Sourdough loaf', 'Breadsticks', 'Plums', 'Strawberries', 'Blueberries', 'Blackberries',
          'Berries', 'Kiwi', 'Stone fruit', 'Pineapple', 'Oranges', 'Limes', 'Lemons', 'Birthday card',
        ],
      },
      {
        key: 'salad',
        name: 'Salad and Lettuce Fridge',
        items: [
          'Salad kit', 'Miso salad kit', 'Coleslaw', 'Peas', 'Green bell pepper', 'Bell pepper',
          'Spinach', 'Broccoli', 'Green beans', 'Green onions', 'Basil', 'Cilantro', 'Dill', 'Cabbage',
          'Celery', 'Carrots', 'Asparagus', 'Jalapeños', 'Tofu', 'Chimichurri sauce',
        ],
      },
      {
        key: 'snack',
        name: 'Snack, Dried Fruit, and Cereal',
        items: [
          'Cheerios', 'Granola', 'Cinnamon toast cereal', 'Cereal', 'Pretzels', 'Popcorn',
          'Freeze-dried strawberries',
        ],
      },
      {
        key: 'veggie',
        name: 'Veggie and Fruit Section',
        items: ['Yellow onion', 'Apples', 'Bananas'],
        guessed: ['Sweet potatoes', 'Winter squash', 'Zucchini', 'Yellow squash', 'Garlic', 'Avocados'],
      },
      {
        key: 'dairy',
        name: 'Dairy / Lunch Meat / Sliced Cheese',
        items: [
          'Ravioli', 'Tortellini', 'Tamales', 'Refrigerated soup', 'Sour cream',
          'Organic chicken thighs', 'Chicken', 'Ground turkey', 'Ground beef', 'Impossible meat',
          'Soy chorizo', 'Lunch meat', 'Cheddar slices', 'Sliced cheese', 'Cracker cut cheese',
          'Cheese sticks', 'Butter', 'Eggs', 'Yogurt cups', 'Coconut yogurt', 'Squishers', 'Milk',
          'Chocolate milk', 'Creamer',
        ],
      },
      {
        key: 'freezer',
        name: 'Freezer / Treat Aisle',
        items: [
          'Easy meal', 'Ice cream', 'Cookies', 'Crackers', 'Ritz crackers', 'Rice crackers', 'PB&J',
          'Mac and cheese', 'Frozen meatballs', 'Meatless meatballs', 'Waffles', 'Fish sticks',
          'Frozen shrimp', 'Frozen ahi tuna',
        ],
      },
      {
        key: 'dry',
        name: 'Dry Goods Aisle',
        items: [
          'Pasta', 'Noodles', 'Orzo', 'Farro', 'Jasmine rice', 'Black beans', 'Garbanzo beans',
          'Pasta sauce', 'Marinara', 'Tomato sauce', 'Peanut sauce', 'Soup', 'Coconut milk',
          'Pumpkin puree', 'Sliced black olives', 'Italian dressing', 'Mustard', 'Sriracha', 'Ponzu',
          'Honey',
        ],
      },
      {
        key: 'drink',
        name: 'Drink and Specialty Cheese Aisles',
        items: [
          'Coffee', 'Bubbles', 'Granola bars', 'Shredded Mexican cheese', 'Shredded Monterey Jack',
          'Cheddar cheese', 'Mozzarella',
        ],
      },
    ],
  },
  {
    key: 'superstore',
    name: 'Superstore',
    sections: [{ key: 'all', name: 'Superstore', items: ['Sloppy joe sauce', 'Ice cream cones', 'Cough drops'] }],
  },
  {
    key: 'coop',
    name: 'Food Co-op',
    sections: [{ key: 'all', name: 'Food Co-op', items: ['Purple cabbage'] }],
  },
];

/** The starting list for this week. */
export const thisWeek: { meals: string[]; entries: SeedEntry[] } = {
  meals: [
    'Peanut satay',
    'Tamales and sour cream with salad',
    'Easy meal and salad',
    'Ravioli and peas',
    'Quesadillas and black beans with chicken',
    'Sloppy joes and coleslaw',
  ],
  entries: [
    { item: 'Fresh cranberries' }, { item: 'Tortillas' }, { item: 'Buns' }, { item: 'Plums' },
    { item: 'Strawberries' }, { item: 'Blueberries' }, { item: 'Blackberries' },
    { item: 'Salad kit', qty: '2', note: 'easy meal, tamales' }, { item: 'Coleslaw' },
    { item: 'Peas', note: 'or frozen peas' }, { item: 'Green bell pepper', qty: '2' },
    { item: 'Spinach' }, { item: 'Broccoli' }, { item: 'Green beans' },
    { item: 'Cheerios' }, { item: 'Granola' }, { item: 'Cinnamon toast cereal' }, { item: 'Pretzels' },
    { item: 'Freeze-dried strawberries' },
    { item: 'Yellow onion' }, { item: 'Apples' }, { item: 'Bananas' },
    { item: 'Ravioli', note: 'or tortellini' }, { item: 'Tamales' }, { item: 'Sour cream' },
    { item: 'Organic chicken thighs', note: 'boneless skinless' }, { item: 'Ground turkey' },
    { item: 'Impossible meat' }, { item: 'Cheddar slices' }, { item: 'Cracker cut cheese' },
    { item: 'Yogurt cups' }, { item: 'Milk', qty: '2' }, { item: 'Chocolate milk' }, { item: 'Creamer' },
    { item: 'Easy meal' }, { item: 'Ice cream' }, { item: 'Cookies' }, { item: 'Crackers' },
    { item: 'Noodles' }, { item: 'Peanut sauce' }, { item: 'Pasta sauce', note: 'for tortellini' },
    { item: 'Black beans', qty: '2' },
    { item: 'Coffee' }, { item: 'Shredded Mexican cheese' },
    { item: 'Sloppy joe sauce' }, { item: 'Ice cream cones' }, { item: 'Bubbles', store: 'superstore' },
  ],
};

/** Meal library, with how often each meal has been planned before. */
export const meals: [name: string, timesPlanned: number][] = [
  ['Easy meal and salad', 10],
  ['Burgers and corn', 4],
  ['Tuna ceviche and black beans', 4],
  ['Peanut satay', 3],
  ['Pasta primavera', 3],
  ['Enchilada pie and veggie', 3],
  ['Chili with salad and breadsticks', 3],
  ['Cornbread crust pizza and salad', 3],
  ['Pita pockets', 3],
  ['Soup and grilled cheese', 2],
  ['Meatball subs and salad', 2],
  ['Spinach spaghetti and salad', 2],
  ['Salmon burgers and corn', 2],
  ['Chili crisp garbanzo', 2],
  ['Coconut rice', 2],
  ['Sloppy joes and coleslaw', 2],
  ['Bean and cheese burritos with salad', 2],
  ['BLT and salad', 2],
  ['Soup and salad', 2],
  ['Tamales and sour cream with salad', 1],
  ['Ravioli and peas', 1],
  ['Quesadillas and black beans with chicken', 1],
  ['Tortellini and peas', 1],
  ['Spanakopita and salad', 1],
  ['Bean and rice soup and bread', 1],
  ['Sheet pan feta and farro', 1],
  ['Pita, rice, and garbanzo bowls', 1],
  ['Summer salad and bread', 1],
  ['Burgers and fries', 1],
  ['Tomato, farro, mixed greens, and garbanzo with bread', 1],
  ['Tomato sesame salad and potstickers', 1],
  ['Spicy shrimp pasta with broccoli', 1],
  ['Pizza and veggie or salad', 1],
  ['Salmon curry', 1],
  ['Burrito bowls', 1],
  ['Stuffed gnocchi and salad', 1],
  ['Dumplings and fried rice', 1],
  ['One pan dumplings', 1],
  ['Shrimp tacos and black beans', 1],
  ['Quiche and salad', 1],
  ['Salmon and couscous with broccoli alfredo', 1],
  ['Caramelized zucchini pasta', 1],
  ['Eggs in purgatory and bread', 1],
  ['Chicken chorizo tacos', 1],
  ['Baked sweet potatoes and salad kit', 1],
  ['Cheesy baked orzo', 1],
  ['Squash and farro', 1],
  ['Tuna melts and coleslaw', 1],
  ['Pumpkin curry chickpea rice bowl', 1],
  ['Chimichurri shrimp and rice', 1],
];

/**
 * Ingredients for meals. Only catalog items are used, so every one has a known
 * aisle. Snacks and staples aren't tied to any meal. Meals with nothing clearly
 * theirs in the catalog (dumplings, potstickers, pita pockets...) are left
 * empty to fill in later in the app.
 */
export const mealIngredients: Record<string, string[]> = {
  // This week's meals.
  'Peanut satay': ['Peanut sauce', 'Noodles'],
  'Tamales and sour cream with salad': ['Tamales', 'Sour cream', 'Salad kit'],
  'Easy meal and salad': ['Easy meal', 'Salad kit'],
  'Ravioli and peas': ['Ravioli', 'Peas', 'Pasta sauce'],
  'Quesadillas and black beans with chicken': ['Tortillas', 'Organic chicken thighs', 'Shredded Mexican cheese', 'Black beans', 'Sour cream'],
  'Sloppy joes and coleslaw': ['Buns', 'Ground turkey', 'Impossible meat', 'Sloppy joe sauce', 'Coleslaw'],

  // Past meals.
  'Burgers and corn': ['Buns', 'Ground beef', 'Cheddar slices'],
  'Burgers and fries': ['Buns', 'Ground beef', 'Cheddar slices'],
  'Tuna ceviche and black beans': ['Frozen ahi tuna', 'Limes', 'Cilantro', 'Jalapeños', 'Avocados', 'Black beans'],
  'Pasta primavera': ['Pasta', 'Broccoli', 'Zucchini', 'Breadsticks'],
  'Enchilada pie and veggie': ['Corn tortillas', 'Shredded Mexican cheese', 'Black beans', 'Sliced black olives'],
  'Chili with salad and breadsticks': ['Breadsticks', 'Salad kit'],
  'Cornbread crust pizza and salad': ['Mozzarella', 'Marinara', 'Salad kit'],
  'Soup and grilled cheese': ['Soup', 'Sourdough loaf', 'Cheddar slices', 'Butter'],
  'Meatball subs and salad': ['Sub rolls', 'Frozen meatballs', 'Meatless meatballs', 'Marinara', 'Sliced cheese', 'Salad kit'],
  'Spinach spaghetti and salad': ['Pasta', 'Spinach', 'Pasta sauce', 'Salad kit'],
  'Salmon burgers and corn': ['Buns'],
  'Chili crisp garbanzo': ['Garbanzo beans', 'Jasmine rice'],
  'Coconut rice': ['Coconut milk', 'Jasmine rice'],
  'Bean and cheese burritos with salad': ['Tortillas', 'Black beans', 'Shredded Mexican cheese', 'Sour cream', 'Salad kit'],
  'BLT and salad': ['Sourdough loaf', 'Salad kit'],
  'Soup and salad': ['Soup', 'Salad kit'],
  'Tortellini and peas': ['Tortellini', 'Peas', 'Pasta sauce'],
  'Spanakopita and salad': ['Salad kit'],
  'Pita, rice, and garbanzo bowls': ['Jasmine rice', 'Garbanzo beans'],
  'Tomato, farro, mixed greens, and garbanzo with bread': ['Farro', 'Garbanzo beans', 'Spinach', 'Italian dressing', 'Sourdough loaf'],
  'Sheet pan feta and farro': ['Farro'],
  'Squash and farro': ['Winter squash', 'Farro'],
  'Pizza and veggie or salad': ['Salad kit'],
  'Salmon curry': ['Coconut milk', 'Jasmine rice'],
  'Burrito bowls': ['Jasmine rice', 'Black beans', 'Shredded Mexican cheese', 'Sour cream'],
  'Stuffed gnocchi and salad': ['Salad kit'],
  'Shrimp tacos and black beans': ['Frozen shrimp', 'Corn tortillas', 'Cabbage', 'Limes', 'Cilantro', 'Black beans'],
  'Spicy shrimp pasta with broccoli': ['Frozen shrimp', 'Pasta', 'Broccoli'],
  'Quiche and salad': ['Eggs', 'Salad kit'],
  'Salmon and couscous with broccoli alfredo': ['Broccoli'],
  'Caramelized zucchini pasta': ['Zucchini', 'Pasta'],
  'Eggs in purgatory and bread': ['Eggs', 'Marinara', 'Sourdough loaf'],
  'Chicken chorizo tacos': ['Chicken', 'Soy chorizo', 'Corn tortillas', 'Cilantro'],
  'Baked sweet potatoes and salad kit': ['Sweet potatoes', 'Salad kit'],
  'Cheesy baked orzo': ['Orzo', 'Mozzarella'],
  'Tuna melts and coleslaw': ['Sliced cheese', 'Sourdough loaf', 'Coleslaw'],
  'Pumpkin curry chickpea rice bowl': ['Pumpkin puree', 'Coconut milk', 'Garbanzo beans', 'Jasmine rice'],
  'Chimichurri shrimp and rice': ['Chimichurri sauce', 'Frozen shrimp', 'Jasmine rice'],
};
