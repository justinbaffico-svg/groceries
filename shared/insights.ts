// Suggestions worked out from your own history: meals you haven't had in a
// while, and items you buy on a rhythm that are probably due again.

import type { Item, Meal } from './model.ts';
import { lastPlanned, type Data } from './view.ts';

const DAY = 24 * 60 * 60 * 1000;

export interface RotationPick {
  meal: Meal;
  /** Days since it was last planned, or null if it predates the app (from the starting data). */
  daysSince: number | null;
}

/**
 * Dinners worth bringing back: not planned in the last `minDays`, favoring
 * ones you've made often. Meals from the starting data have no dates yet, so
 * they count as "a while ago" and rank by how often you made them.
 */
export function rotation(data: Data, now: number, minDays = 21, limit = 8): RotationPick[] {
  const planned = new Set(data.plannedMeals.map((m) => m.mealId));
  const picks: (RotationPick & { score: number })[] = [];
  for (const meal of data.meals) {
    if (meal.kind === 'staples' || planned.has(meal.id)) continue;
    const last = lastPlanned(data, meal.id);
    const daysSince = last ? Math.floor((now - last) / DAY) : null;
    if (daysSince !== null && daysSince < minDays) continue;
    const times = meal.timesPlanned ?? 0;
    if (times < 1) continue;
    // Often-made meals first; among those, the longest gap first.
    const score = times * 10 + Math.min(daysSince ?? 60, 120) / 6;
    picks.push({ meal, daysSince, score });
  }
  return picks.sort((a, b) => b.score - a.score).slice(0, limit).map(({ meal, daysSince }) => ({ meal, daysSince }));
}

export interface UsualPick {
  item: Item;
  /** Typical days between purchases. */
  everyDays: number;
  daysSince: number;
}

/**
 * Items bought on at least three trips whose usual gap has (nearly) passed
 * and that aren't on the list now.
 */
export function usualsDue(data: Data, now: number, limit = 8): UsualPick[] {
  const tripStart = new Map(data.trips.map((t) => [t.id, t.startedAt]));
  const bought = new Map<string, number[]>();
  for (const entry of data.allEntries) {
    if (!entry.checkedAt) continue;
    const list = bought.get(entry.itemId) ?? [];
    list.push(entry.checkedAt ?? tripStart.get(entry.tripId) ?? 0);
    bought.set(entry.itemId, list);
  }
  const onList = new Set(data.entries.filter((e) => !e.checkedAt).map((e) => e.itemId));
  const picks: (UsualPick & { ratio: number })[] = [];
  for (const [itemId, times] of bought) {
    const item = data.itemById.get(itemId);
    if (!item || onList.has(itemId)) continue;
    // One purchase per day at most (two checks on one trip count once).
    const days = [...new Set(times.map((t) => Math.floor(t / DAY)))].sort((a, b) => a - b);
    if (days.length < 3) continue;
    const gaps = days.slice(1).map((d, i) => d - days[i]).sort((a, b) => a - b);
    const everyDays = gaps[Math.floor(gaps.length / 2)];
    if (everyDays < 1) continue;
    const daysSince = Math.floor(now / DAY) - days[days.length - 1];
    const ratio = daysSince / everyDays;
    if (ratio >= 0.85) picks.push({ item, everyDays, daysSince, ratio });
  }
  return picks.sort((a, b) => b.ratio - a.ratio).slice(0, limit).map(({ item, everyDays, daysSince }) => ({ item, everyDays, daysSince }));
}

export function describeEvery(days: number): string {
  if (days <= 8) return 'every week';
  if (days <= 17) return 'every 2 weeks';
  if (days <= 24) return 'every 3 weeks';
  return `every ${Math.round(days / 7)} weeks`;
}
