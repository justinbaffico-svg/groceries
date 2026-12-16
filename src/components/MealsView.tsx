// The meal library: Weekly staples, meals you haven't had in a while, and
// every saved meal, each with its items. Tap a meal to add it to this week.

import { useState } from 'react';
import { rotation } from '../../shared/insights.ts';
import { normalize } from '../../shared/text.ts';
import { useData } from '../lib/data.ts';
import { mealMeta, openMealSheet } from './MealSheets.tsx';

export function MealsView() {
  const data = useData();
  const [query, setQuery] = useState('');
  const q = normalize(query);
  const staples = data.meals.find((m) => m.kind === 'staples');
  const planned = new Set(data.plannedMeals.filter((m) => !m.doneAt).map((m) => m.mealId));
  const dinners = data.meals.filter((m) => m.kind !== 'staples' && (!q || normalize(m.name).includes(q)));
  const suggestions = q ? [] : rotation(data, Date.now(), 21, 5);

  const mealRow = (mealId: string, name: string, extra?: string) => (
    <div className="item-line meal-line" key={mealId}>
      <button className="grow" onClick={() => openMealSheet({ kind: 'add', mealId })}>
        {name} {planned.has(mealId) && <span className="tag">This week</span>}
        <div className="sub">{extra ? `${extra} · ` : ''}{mealMeta(data, mealId)}</div>
      </button>
      <button className="link-btn" onClick={() => openMealSheet({ kind: 'edit', mealId })}>
        Edit
      </button>
    </div>
  );

  return (
    <div className="manage">
      <h2>Meals</h2>
      <p className="hint">Tap a meal to add it to this week. You’ll get to uncheck anything you already have.</p>
      <div className="add-line" style={{ border: 0, padding: '0 12px 4px' }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search meals" aria-label="Search meals" />
        <button onClick={() => openMealSheet({ kind: 'edit', name: query.trim(), thenAdd: false })}>New meal</button>
      </div>

      {staples && !q && (
        <div className="card">
          {mealRow(staples.id, staples.name, 'the weekly basics')}
        </div>
      )}

      {suggestions.length > 0 && (
        <div className="card">
          <div className="card-head">
            <span className="name">Haven’t had in a while</span>
          </div>
          {suggestions.map(({ meal, daysSince }) => mealRow(meal.id, meal.name, daysSince !== null ? `${Math.round(daysSince / 7)} weeks ago` : undefined))}
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <span className="name">{q ? 'Matching meals' : 'All meals'}</span>
          <span className="count">{dinners.length}</span>
        </div>
        {dinners.map((meal) => mealRow(meal.id, meal.name))}
        {dinners.length === 0 && <div className="item-line">No meals match “{query}”.</div>}
      </div>
    </div>
  );
}
