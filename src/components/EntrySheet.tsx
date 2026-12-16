// The "⋯" menu for an item on the list: edit, move to another aisle, buy at
// another store, rename, or remove.

import { useState } from 'react';
import type { Entry } from '../../shared/model.ts';
import { moveEntryToStore, removeEntry, renameItem, setItemSection, updateEntry } from '../lib/actions.ts';
import { sectionFor, useData } from '../lib/data.ts';
import { Sheet } from './Sheet.tsx';
import { showToast } from './Toast.tsx';

type Step = { kind: 'menu' } | { kind: 'aisle'; storeId: string } | { kind: 'store' } | { kind: 'scope'; storeId: string } | { kind: 'edit' } | { kind: 'rename' };

export type EntrySheetStart = 'menu' | 'aisle' | 'store';

export function EntrySheet({ entry, start = 'menu', onClose }: { entry: Entry; start?: EntrySheetStart; onClose: () => void }) {
  const data = useData();
  const item = data.itemById.get(entry.itemId);
  const [step, setStep] = useState<Step>(
    start === 'aisle' ? { kind: 'aisle', storeId: entry.storeId } : start === 'store' ? { kind: 'store' } : { kind: 'menu' },
  );
  const [qty, setQty] = useState(entry.qty ?? '');
  const [note, setNote] = useState(entry.note ?? '');
  const [name, setName] = useState(item?.name ?? '');
  if (!item) return null;

  const store = data.storeById.get(entry.storeId);
  const section = sectionFor(data, item.id, entry.storeId);
  const hasAisles = (data.sectionsByStore.get(entry.storeId)?.length ?? 0) > 1;

  if (step.kind === 'aisle') {
    const sections = data.sectionsByStore.get(step.storeId) ?? [];
    const current = sectionFor(data, item.id, step.storeId);
    const storeName = data.storeById.get(step.storeId)?.name;
    return (
      <Sheet title={`Where is ${item.name}?`} hint={`Pick the aisle at ${storeName}. It'll go there every time from now on.`} onClose={onClose}>
        {sections.map((s) => (
          <button
            key={s.id}
            className={`sheet-btn ${s.id === current?.id ? 'selected' : ''}`}
            onClick={() => {
              setItemSection(item.id, step.storeId, s.id);
              showToast(`${item.name} now lives in ${s.name}`);
              onClose();
            }}
          >
            <span className="grow">{s.name}</span>
            {s.id === current?.id && <span className="sub">Current</span>}
          </button>
        ))}
      </Sheet>
    );
  }

  if (step.kind === 'store') {
    return (
      <Sheet title={`${item.name}: buy it at…`} hint={start === 'store' ? 'Not here today? Pick where to get it instead.' : undefined} onClose={onClose}>
        {data.stores
          .filter((s) => s.id !== entry.storeId)
          .map((s) => (
            <button key={s.id} className="sheet-btn" onClick={() => setStep({ kind: 'scope', storeId: s.id })}>
              <span className="grow">{s.name}</span>
            </button>
          ))}
      </Sheet>
    );
  }

  if (step.kind === 'scope') {
    const target = data.storeById.get(step.storeId)!;
    const choose = (always: boolean) => {
      const undo = moveEntryToStore(entry, step.storeId, always);
      const targetSections = data.sectionsByStore.get(step.storeId) ?? [];
      if (targetSections.length > 1 && !sectionFor(data, item.id, step.storeId)) {
        setStep({ kind: 'aisle', storeId: step.storeId });
        return;
      }
      showToast(`Moved ${item.name} to ${target.name}`, { label: 'Undo', run: undo });
      onClose();
    };
    return (
      <Sheet title={`Move ${item.name} to ${target.name}`} onClose={onClose}>
        <button className="sheet-btn" onClick={() => choose(false)}>
          <span className="grow">
            Just this trip
            <div className="sub">Out of stock or couldn't find it today</div>
          </span>
        </button>
        <button className="sheet-btn" onClick={() => choose(true)}>
          <span className="grow">
            Always buy it at {target.name}
            <div className="sub">{store?.name ?? 'This store'} doesn't carry it</div>
          </span>
        </button>
      </Sheet>
    );
  }

  if (step.kind === 'edit') {
    const save = () => {
      updateEntry(entry, { qty: qty.trim(), note: note.trim() });
      onClose();
    };
    return (
      <Sheet title={item.name} onClose={onClose}>
        <form className="sheet-form" onSubmit={(e) => (e.preventDefault(), save())}>
          <label className="field">
            Quantity
            <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="2" inputMode="text" autoFocus />
          </label>
          <label className="field">
            Note
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="for tacos" />
          </label>
        </form>
        <div className="actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save}>Save</button>
        </div>
      </Sheet>
    );
  }

  if (step.kind === 'rename') {
    const save = () => {
      renameItem(item, name);
      onClose();
    };
    return (
      <Sheet title="Rename item" hint="This changes the name everywhere, including future lists." onClose={onClose}>
        <form className="sheet-form" onSubmit={(e) => (e.preventDefault(), save())}>
          <label className="field">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
        </form>
        <div className="actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save}>Save</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={item.name} hint={[section && hasAisles ? section.name : null, store?.name].filter(Boolean).join(' · ')} onClose={onClose}>
      <button className="sheet-btn" onClick={() => setStep({ kind: 'edit' })}>
        <span className="grow">Edit quantity or note</span>
      </button>
      {hasAisles && (
        <button className="sheet-btn" onClick={() => setStep({ kind: 'aisle', storeId: entry.storeId })}>
          <span className="grow">Move to another aisle</span>
        </button>
      )}
      <button className="sheet-btn" onClick={() => setStep({ kind: 'store' })}>
        <span className="grow">Not here? Buy at another store</span>
      </button>
      <button className="sheet-btn" onClick={() => setStep({ kind: 'rename' })}>
        <span className="grow">Rename item</span>
      </button>
      <button
        className="sheet-btn danger"
        onClick={() => {
          const undo = removeEntry(entry);
          showToast(`Removed ${item.name}`, { label: 'Undo', run: undo });
          onClose();
        }}
      >
        <span className="grow">Remove from list</span>
      </button>
    </Sheet>
  );
}
