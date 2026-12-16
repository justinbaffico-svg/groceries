// One-time data updates for databases created before a feature existed.
// Each runs once (tracked in the meta table) and goes through the normal
// change path, so the phones pick it up on their next sync.

import { randomBytes } from 'node:crypto';
import type { DocStore } from './store.ts';
import * as A from '../shared/actions.ts';
import { buildData, rowsFromDocs } from '../shared/view.ts';
import type { Change } from '../shared/sync.ts';
import { mealIngredients } from '../seed/sample-data.ts';

const STAPLES = ['Milk', 'Chocolate milk', 'Bananas', 'Apples', 'Yogurt cups', 'Coffee', 'Creamer', 'Cheerios'];

const ctx = (): A.Ctx => ({ now: Date.now, newId: () => randomBytes(12).toString('hex'), me: null });

export function migrate(store: DocStore, log: (msg: string) => void) {
  // Ingredients from the sample data, for meals that don't have any
  // yet, and this week's items tagged with the planned meals they're for.
  if (!store.getMeta('migration:keep-ingredients')) {
    let data = buildData(rowsFromDocs(store.allDocs()));
    const changes: Change[] = [];
    let count = 0;
    for (const [name, itemNames] of Object.entries(mealIngredients)) {
      const meal = A.findMeal(data, name);
      if (!meal || meal.ingredients?.length) continue;
      const ingredients = itemNames
        .map((n) => A.matchItem(data, n))
        .filter((item) => !!item)
        .map((item) => ({ itemId: item.id }));
      changes.push(...A.saveMeal(data, ctx(), { id: meal.id, name: meal.name, ingredients, kind: meal.kind ?? 'meal' }).changes);
      count += 1;
    }
    store.applyChanges(changes, 'migration');

    data = buildData(rowsFromDocs(store.allDocs()));
    const tags: Change[] = [];
    for (const entry of data.entries) {
      if (entry.mealIds?.length) continue;
      const mealIds = data.plannedMeals
        .map((pm) => (pm.mealId ? data.mealById.get(pm.mealId) : undefined))
        .filter((meal) => meal?.ingredients?.some((i) => i.itemId === entry.itemId))
        .map((meal) => meal!.id);
      if (mealIds.length) tags.push(['entries', entry.id, { mealIds: [...new Set(mealIds)] }]);
    }
    store.applyChanges(tags, 'migration');
    store.setMeta('migration:keep-ingredients', String(Date.now()));
    log(`Added ingredients to ${count} meals and tagged ${tags.length} list items with their meals`);
  }

  if (!store.getMeta('migration:staples')) {
    const data = buildData(rowsFromDocs(store.allDocs()));
    if (!data.meals.some((m) => m.kind === 'staples')) {
      const ingredients = STAPLES.map((name) => A.matchItem(data, name))
        .filter((item) => !!item)
        .map((item) => ({ itemId: item.id }));
      store.applyChanges(A.saveMeal(data, ctx(), { name: 'Weekly staples', kind: 'staples', ingredients }).changes, 'migration');
      log('Added the Weekly staples meal');
    }
    store.setMeta('migration:staples', String(Date.now()));
  }
}
