// Best guess at which aisle a brand-new item belongs in. Items you've already
// placed count the most: a new "Alfredo sauce" goes wherever most of your
// other sauces are. Keyword hints fill in when nothing similar exists yet.

import type { Item, Location, Section } from './model.ts';
import { locationId } from './model.ts';
import { words } from './text.ts';

// Hints for the sample market's sections (by section id).
// These reflect your store's layout, e.g. cookies and crackers are in the freezer aisle.
const HINTS: [sectionId: string, pattern: RegExp][] = [
  ['sec-market-freezer', /frozen|ice cream|gelato|mochi|popsicle|waffle|potsticker|dumpling|gyoza|edamame|cookie|cracker|fries|tots|nugget|orange chicken|easy meal/],
  ['sec-market-drink', /coffee|\btea\b|juice|sparkling|seltzer|water|soda|kombucha|wine|beer|shredded|parmesan|mozzarella|brie|feta|goat cheese|gouda|manchego|block cheese/],
  ['sec-market-dairy', /milk|yogurt|butter|\beggs?\b|cream cheese|sour cream|cottage|half and half|creamer|chicken|beef|turkey|pork|bacon|sausage|salmon|fish|ham\b|salami|prosciutto|hummus|tzatziki|\bdip\b|pesto|ravioli|tortellini|tamale|lunch meat|cold cut|sliced cheese|cheese slices|string cheese|cheese stick/],
  ['sec-market-dry', /crushed|diced|tomato paste|canned|pasta|spaghetti|penne|noodle|rice|beans|lentil|quinoa|couscous|farro|orzo|sauce|marinara|\boil\b|vinegar|spice|salt|flour|sugar|baking|broth|stock|canned|peanut butter|almond butter|\bjam\b|jelly|honey|syrup|mustard|ketchup|mayo|dressing|olive|pickle|soup|chickpea|garbanzo|tuna/],
  ['sec-market-snack', /chips|pretzel|popcorn|\bnuts?\b|almond|cashew|peanuts|trail mix|dried|raisin|granola|cereal|oatmeal|\boats\b|\bbars?\b|chocolate|candy|gumm/],
  ['sec-market-bread', /bread|bagel|\bbuns?\b|rolls?\b|tortilla|pita|naan|english muffin|croissant|baguette|sourdough|berr(y|ies)|grape|cherr|melon|cranberr|kiwi|pineapple|plum|peach|nectarine|orange|lemon|lime|card\b|flowers?/],
  ['sec-market-salad', /salad|lettuce|greens|spinach|kale|arugula|slaw|herb|basil|cilantro|parsley|dill|mint|green onion|scallion|broccoli|carrot|celery|bell pepper|jalape|cucumber|mushroom|snap pea|\bpeas\b|green bean|brussels|cauliflower|asparagus|tofu|tempeh|guacamole|cabbage/],
  ['sec-market-veggie', /onion|potato|squash|zucchini|garlic|avocado|tomato|banana|apple|pear|ginger|shallot|\bcorn\b/],
];

export function guessSection(
  name: string,
  storeId: string,
  sections: Section[],
  items: Item[],
  locations: Map<string, Location>,
): string | null {
  const valid = new Set(sections.map((s) => s.id));
  if (valid.size === 0) return null;
  if (valid.size === 1) return sections[0].id;

  const scores = new Map<string, number>();
  const bump = (sectionId: string, by: number) => {
    if (valid.has(sectionId)) scores.set(sectionId, (scores.get(sectionId) ?? 0) + by);
  };

  const newWords = words(name);
  const head = newWords.at(-1);
  for (const item of items) {
    const loc = locations.get(locationId(item.id, storeId));
    if (!loc || loc.guessed) continue;
    const itemWords = words(item.name);
    if (head && itemWords.at(-1) === head) bump(loc.sectionId, 3);
    for (const w of newWords) if (w.length > 2 && itemWords.includes(w)) bump(loc.sectionId, 1);
  }

  const lower = name.toLowerCase();
  const hint = HINTS.find(([, pattern]) => pattern.test(lower));
  if (hint) bump(hint[0], 4);

  let best: string | null = null;
  let bestScore = 0;
  for (const [sectionId, score] of scores) {
    if (score > bestScore) {
      best = sectionId;
      bestScore = score;
    }
  }
  return best;
}
