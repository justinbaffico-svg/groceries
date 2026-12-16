// The app's actions: run the shared action, then commit its changes to this
// device's copy (which queues them for sync). See shared/actions.ts for the rules.

import type { Entry, Ingredient, Item, Meal, PlannedMeal, Section } from '../../shared/model.ts';
import type { Change } from '../../shared/sync.ts';
import * as A from '../../shared/actions.ts';
import { commit, getMeta, newId } from './db.ts';
import { getData } from './data.ts';

export type { AddResult } from '../../shared/actions.ts';

const ctx = (): A.Ctx => ({ now: Date.now, newId, me: getMeta().me });

function run<R extends { changes: Change[] }>(result: R): R {
  commit(result.changes);
  return result;
}

/** Commits changes and returns a function that commits the undo changes. */
function undoable(result: { changes: Change[]; undo: Change[] }): () => void {
  commit(result.changes);
  return () => commit(result.undo);
}

export const addToList = (itemId: string, opts: { qty?: string; note?: string; storeId?: string } = {}) =>
  run(A.addToList(getData(), ctx(), itemId, opts)).result;

export const createItem = (name: string, storeId: string, sectionId: string | null, guessed = false): Item =>
  run(A.createItem(getData(), ctx(), name, storeId, sectionId, guessed)).item;

export const toggleEntry = (entry: Entry) => setChecked(entry, !entry.checkedAt);
export const setChecked = (entry: Entry, checked: boolean) => void run(A.setChecked(ctx(), entry, checked));
export const updateEntry = (entry: Entry, fields: { qty?: string; note?: string }) => void run(A.updateEntry(entry, fields));
export const removeEntry = (entry: Entry) => undoable(A.removeEntry(entry));
export const setItemSection = (itemId: string, storeId: string, sectionId: string) =>
  void run(A.setItemSection(itemId, storeId, sectionId));
export const moveEntryToStore = (entry: Entry, storeId: string, always: boolean) =>
  undoable(A.moveEntryToStore(getData(), entry, storeId, always));
export const setItemStore = (item: Item, storeId: string) => void run(A.setItemStore(item, storeId));
export const renameItem = (item: Item, name: string) => void run(A.renameItem(item, name));
export const deleteItem = (item: Item) => void run(A.deleteItem(getData(), item));
export const finishTrip = () => void run(A.finishTrip(getData(), ctx()));

export const saveMeal = (input: A.MealInput) => run(A.saveMeal(getData(), ctx(), input)).mealId;
export const deleteMeal = (meal: Meal) => void run(A.deleteMeal(meal));
export const planMeal = (meal: { mealId?: string; name?: string }) => run(A.planMeal(getData(), ctx(), meal)).mealId;
export const addIngredients = (mealId: string | undefined, picks: Ingredient[]) => {
  const { added, already } = run(A.addIngredients(getData(), ctx(), mealId, picks));
  return { added, already };
};
export const toggleMeal = (meal: PlannedMeal) => void run(A.toggleMeal(ctx(), meal));
export const removePlannedMeal = (meal: PlannedMeal, removeItems: boolean) =>
  void run(A.removePlannedMeal(getData(), meal, removeItems));
export const clearMadeMeals = () => void run(A.clearMadeMeals(getData(), ctx()));

export const addSection = (storeId: string, name: string) => void run(A.addSection(getData(), ctx(), storeId, name));
export const renameSection = (section: Section, name: string) => void run(A.renameSection(section, name));
export const moveSection = (section: Section, direction: -1 | 1) => void run(A.moveSection(getData(), section, direction));
export const deleteSection = (section: Section) => void run(A.deleteSection(section));
export const addStore = (name: string) => void run(A.addStore(getData(), ctx(), name));
export const renameStore = (storeId: string, name: string) => void run(A.renameStore(storeId, name));
