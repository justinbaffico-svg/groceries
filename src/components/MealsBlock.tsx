// The meals at the top of the list, like the top of a paper list. Tap a meal
// to mark it made. "Add" opens the meal picker, then the uncheck-what-you-have
// pop-up that puts its items in their aisles.

import { useState } from 'react';
import type { PlannedMeal } from '../../shared/model.ts';
import { itemsOnlyFor } from '../../shared/actions.ts';
import { clearMadeMeals, removePlannedMeal, toggleMeal } from '../lib/actions.ts';
import { useData } from '../lib/data.ts';
import { CheckIcon, ChevronIcon, MoreIcon } from './Icons.tsx';
import { mealMeta, openMealSheet } from './MealSheets.tsx';
import { Sheet } from './Sheet.tsx';
import { showToast } from './Toast.tsx';

const COLLAPSE_KEY = 'mealsCollapsed';

function readCollapsed(storeMode: boolean): boolean {
  try {
    const saved = localStorage.getItem(COLLAPSE_KEY);
    return saved === null ? storeMode : saved === '1';
  } catch {
    return storeMode;
  }
}

export function MealsBlock({ storeMode }: { storeMode: boolean }) {
  const data = useData();
  const [collapsed, setCollapsed] = useState(() => readCollapsed(storeMode));
  const [menu, setMenu] = useState<PlannedMeal | null>(null);

  const toDo = data.plannedMeals.filter((m) => !m.doneAt);
  const made = data.plannedMeals.filter((m) => m.doneAt);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
    } catch {
      // Storage can be unavailable (private mode); collapsing still works for this session.
    }
  };

  return (
    <div className="meals">
      <div className="section-title plain">
        <span className="grow">Meals{toDo.length ? ` · ${toDo.length}` : ''}</span>
        <button className="link-btn" onClick={() => openMealSheet({ kind: 'pick' })}>
          Add
        </button>
        <button className="icon-btn" style={{ width: 32, height: 28 }} onClick={toggleCollapsed} aria-label={collapsed ? 'Show meals' : 'Hide meals'}>
          <ChevronIcon open={!collapsed} />
        </button>
      </div>

      {!collapsed && (
        <>
          {[...toDo, ...made].map((meal) => (
            <div key={meal.id} className={`row ${meal.doneAt ? 'done' : ''}`}>
              <div className="row-slide">
                <button className="row-main" onClick={() => toggleMeal(meal)} aria-pressed={!!meal.doneAt}>
                  <span className={`box round ${meal.doneAt ? 'on' : ''}`}>{meal.doneAt && <CheckIcon size={14} />}</span>
                  <span className="row-text">
                    <span className="row-name">{meal.name}</span>
                  </span>
                </button>
                <button className="icon-btn" aria-label={`Options for ${meal.name}`} onClick={() => setMenu(meal)}>
                  <MoreIcon />
                </button>
              </div>
            </div>
          ))}

          {made.length > 0 && (
            <div className="section-title plain" style={{ paddingTop: 8 }}>
              <span className="grow" />
              <button className="link-btn" onClick={clearMadeMeals}>
                Clear made meals
              </button>
            </div>
          )}

          {toDo.length === 0 && made.length === 0 && (
            <button className="empty-meals" onClick={() => openMealSheet({ kind: 'pick' })}>
              No meals planned yet. Add one
            </button>
          )}
        </>
      )}

      {menu && <PlannedMealSheet meal={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

function PlannedMealSheet({ meal, onClose }: { meal: PlannedMeal; onClose: () => void }) {
  const data = useData();
  const library = meal.mealId ? data.mealById.get(meal.mealId) : undefined;
  const onlyFor = meal.mealId ? itemsOnlyFor(data, meal.mealId) : [];

  const remove = (removeItems: boolean) => {
    removePlannedMeal(meal, removeItems);
    showToast(removeItems ? `Removed ${meal.name} and ${onlyFor.length} of its items` : `Removed ${meal.name}`);
    onClose();
  };

  return (
    <Sheet title={meal.name} hint={library ? mealMeta(data, library.id) : undefined} onClose={onClose}>
      {library && (
        <>
          <button className="sheet-btn" onClick={() => openMealSheet({ kind: 'add', mealId: library.id })}>
            <span className="grow">
              Add its items to the list
              <div className="sub">Pick what you need; the rest is left off</div>
            </span>
          </button>
          <button className="sheet-btn" onClick={() => openMealSheet({ kind: 'edit', mealId: library.id })}>
            <span className="grow">Edit its items</span>
          </button>
          {library.link && (
            <a className="sheet-btn" href={library.link} target="_blank" rel="noreferrer">
              <span className="grow">Open the recipe</span>
            </a>
          )}
        </>
      )}
      {onlyFor.length > 0 && (
        <button className="sheet-btn danger" onClick={() => remove(true)}>
          <span className="grow">
            Remove it and its items
            <div className="sub">Takes {onlyFor.length} item{onlyFor.length === 1 ? '' : 's'} added only for this meal off the list</div>
          </span>
        </button>
      )}
      <button className="sheet-btn danger" onClick={() => remove(false)}>
        <span className="grow">{onlyFor.length ? 'Remove just the meal' : 'Remove from this week'}</span>
      </button>
    </Sheet>
  );
}
