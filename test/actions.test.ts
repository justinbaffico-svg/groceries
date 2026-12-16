import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, type DocStore } from '../server/store.ts';
import { migrate } from '../server/migrate.ts';
import { buildSeedDocs } from '../seed/build.ts';
import * as A from '../shared/actions.ts';
import { rotation, usualsDue } from '../shared/insights.ts';
import { buildData, isGuessed, rowsFromDocs, sectionFor, storeList, type RowsFn } from '../shared/view.ts';
import { parseInput } from '../shared/text.ts';

const ctx: A.Ctx = { now: Date.now, newId: randomUUID, me: 'Shopper' };
const dataFor = (store: DocStore) => buildData(rowsFromDocs(store.allDocs()));
const apply = (store: DocStore, result: { changes: Parameters<DocStore['applyChanges']>[0] }) => store.applyChanges(result.changes, 'shopper');

function withStore(fn: (store: DocStore) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'grocery-actions-'));
  const store = openStore(join(dir, 'g.db'));
  try {
    store.seedIfEmpty(() => buildSeedDocs(Date.now() - 1000));
    migrate(store, () => {});
    fn(store);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('typed items reuse the catalog, preserve quantity and note, and guess new aisles', () => {
  withStore((store) => {
    const eggs = A.addByName(dataFor(store), ctx, { name: 'eggs' });
    assert.equal(eggs.created, false);
    apply(store, eggs);
    assert.equal(sectionFor(dataFor(store), eggs.item.id, eggs.item.storeId)?.name, 'Dairy / Lunch Meat / Sliced Cheese');

    const parsed = parseInput('black beans x2 (or canned)');
    const beans = A.addByName(dataFor(store), ctx, parsed);
    assert.equal(beans.result, 'already-on-list');
    apply(store, beans);
    const beansEntry = dataFor(store).entries.find((e) => e.itemId === beans.item.id)!;
    assert.equal(beansEntry.qty, '2');
    assert.equal(beansEntry.note, 'or canned');

    const hummus = A.addByName(dataFor(store), ctx, { name: 'hummus' });
    assert.equal(hummus.created, true);
    apply(store, hummus);
    const data = dataFor(store);
    assert.equal(isGuessed(data, hummus.item.id, hummus.item.storeId), true);
    assert.equal(sectionFor(data, hummus.item.id, hummus.item.storeId)?.name, 'Dairy / Lunch Meat / Sliced Cheese');
    assert.equal(data.items.filter((i) => i.name === 'Hummus').length, 1);
    assert.ok(storeList(data, eggs.item.storeId).groups.flatMap((g) => g.entries).some((e) => e.item.id === eggs.item.id));
  });
});

test('confirming an aisle is remembered for future adds and aisle ordering follows edits', () => {
  withStore((store) => {
    const made = A.addByName(dataFor(store), ctx, { name: 'hummus' });
    apply(store, made);
    const data = dataFor(store);
    const sections = data.sectionsByStore.get(made.item.storeId)!;
    const snack = sections.find((s) => s.name === 'Snack, Dried Fruit, and Cereal')!;
    apply(store, A.setItemSection(made.item.id, made.item.storeId, snack.id));
    apply(store, A.removeEntry(dataFor(store).entries.find((e) => e.itemId === made.item.id)!));
    const readded = A.addByName(dataFor(store), ctx, { name: 'Hummus' });
    assert.equal(readded.created, false);
    apply(store, readded);
    assert.equal(sectionFor(dataFor(store), made.item.id, made.item.storeId)?.id, snack.id);
    assert.equal(isGuessed(dataFor(store), made.item.id, made.item.storeId), false);

    const before = sections.map((s) => s.id);
    const index = before.indexOf(snack.id);
    assert.ok(index > 0);
    apply(store, A.moveSection(dataFor(store), snack, -1));
    const after = dataFor(store).sectionsByStore.get(made.item.storeId)!.map((s) => s.id);
    assert.equal(after[index - 1], snack.id);
    assert.equal(after[index], before[index - 1]);
    const listedSections = storeList(dataFor(store), made.item.storeId).groups.map((g) => g.section.id);
    assert.deepEqual(listedSections, after.filter((id) => listedSections.includes(id)));
  });
});

test('saved meals retain their library ingredients while selected ingredients are tagged on the list', () => {
  withStore((store) => {
    const data = dataFor(store);
    const names = ['Organic chicken thighs', 'Yellow onion', 'Jasmine rice'];
    const ingredients = names.map((name) => ({ itemId: A.matchItem(data, name)!.id }));
    const saved = A.saveMeal(data, ctx, { name: 'Chicken and rice test', ingredients, link: 'https://example.com/recipe' });
    apply(store, saved);
    const plan = A.planMeal(dataFor(store), ctx, { mealId: saved.mealId });
    apply(store, plan);
    const selected = ingredients.slice(0, 2);
    apply(store, A.addIngredients(dataFor(store), ctx, saved.mealId, selected));
    let after = dataFor(store);
    assert.equal(after.plannedMeals.find((m) => m.id === plan.plannedMealId)?.mealId, saved.mealId);
    assert.deepEqual(after.mealById.get(saved.mealId)?.ingredients, ingredients);
    assert.equal(after.mealById.get(saved.mealId)?.link, 'https://example.com/recipe');
    for (const pick of selected) {
      assert.ok(after.entries.find((e) => e.itemId === pick.itemId)?.mealIds?.includes(saved.mealId));
    }
    assert.ok(!after.entries.find((e) => e.itemId === ingredients[2].itemId)?.mealIds?.includes(saved.mealId));

    // Reopening the same saved meal does not duplicate its ingredient list.
    apply(store, A.addIngredients(after, ctx, saved.mealId, [...selected, ...selected]));
    after = dataFor(store);
    for (const pick of selected) assert.equal(after.entries.filter((e) => e.itemId === pick.itemId).length, 1);
    apply(store, A.planMeal(after, ctx, { mealId: saved.mealId }));
    assert.equal(dataFor(store).mealById.get(saved.mealId)?.timesPlanned, 2);
  });
});

test('removing a meal keeps items shared with another meal and removes its exclusive ingredients', () => {
  withStore((store) => {
    const create = (name: string) => {
      const made = A.createItem(dataFor(store), ctx, name, 'store-market', 'sec-market-dry');
      apply(store, made);
      return { itemId: made.item.id };
    };
    const shared = create('Shared test ingredient');
    const exclusive = create('Exclusive test ingredient');
    const first = A.saveMeal(dataFor(store), ctx, { name: 'First test meal', ingredients: [shared, exclusive] });
    apply(store, first);
    const second = A.saveMeal(dataFor(store), ctx, { name: 'Second test meal', ingredients: [shared] });
    apply(store, second);
    const planned = A.planMeal(dataFor(store), ctx, { mealId: first.mealId });
    apply(store, planned);
    apply(store, A.addIngredients(dataFor(store), ctx, first.mealId, [shared, exclusive]));
    apply(store, A.addIngredients(dataFor(store), ctx, second.mealId, [shared]));
    apply(store, A.removePlannedMeal(dataFor(store), dataFor(store).plannedMeals.find((m) => m.id === planned.plannedMealId)!, true));
    const after = dataFor(store);
    assert.deepEqual(after.entries.find((e) => e.itemId === shared.itemId)?.mealIds, [second.mealId]);
    assert.ok(!after.entries.some((e) => e.itemId === exclusive.itemId));
    assert.ok(after.mealById.has(first.mealId), 'removing a planned meal preserves its library entry');
  });
});

test('the staples migration runs once and uses catalog items', () => {
  withStore((store) => {
    const before = dataFor(store);
    const staples = before.meals.find((m) => m.kind === 'staples')!;
    assert.equal(staples.name, 'Weekly staples');
    assert.ok(staples.ingredients?.some((i) => before.itemById.get(i.itemId)?.name === 'Milk'));
    const snapshot = store.allDocs();
    migrate(store, () => {});
    assert.equal(dataFor(store).meals.filter((m) => m.kind === 'staples').length, 1);
    assert.deepEqual(store.allDocs(), snapshot);
  });
});

test('moving an item to another store can be temporary or remembered', () => {
  withStore((store) => {
    const made = A.addByName(dataFor(store), ctx, { name: 'Paper towels', storeId: 'store-superstore' });
    apply(store, made);
    let data = dataFor(store);
    let entry = data.entries.find((e) => e.itemId === made.item.id)!;
    assert.equal(entry.storeId, 'store-superstore');
    assert.equal(data.itemById.get(made.item.id)?.storeId, 'store-superstore');
    apply(store, A.moveEntryToStore(data, entry, 'store-market', false));
    data = dataFor(store);
    entry = data.entries.find((e) => e.itemId === made.item.id)!;
    assert.equal(entry.storeId, 'store-market');
    assert.equal(data.itemById.get(made.item.id)?.storeId, 'store-superstore');
    apply(store, A.moveEntryToStore(data, entry, 'store-market', true));
    assert.equal(dataFor(store).itemById.get(made.item.id)?.storeId, 'store-market');
  });
});

test('finishing a trip retains purchase history and carries unbought items forward', () => {
  withStore((store) => {
    const before = dataFor(store);
    const bought = before.entries[0];
    const waiting = before.entries[1];
    const oldTripId = before.trip!.id;
    apply(store, A.setChecked(ctx, bought, true));
    assert.equal(dataFor(store).entries.find((e) => e.id === bought.id)?.checkedBy, 'Shopper');
    apply(store, A.finishTrip(dataFor(store), ctx));
    const after = dataFor(store);
    assert.notEqual(after.trip!.id, oldTripId);
    assert.ok(after.trips.find((t) => t.id === oldTripId)?.finishedAt);
    assert.ok(!after.entries.some((e) => e.id === bought.id));
    assert.equal(after.allEntries.find((e) => e.id === bought.id)?.tripId, oldTripId);
    assert.ok(after.allEntries.find((e) => e.id === bought.id)?.checkedAt);
    assert.equal(after.entries.find((e) => e.id === waiting.id)?.tripId, after.trip!.id);
    assert.equal(after.allEntries.length, before.allEntries.length);
  });
});

test('usuals: items bought every week are due after a week', () => {
  const DAY = 86400000;
  const now = 100 * DAY;
  const trips = [0, 1, 2, 3].map((i) => ({ id: `t${i}`, startedAt: now - (4 - i) * 7 * DAY, finishedAt: now - (4 - i) * 7 * DAY + DAY }));
  const entries = trips.map((t, i) => ({ id: `e${i}`, tripId: t.id, itemId: 'milk', storeId: 's', addedAt: t.startedAt, checkedAt: t.startedAt + 3600000 }));
  const rows: Record<string, unknown[]> = {
    stores: [{ id: 's', name: 'S', sort: 0 }],
    items: [{ id: 'milk', name: 'Milk', storeId: 's' }],
    trips: [...trips, { id: 'now', startedAt: now - DAY, finishedAt: null }],
    entries,
  };
  const data = buildData(((c: string) => rows[c] ?? []) as RowsFn);
  const due = usualsDue(data, now);
  assert.equal(due.length, 1);
  assert.equal(due[0].everyDays, 7);
  assert.equal(due[0].daysSince, 7);
});

test('rotation skips meals planned recently and ranks often-made ones first', () => {
  withStore((store) => {
    const picks = rotation(dataFor(store), Date.now()).map((p) => p.meal.name);
    assert.equal(picks[0], 'Burgers and corn');
    assert.ok(!picks.includes('Peanut satay'), 'planned this week, so not suggested');
    assert.ok(!picks.includes('Easy meal and salad'), 'planned this week, so not suggested');
  });
});
