// The meal sheets, opened from anywhere (meals block, meal library, side
// panel): pick a meal, add a meal's ingredients with the uncheck pop-up, and
// edit a meal's ingredients.

import { useMemo, useState, useSyncExternalStore } from 'react';
import type { Ingredient } from '../../shared/model.ts';
import { guessSection } from '../../shared/guess.ts';
import { describeEvery, rotation, usualsDue } from '../../shared/insights.ts';
import { findExact, normalize, searchItems } from '../../shared/text.ts';
import { addIngredients, createItem, deleteMeal, planMeal, saveMeal } from '../lib/actions.ts';
import { lastPlanned, useData, whereLabel, type Data } from '../lib/data.ts';
import { CheckIcon, TrashIcon } from './Icons.tsx';
import { Sheet } from './Sheet.tsx';
import { showToast } from './Toast.tsx';

type MealSheet =
  | { kind: 'pick' }
  | { kind: 'add'; mealId: string }
  | { kind: 'edit'; mealId?: string; name?: string; fromList?: boolean; thenAdd?: boolean };

let current: MealSheet | null = null;
const listeners = new Set<() => void>();

export function openMealSheet(sheet: MealSheet | null) {
  current = sheet;
  for (const fn of listeners) fn();
}

export function MealSheets() {
  const sheet = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current,
  );
  const close = () => openMealSheet(null);
  if (!sheet) return null;
  if (sheet.kind === 'pick') return <MealPicker onClose={close} />;
  if (sheet.kind === 'add') return <AddMealSheet key={sheet.mealId} mealId={sheet.mealId} onClose={close} />;
  return <MealEditor key={sheet.mealId ?? 'new'} mealId={sheet.mealId} name={sheet.name} fromList={sheet.fromList} thenAdd={sheet.thenAdd} onClose={close} />;
}

export function formatDay(ms: number): string {
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
}

