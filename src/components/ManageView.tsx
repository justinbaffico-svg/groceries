// Aisles and items: set the walking order, rename aisles, and move items
// between aisles or stores. Laid out for the laptop, works on the phone too.

import { useState } from 'react';
import type { Item, Section } from '../../shared/model.ts';
import { locationId } from '../../shared/model.ts';
import {
  addSection,
  addStore,
  createItem,
  deleteItem,
  deleteSection,
  moveSection,
  renameItem,
  renameSection,
  renameStore,
  setItemSection,
  setItemStore,
} from '../lib/actions.ts';
import { sectionFor, useData } from '../lib/data.ts';
import { findExact } from '../../shared/text.ts';
import { ChevronIcon, DownIcon, TrashIcon, UpIcon } from './Icons.tsx';
import { ListToggle } from './ItemPicker.tsx';
import { showToast } from './Toast.tsx';

export function ManageView({ storeId, onStoreChange, expandAll }: { storeId: string; onStoreChange: (id: string) => void; expandAll: boolean }) {
  const data = useData();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [newAisle, setNewAisle] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);

  const store = data.storeById.get(storeId);
  const sections = data.sectionsByStore.get(storeId) ?? [];
  const items = data.items.filter((i) => i.storeId === storeId);
  const bySection = new Map<string, Item[]>();
  const unplaced: Item[] = [];
  for (const item of items) {
    const section = sectionFor(data, item.id, storeId);
    if (!section) unplaced.push(item);
    else bySection.set(section.id, [...(bySection.get(section.id) ?? []), item]);
  }

  const isOpen = (id: string) => (expandAll ? !open.has(id) : open.has(id));
  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };

  return (
    <div className="manage">
      <h2>Aisles and items</h2>
      <p className="hint">Aisles are in walking order. Items you move here (or from the list) stay put next time.</p>

      <div className="chips" style={{ padding: '0 12px 4px' }}>
        {data.stores.map((s) => (
          <button key={s.id} className={`chip ${s.id === storeId ? 'on' : ''}`} onClick={() => onStoreChange(s.id)}>
            {s.name}
          </button>
        ))}
        <button
          className="chip"
          onClick={() => {
            const name = prompt('New store name');
            if (name?.trim()) addStore(name);
          }}
        >
          + Store
        </button>
        {store && (
          <button
            className="chip"
            onClick={() => {
              const name = prompt('Rename store', store.name);
              if (name?.trim()) renameStore(store.id, name);
            }}
          >
            Rename
          </button>
        )}
      </div>

      {unplaced.length > 0 && (
        <div className="card">
          <div className="card-head">
            <span className="name" style={{ color: 'var(--warn)' }}>No aisle yet</span>
            <span className="count">{unplaced.length}</span>
          </div>
          {unplaced.map((item) => (
            <ItemLine key={item.id} item={item} storeId={storeId} sections={sections} />
          ))}
        </div>
      )}

      {sections.map((section, index) => {
        const list = bySection.get(section.id) ?? [];
        const expanded = isOpen(section.id);
        return (
          <div className="card" key={section.id}>
            <div className="card-head">
              {renaming === section.id ? (
                <RenameAisle section={section} onDone={() => setRenaming(null)} />
              ) : (
                <button className="name" onClick={() => toggle(section.id)}>
                  {section.name}
                </button>
              )}
              <span className="count">{list.length}</span>
              <button className="icon-btn" aria-label={`Move ${section.name} earlier`} disabled={index === 0} onClick={() => moveSection(section, -1)} style={{ opacity: index === 0 ? 0.3 : 1 }}>
                <UpIcon />
              </button>
              <button className="icon-btn" aria-label={`Move ${section.name} later`} disabled={index === sections.length - 1} onClick={() => moveSection(section, 1)} style={{ opacity: index === sections.length - 1 ? 0.3 : 1 }}>
                <DownIcon />
              </button>
              <button className="icon-btn" aria-label={expanded ? 'Collapse' : 'Expand'} onClick={() => toggle(section.id)}>
                <ChevronIcon open={expanded} />
              </button>
            </div>
            {expanded && (
              <>
                {list.map((item) => (
                  <ItemLine key={item.id} item={item} storeId={storeId} sections={sections} />
                ))}
                <AddItemLine storeId={storeId} sectionId={section.id} />
                <div className="add-line">
                  <button style={{ background: 'none', padding: '6px 0' }} onClick={() => setRenaming(section.id)}>
                    Rename aisle
                  </button>
                  {list.length === 0 && sections.length > 1 && (
                    <button
                      style={{ background: 'none', color: 'var(--danger)', padding: '6px 0', marginLeft: 12 }}
                      onClick={() => {
                        if (confirm(`Delete the aisle “${section.name}”?`)) deleteSection(section);
                      }}
                    >
                      Delete aisle
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })}

      <form
        className="card add-line"
        style={{ borderTop: '1px solid var(--line)' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!newAisle.trim()) return;
          addSection(storeId, newAisle);
          setNewAisle('');
        }}
      >
        <input value={newAisle} onChange={(e) => setNewAisle(e.target.value)} placeholder="New aisle name" aria-label="New aisle name" />
        <button type="submit">Add aisle</button>
      </form>
    </div>
  );
}

function RenameAisle({ section, onDone }: { section: Section; onDone: () => void }) {
  const [value, setValue] = useState(section.name);
  const save = () => {
    renameSection(section, value);
    onDone();
  };
  return (
    <form style={{ flex: 1 }} onSubmit={(e) => (e.preventDefault(), save())}>
      <input className="inline-input" value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} autoFocus aria-label="Aisle name" />
    </form>
  );
}

function ItemLine({ item, storeId, sections }: { item: Item; storeId: string; sections: Section[] }) {
  const data = useData();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(item.name);
  const current = sectionFor(data, item.id, storeId);
  const guessed = data.locations.get(locationId(item.id, storeId))?.guessed;
  const otherStores = data.stores.filter((s) => s.id !== storeId);

  const onMove = (value: string) => {
    if (value.startsWith('store:')) {
      const target = data.storeById.get(value.slice(6))!;
      setItemStore(item, target.id);
      showToast(`${item.name} moved to ${target.name}`);
    } else if (value) {
      setItemSection(item.id, storeId, value);
    }
  };

  return (
    <div className="item-line">
      <ListToggle
        item={item}
        onToggled={(added, undo) =>
          added ? showToast(`Added ${item.name} to the list`) : showToast(`Took ${item.name} off the list`, undo && { label: 'Undo', run: undo })
        }
      />
      {editing ? (
        <form
          style={{ flex: 1 }}
          onSubmit={(e) => {
            e.preventDefault();
            renameItem(item, value);
            setEditing(false);
          }}
        >
          <input className="inline-input" value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => (renameItem(item, value), setEditing(false))} autoFocus aria-label="Item name" />
        </form>
      ) : (
        <button className="grow" onClick={() => (setValue(item.name), setEditing(true))} title="Rename">
          {item.name} {guessed && <span className="tag warn">Guess</span>}
        </button>
      )}
      <select value={current?.id ?? ''} onChange={(e) => onMove(e.target.value)} aria-label={`Aisle for ${item.name}`}>
        {!current && <option value="">Pick an aisle</option>}
        {sections.length > 1 && sections.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
        {sections.length === 1 && <option value={sections[0].id}>{data.storeById.get(storeId)?.name}</option>}
        {otherStores.length > 0 && (
          <optgroup label="Usually buy at">
            {otherStores.map((s) => (
              <option key={s.id} value={`store:${s.id}`}>
                {s.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <button
        className="icon-btn"
        aria-label={`Delete ${item.name}`}
        onClick={() => {
          if (confirm(`Delete “${item.name}” from your items? It also comes off this week’s list.`)) deleteItem(item);
        }}
      >
        <TrashIcon />
      </button>
    </div>
  );
}

function AddItemLine({ storeId, sectionId }: { storeId: string; sectionId: string }) {
  const data = useData();
  const [name, setName] = useState('');
  return (
    <form
      className="add-line"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        const existing = findExact(name, data.items);
        if (existing) {
          setItemSection(existing.id, storeId, sectionId);
          showToast(`${existing.name} already existed, so it moved here`);
        } else {
          createItem(name.trim(), storeId, sectionId);
        }
        setName('');
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add an item to this aisle" aria-label="New item name" />
      <button type="submit">Add</button>
    </form>
  );
}
