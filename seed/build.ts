// Turns the curated seed data into documents for a brand-new database.

import { SEED_TS, type Collection, type DocRecord, type Fields } from '../shared/sync.ts';
import { locationId } from '../shared/model.ts';
import { mealIngredients, meals, stores, thisWeek } from './sample-data.ts';

export function slug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function buildSeedDocs(now = Date.now()): DocRecord[] {
  const docs: DocRecord[] = [];
  const add = (c: Collection, id: string, data: Fields) => {
    const ts: Record<string, string> = {};
    for (const key of Object.keys(data)) ts[key] = SEED_TS;
    docs.push({ c, id, data: { id, ...data }, ts: { id: SEED_TS, ...ts } });
  };

  const itemIds = new Map<string, string>();

  stores.forEach((store, storeIndex) => {
    const storeId = `store-${store.key}`;
    add('stores', storeId, { name: store.name, sort: storeIndex });
    store.sections.forEach((section, sectionIndex) => {
      const sectionId = `sec-${store.key}-${section.key}`;
      add('sections', sectionId, { storeId, name: section.name, sort: sectionIndex });
      const place = (name: string, guessed: boolean) => {
        const itemId = `item-${slug(name)}`;
        if (itemIds.has(name)) throw new Error(`Duplicate seed item: ${name}`);
        itemIds.set(name, itemId);
        add('items', itemId, { name, storeId });
        add('locations', locationId(itemId, storeId), { itemId, storeId, sectionId, guessed });
      };
      section.items.forEach((name) => place(name, false));
      section.guessed?.forEach((name) => place(name, true));
    });
  });

  const tripId = 'trip-initial';
  add('trips', tripId, { startedAt: now, finishedAt: null });

  const mealIds = new Map<string, string>();
  for (const [name, timesPlanned] of meals) {
    const id = `meal-${slug(name)}`;
    mealIds.set(name, id);
    const ingredients = (mealIngredients[name] ?? []).map((item) => {
      const itemId = itemIds.get(item);
      if (!itemId) throw new Error(`Ingredient for ${name} is not a seed item: ${item}`);
      return { itemId };
    });
    add('meals', id, { name, timesPlanned, ingredients, kind: 'meal' });
  }

  // This week's items, tagged with the planned meals they're for.
  const forMeals = (item: string) =>
    thisWeek.meals.filter((meal) => (mealIngredients[meal] ?? []).includes(item)).map((meal) => mealIds.get(meal)!);

  thisWeek.entries.forEach((entry, index) => {
    const itemId = itemIds.get(entry.item);
    if (!itemId) throw new Error(`Seed entry for unknown item: ${entry.item}`);
    const homeStore = docs.find((d) => d.c === 'items' && d.id === itemId)!.data.storeId as string;
    add('entries', `entry-${slug(entry.item)}`, {
      tripId,
      itemId,
      storeId: entry.store ? `store-${entry.store}` : homeStore,
      qty: entry.qty ?? '',
      note: entry.note ?? '',
      mealIds: forMeals(entry.item),
      addedAt: now + index,
      checkedAt: null,
    });
  });

  thisWeek.meals.forEach((name, index) => {
    add('plannedMeals', `pm-${slug(name)}`, {
      name,
      mealId: mealIds.get(name) ?? null,
      addedAt: now + index,
      doneAt: null,
    });
  });

  return docs;
}