export function mealMeta(data: Data, mealId: string): string {
  const meal = data.mealById.get(mealId);
  if (!meal) return '';
  const count = meal.ingredients?.length ?? 0;
  const last = lastPlanned(data, mealId);
  return [
    count ? `${count} item${count === 1 ? '' : 's'}` : 'no ingredients yet',
    last ? `last ${formatDay(last)}` : null,
    meal.timesPlanned ? `${meal.timesPlanned}×` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

// Picking a meal to add.

function MealPicker({ onClose }: { onClose: () => void }) {
  const data = useData();
  const [query, setQuery] = useState('');
  const q = normalize(query);
  const staples = data.meals.find((m) => m.kind === 'staples');
  const dinners = data.meals.filter((m) => m.kind !== 'staples');
  const planned = new Set(data.plannedMeals.filter((m) => !m.doneAt).map((m) => m.mealId));
  const suggestions = rotation(data, Date.now(), 21, 6);
  const matches = q ? dinners.filter((m) => normalize(m.name).includes(q)) : dinners;
  const exact = q && dinners.some((m) => normalize(m.name) === q);

  const choose = (mealId: string) => openMealSheet({ kind: 'add', mealId });
  const createNew = () => openMealSheet({ kind: 'edit', name: query.trim(), thenAdd: true });

  return (
    <Sheet title="Add a meal" onClose={onClose}>
      <form className="sheet-form" onSubmit={(e) => (e.preventDefault(), matches[0] ? choose(matches[0].id) : query.trim() && createNew())}>
        <label className="field">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your meals" aria-label="Search meals" autoFocus enterKeyHint="search" />
        </label>
      </form>
      {!q && staples && (
        <button className="sheet-btn" onClick={() => choose(staples.id)}>
          <span className="grow">
            {staples.name}
            <div className="sub">Milk, bananas, and the other things you get every week</div>
          </span>
        </button>
      )}
      {!q && suggestions.length > 0 && (
        <>
          <div className="sheet-label">Haven’t had in a while</div>
          {suggestions.map(({ meal, daysSince }) => (
            <button key={meal.id} className="sheet-btn" onClick={() => choose(meal.id)}>
              <span className="grow">
                {meal.name}
                <div className="sub">{daysSince !== null ? `${Math.round(daysSince / 7)} weeks ago · ` : ''}{mealMeta(data, meal.id)}</div>
              </span>
            </button>
          ))}
          <div className="sheet-label">All meals</div>
        </>
      )}
      {matches.map((meal) => (
        <button key={meal.id} className="sheet-btn" onClick={() => choose(meal.id)}>
          <span className="grow">
            {meal.name}
            <div className="sub">{mealMeta(data, meal.id)}</div>
          </span>
          {planned.has(meal.id) && <span className="tag">This week</span>}
        </button>
      ))}
      {q && !exact && (
        <button className="sheet-btn selected" onClick={createNew}>
          <span className="grow">New meal “{query.trim()}”</span>
        </button>
      )}
    </Sheet>
  );
}

// The uncheck-what-you-have pop-up.

function AddMealSheet({ mealId, onClose }: { mealId: string; onClose: () => void }) {
  const data = useData();
  const meal = data.mealById.get(mealId);
  const ingredients = (meal?.ingredients ?? []).filter((i) => data.itemById.has(i.itemId));
  const onList = new Set(data.entries.filter((e) => !e.checkedAt).map((e) => e.itemId));
  const inCart = new Set(data.entries.filter((e) => e.checkedAt).map((e) => e.itemId));
  const [picked, setPicked] = useState(() => new Set(ingredients.filter((i) => !onList.has(i.itemId) && !inCart.has(i.itemId)).map((i) => i.itemId)));
  if (!meal) return null;

  const staples = meal.kind === 'staples';
  const alreadyPlanned = data.plannedMeals.some((pm) => pm.mealId === mealId && !pm.doneAt);
  const last = lastPlanned(data, mealId);
  const hint = staples
    ? 'Uncheck anything you still have.'
    : [alreadyPlanned ? 'Already on this week’s plan' : last ? `Last planned ${formatDay(last)}` : null, 'uncheck what you have']
        .filter(Boolean)
        .join(' · ');

  const toggle = (itemId: string) => {
    const next = new Set(picked);
    if (next.has(itemId)) next.delete(itemId);
    else next.add(itemId);
    setPicked(next);
  };

  const add = () => {
    if (!staples && !alreadyPlanned) planMeal({ mealId });
    const picks: Ingredient[] = ingredients.filter((i) => picked.has(i.itemId));
    const { added } = picks.length ? addIngredients(staples ? undefined : mealId, picks) : { added: 0 };
    const what = added ? `${added} item${added === 1 ? '' : 's'}` : '';
    if (staples) showToast(added ? `Added ${what}` : 'Nothing added');
    else if (alreadyPlanned) showToast(added ? `Added ${what} for ${meal.name}` : `${meal.name} is already planned`);
    else showToast(added ? `Planned ${meal.name} and added ${what}` : `Planned ${meal.name}`);
    onClose();
  };

  const label = picked.size
    ? `Add ${picked.size} item${picked.size === 1 ? '' : 's'}`
    : staples || alreadyPlanned
      ? 'Done'
      : 'Just plan the meal';

  return (
    <Sheet title={staples ? meal.name : `Add ${meal.name}?`} hint={ingredients.length ? hint : 'No ingredients saved for this meal yet.'} onClose={onClose}>
      {ingredients.map((ing) => {
        const item = data.itemById.get(ing.itemId)!;
        const on = picked.has(ing.itemId);
        const status = onList.has(ing.itemId) ? 'On list' : inCart.has(ing.itemId) ? 'In cart' : null;
        return (
          <button key={ing.itemId} className="sheet-btn pick" onClick={() => toggle(ing.itemId)} role="checkbox" aria-checked={on}>
            <span className={`box ${on ? 'on' : ''}`}>{on && <CheckIcon />}</span>
            <span className={`grow ${on ? '' : 'muted'}`}>
              {item.name}
              {ing.qty && <span className="qty">{/^\d+$/.test(ing.qty) ? `×${ing.qty}` : ing.qty}</span>}
            </span>
            {status ? <span className="tag">{status}</span> : <span className="sub where">{whereLabel(data, item.id, item.storeId)}</span>}
          </button>
        );
      })}
      <div className="actions">
        <button className="btn" onClick={() => openMealSheet({ kind: 'edit', mealId, thenAdd: true })}>
          {ingredients.length ? 'Edit items' : 'Set up items'}
        </button>
        <button className="btn primary" onClick={add}>
          {label}
        </button>
      </div>
    </Sheet>
  );
}

// Editing a meal's ingredients.

function MealEditor(props: { mealId?: string; name?: string; fromList?: boolean; thenAdd?: boolean; onClose: () => void }) {
  const { mealId, name: initialName, fromList, thenAdd, onClose } = props;
  const data = useData();
  const meal = mealId ? data.mealById.get(mealId) : undefined;
  const [name, setName] = useState(meal?.name ?? initialName ?? '');
  const [link, setLink] = useState(meal?.link ?? '');
  const [ingredients, setIngredients] = useState<Ingredient[]>(meal?.ingredients?.filter((i) => data.itemById.has(i.itemId)) ?? []);
  const [query, setQuery] = useState('');
  const [showList, setShowList] = useState(!!fromList || (!meal?.ingredients?.length && data.entries.length > 0));
  const included = new Set(ingredients.map((i) => i.itemId));
  const matches = useMemo(() => searchItems(query, data.items, 6).filter((m) => !included.has(m.item.id)), [query, data.items, ingredients]);
  const primary = data.stores[0];

  const include = (itemId: string) => {
    if (!included.has(itemId)) setIngredients([...ingredients, { itemId }]);
    setQuery('');
  };

  const addTyped = () => {
    const text = query.trim();
    if (!text) return;
    const exact = findExact(text, data.items);
    if (exact) return include(exact.id);
    // Close matches are offered as suggestions to tap; Enter means "this exact name".
    const sections = data.sectionsByStore.get(primary.id) ?? [];
    const sectionId = guessSection(text, primary.id, sections, data.items, data.locations);
    const item = createItem(text.charAt(0).toUpperCase() + text.slice(1), primary.id, sectionId, true);
    const where = sections.find((s) => s.id === sectionId)?.name;
    showToast(`New item ${item.name}${where ? ` · ${where} (guess)` : ''}`);
    include(item.id);
  };

  const save = () => {
    if (!name.trim()) return;
    const id = saveMeal({ id: mealId, name, link, ingredients, kind: meal?.kind });
    showToast(`Saved ${name.trim()}`);
    if (thenAdd) openMealSheet({ kind: 'add', mealId: id });
    else onClose();
  };

  const listEntries = data.entries.filter((e) => !included.has(e.itemId));

  return (
    <Sheet title={meal ? `Edit ${meal.name}` : 'New meal'} onClose={onClose}>
      <div className="sheet-form">
        <label className="field">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Chicken tacos" disabled={meal?.kind === 'staples'} />
        </label>
        {meal?.kind !== 'staples' && (
          <label className="field">
            Recipe link (optional)
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" inputMode="url" />
          </label>
        )}
      </div>

      <div className="sheet-label">Items ({ingredients.length})</div>
      {ingredients.map((ing, index) => {
        const item = data.itemById.get(ing.itemId)!;
        return (
          <div key={ing.itemId} className="ing-row">
            <span className="grow">
              {item.name}
              <div className="sub">{whereLabel(data, item.id, item.storeId)}</div>
            </span>
            <input
              className="qty-input"
              value={ing.qty ?? ''}
              onChange={(e) => setIngredients(ingredients.map((x, i) => (i === index ? { ...x, qty: e.target.value } : x)))}
              placeholder="qty"
              aria-label={`Quantity of ${item.name}`}
            />
            <button className="icon-btn" aria-label={`Remove ${item.name}`} onClick={() => setIngredients(ingredients.filter((_, i) => i !== index))}>
              <TrashIcon />
            </button>
          </div>
        );
      })}

      <form className="sheet-form" onSubmit={(e) => (e.preventDefault(), addTyped())}>
        <label className="field">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Add an item: tortillas, cilantro…" aria-label="Add an item to this meal" autoComplete="off" />
        </label>
      </form>
      {query.trim() &&
        matches.map((m) => (
          <button key={m.item.id} className="sheet-btn compact" onClick={() => include(m.item.id)}>
            <span className="grow">{m.item.name}</span>
            <span className="sub">{whereLabel(data, m.item.id, m.item.storeId)}</span>
          </button>
        ))}
      {query.trim() && !findExact(query, data.items) && (
        <button className="sheet-btn compact selected" onClick={addTyped}>
          <span className="grow">New item “{query.trim()}”</span>
        </button>
      )}

      {listEntries.length > 0 && (
        <>
          <button className="sheet-label link" onClick={() => setShowList(!showList)}>
            {showList ? 'Hide this week’s list' : 'Pick from this week’s list'}
          </button>
          {showList &&
            listEntries.map((e) => {
              const item = data.itemById.get(e.itemId)!;
              return (
                <button key={e.id} className="sheet-btn compact" onClick={() => include(item.id)}>
                  <span className="grow">+ {item.name}</span>
                  <span className="sub">{whereLabel(data, item.id, e.storeId)}</span>
                </button>
              );
            })}
        </>
      )}

      <div className="actions">
        {meal && meal.kind !== 'staples' && (
          <button
            className="btn danger"
            style={{ flex: 'none', padding: '0 16px' }}
            onClick={() => {
              if (confirm(`Delete “${meal.name}” from your meals?`)) {
                deleteMeal(meal);
                onClose();
              }
            }}
          >
            Delete
          </button>
        )}
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={save}>Save</button>
      </div>
    </Sheet>
  );
}

// "Usually due" suggestions for the add box.
export function useUsualsDue() {
  const data = useData();
  return useMemo(() => usualsDue(data, Date.now(), 6), [data]);
}

export { describeEvery };
