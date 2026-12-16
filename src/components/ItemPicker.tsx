// Putting saved items back on the list without typing: the + next to the add
// box opens every item for a store in aisle order, and Aisles and items shows
// the same toggle on each item. Tap to add, tap again to take it off.

import { useRef, useState } from 'react';
import type { Entry, Item } from '../../shared/model.ts';
import { normalize } from '../../shared/text.ts';
import { addToList, removeEntry } from '../lib/actions.ts';
import { sectionFor, useData, type Data } from '../lib/data.ts';
import { CheckIcon, PlusIcon } from './Icons.tsx';
import { Sheet } from './Sheet.tsx';

type ListState = 'off' | 'on' | 'cart';

function listState(data: Data, itemId: string): { state: ListState; entry?: Entry } {
  const entry = data.entries.find((e) => e.itemId === itemId);
  if (!entry) return { state: 'off' };
  return { state: entry.checkedAt ? 'cart' : 'on', entry };
}

/**
 * Adds an item that's off the list (or back from the cart), or takes one off.
 * Returns an undo for a removal, so the entry's quantity, note and meals come
 * back intact if it's re-added.
 */
function toggleOnList(data: Data, item: Item): { added: boolean; undo?: () => void } {
  const { state, entry } = listState(data, item.id);
  if (state === 'on' && entry) return { added: false, undo: removeEntry(entry) };
  addToList(item.id);
  return { added: true };
}

/** The round add/remove button used on each item in Aisles and items. */
export function ListToggle({ item, onToggled }: { item: Item; onToggled?: (added: boolean, undo?: () => void) => void }) {
  const data = useData();
  const { state } = listState(data, item.id);
  const on = state === 'on';
  return (
    <button
      className={`list-toggle ${on ? 'on' : ''}`}
      aria-pressed={on}
      aria-label={on ? `Take ${item.name} off the list` : `Add ${item.name} to the list`}
      title={on ? 'On the list' : state === 'cart' ? 'In the cart. Tap to put it back on the list' : 'Add to the list'}
      onClick={() => {
        const { added, undo } = toggleOnList(data, item);
        onToggled?.(added, undo);
      }}
    >
      {on ? <CheckIcon size={14} /> : <PlusIcon size={16} />}
    </button>
  );
}

export function ItemPickerSheet({ storeId: initialStore, onClose }: { storeId: string; onClose: () => void }) {
  const data = useData();
  const [storeId, setStoreId] = useState(initialStore);
  const [filter, setFilter] = useState('');
  const [added, setAdded] = useState(0);
  // Items taken off in this sheet: tapping again restores the original entry.
  const undos = useRef(new Map<string, () => void>());

  const q = normalize(filter);
  const items = data.items
    .filter((i) => i.storeId === storeId && (!q || normalize(i.name).includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const sections = data.sectionsByStore.get(storeId) ?? [];
  const groups = sections
    .map((section) => ({ key: section.id, name: section.name, items: items.filter((i) => sectionFor(data, i.id, storeId)?.id === section.id) }))
    .filter((g) => g.items.length > 0);
  const unplaced = items.filter((i) => !sectionFor(data, i.id, storeId));
  if (unplaced.length) groups.push({ key: 'none', name: 'No aisle yet', items: unplaced });

  const tap = (item: Item) => {
    const undo = undos.current.get(item.id);
    if (undo && listState(data, item.id).state === 'off') {
      undo();
      undos.current.delete(item.id);
      setAdded((n) => n + 1);
      return;
    }
    const result = toggleOnList(data, item);
    if (result.undo) undos.current.set(item.id, result.undo);
    setAdded((n) => n + (result.added ? 1 : -1));
  };

  return (
    <Sheet title="Your items" hint="Tap to add to the list. Tap again to take it off." onClose={onClose}>
      {data.stores.length > 1 && (
        <div className="chips" role="radiogroup" aria-label="Store">
          {data.stores.map((s) => (
            <button key={s.id} className={`chip ${s.id === storeId ? 'on' : ''}`} role="radio" aria-checked={s.id === storeId} onClick={() => setStoreId(s.id)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="sheet-form" style={{ paddingTop: 0, paddingBottom: 8 }}>
        <input className="picker-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" aria-label="Filter items" autoComplete="off" autoCorrect="off" />
      </div>

      {groups.map((group) => (
        <section key={group.key} aria-label={group.name}>
          {sections.length > 1 && <div className="sheet-label">{group.name}</div>}
          {group.items.map((item) => {
            const { state } = listState(data, item.id);
            const on = state === 'on';
            return (
              <button key={item.id} className="sheet-btn pick compact" role="checkbox" aria-checked={on} onClick={() => tap(item)}>
                <span className={`box round ${on ? 'on' : ''}`}>{on && <CheckIcon size={14} />}</span>
                <span className="grow">{item.name}</span>
                {state === 'cart' && <span className="tag">In cart</span>}
              </button>
            );
          })}
        </section>
      ))}
      {groups.length === 0 && <p className="hint" style={{ marginTop: 12 }}>{q ? `Nothing called “${filter.trim()}” yet.` : 'No items for this store yet.'}</p>}

      <div className="actions sticky">
        <button className="btn primary" onClick={onClose}>
          {added > 0 ? `Done · ${added} added` : 'Done'}
        </button>
      </div>
    </Sheet>
  );
}
