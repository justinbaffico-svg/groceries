// The add box pinned to the bottom. Known items go straight to their aisle;
// a brand-new item asks where it lives once, with a best guess picked.

import { useMemo, useRef, useState } from 'react';
import { addToList, createItem, type AddResult } from '../lib/actions.ts';
import { useData, whereLabel as where, type Data } from '../lib/data.ts';
import { describeEvery, useUsualsDue } from './MealSheets.tsx';
import { guessSection } from '../../shared/guess.ts';
import { findExact, parseInput, searchItems, type ParsedInput } from '../../shared/text.ts';
import type { Item } from '../../shared/model.ts';
import { PlusIcon } from './Icons.tsx';
import { ItemPickerSheet } from './ItemPicker.tsx';
import { Sheet } from './Sheet.tsx';
import { showToast } from './Toast.tsx';

export function AddBar({ storeId, docked }: { storeId: string; docked: boolean }) {
  const data = useData();
  const usuals = useUsualsDue();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  // -1 means nothing picked with the arrow keys: Enter then adds the exact
  // name typed (or starts a new item), never a merely similar item.
  const [highlight, setHighlight] = useState(-1);
  const [newItem, setNewItem] = useState<ParsedInput | null>(null);
  const [picking, setPicking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const parsed = parseInput(text);
  const matches = useMemo(() => searchItems(parsed.name, data.items), [parsed.name, data.items]);
  const exact = parsed.name ? findExact(parsed.name, data.items) : undefined;
  const onList = new Map(data.entries.map((e) => [e.itemId, e]));

  const options: ({ kind: 'item'; item: Item } | { kind: 'new' })[] = matches.map((m) => ({ kind: 'item', item: m.item }));
  if (parsed.name && !exact) options.push({ kind: 'new' });

  const reset = () => {
    setText('');
    setHighlight(-1);
  };

  const addExisting = (item: Item) => {
    const result = addToList(item.id, { qty: parsed.qty, note: parsed.note });
    showToast(addedMessage(data, item, result));
    reset();
    inputRef.current?.focus();
  };

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    if (option.kind === 'item') addExisting(option.item);
    else setNewItem(parsed);
  };

  const submit = () => {
    if (!parsed.name) return;
    if (highlight >= 0 && options[highlight]) choose(highlight);
    else if (exact) addExisting(exact);
    else setNewItem(parsed);
  };

  const showSuggestions = focused && parsed.name.length > 0 && options.length > 0;
  const showUsuals = focused && !text && usuals.length > 0;

  return (
    <div className={`addbar ${docked ? 'docked' : ''}`}>
      <div className="addbar-inner">
        {showUsuals && (
          <div className="suggest" role="listbox" aria-label="Usually due">
            <div className="suggest-label">Usually due</div>
            {usuals.map(({ item, everyDays, daysSince }) => (
              <button
                key={item.id}
                role="option"
                aria-selected={false}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => addExisting(item)}
              >
                <span>{item.name}</span>
                <span className="where">
                  {describeEvery(everyDays)} · {daysSince}d ago
                </span>
              </button>
            ))}
          </div>
        )}
        {showSuggestions && (
          <div className="suggest" role="listbox">
            {options.map((option, i) =>
              option.kind === 'item' ? (
                <button
                  key={option.item.id}
                  className={i === highlight ? 'hl' : ''}
                  role="option"
                  aria-selected={i === highlight}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                >
                  <span>{option.item.name}</span>
                  {onList.get(option.item.id) && !onList.get(option.item.id)!.checkedAt && <span className="tag">On list</span>}
                  <span className="where">{whereLabel(data, option.item)}</span>
                </button>
              ) : (
                <button
                  key="new"
                  className={`new ${i === highlight ? 'hl' : ''}`}
                  role="option"
                  aria-selected={i === highlight}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                >
                  Add “{parsed.name}” as a new item
                </button>
              ),
            )}
          </div>
        )}
        <form
          className="addbar-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setHighlight(-1);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlight((h) => Math.min(h + 1, options.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlight((h) => Math.max(h - 1, -1));
              } else if (e.key === 'Escape') {
                reset();
              }
            }}
            placeholder="Add item"
            aria-label="Add item"
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="done"
          />
          <button type="button" className="browse-btn" aria-label="Pick from your items" title="Pick from your items" onClick={() => setPicking(true)}>
            <PlusIcon size={24} />
          </button>
        </form>
      </div>

      {picking && <ItemPickerSheet storeId={storeId} onClose={() => setPicking(false)} />}

      {newItem && (
        <NewItemSheet
          input={newItem}
          defaultStoreId={storeId}
          onClose={() => setNewItem(null)}
          onAdded={() => {
            setNewItem(null);
            reset();
          }}
        />
      )}
    </div>
  );
}

const whereLabel = (data: Data, item: Item) => where(data, item.id, item.storeId);

function addedMessage(data: Data, item: Item, result: AddResult): string {
  if (result === 'already-on-list') return `${item.name} is already on the list`;
  if (result === 'back-on-list') return `${item.name} is back on the list`;
  return `Added ${item.name} · ${whereLabel(data, item)}`;
}

function NewItemSheet({ input, defaultStoreId, onClose, onAdded }: { input: ParsedInput; defaultStoreId: string; onClose: () => void; onAdded: () => void }) {
  const data = useData();
  const [name, setName] = useState(input.name);
  const [storeId, setStoreId] = useState(defaultStoreId);
  const sections = data.sectionsByStore.get(storeId) ?? [];
  const guess = useMemo(() => guessSection(name, storeId, sections, data.items, data.locations), [name, storeId, sections, data.items, data.locations]);
  const [picked, setPicked] = useState<string | null>(null);
  const sectionId = picked && sections.some((s) => s.id === picked) ? picked : guess;

  const add = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const item = createItem(trimmed, storeId, sections.length === 1 ? sections[0].id : sectionId);
    addToList(item.id, { qty: input.qty, note: input.note });
    const where = sections.length > 1 ? sections.find((s) => s.id === sectionId)?.name : data.storeById.get(storeId)?.name;
    showToast(`Added ${trimmed}${where ? ` · ${where}` : ''}`);
    onAdded();
  };

  return (
    <Sheet title="New item" hint="Where do you find it? You only pick this once." onClose={onClose}>
      <div className="sheet-form">
        <label className="field">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      <div className="chips" role="radiogroup" aria-label="Store">
        {data.stores.map((s) => (
          <button key={s.id} className={`chip ${s.id === storeId ? 'on' : ''}`} role="radio" aria-checked={s.id === storeId} onClick={() => setStoreId(s.id)}>
            {s.name}
          </button>
        ))}
      </div>
      {sections.length > 1 &&
        sections.map((s) => (
          <button key={s.id} className={`sheet-btn ${s.id === sectionId ? 'selected' : ''}`} onClick={() => setPicked(s.id)} role="radio" aria-checked={s.id === sectionId}>
            <span className="grow">{s.name}</span>
            {s.id === guess && <span className="tag">Best guess</span>}
          </button>
        ))}
      <div className="actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={add}>
          {sections.length > 1 && !sectionId ? 'Add without an aisle' : 'Add to list'}
        </button>
      </div>
    </Sheet>
  );
}
