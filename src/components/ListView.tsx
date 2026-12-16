// This week's list for one store: meals at the top, then aisles in walking
// order, then what's already in the cart. In store mode, rows can be swiped:
// right to check off, left for "Not here".

import { useRef, useState, type PointerEvent } from 'react';
import type { Entry } from '../../shared/model.ts';
import { finishTrip, setChecked, toggleEntry } from '../lib/actions.ts';
import { isGuessed, storeList, useData, type Data, type EntryView } from '../lib/data.ts';
import { ChevronIcon, CheckIcon, MoreIcon } from './Icons.tsx';
import { EntrySheet, type EntrySheetStart } from './EntrySheet.tsx';
import { MealsBlock } from './MealsBlock.tsx';
import { Sheet } from './Sheet.tsx';
import { showToast } from './Toast.tsx';

export function ListView({ storeId, storeMode }: { storeId: string; storeMode: boolean }) {
  const data = useData();
  const [menu, setMenu] = useState<{ entry: Entry; start: EntrySheetStart } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);

  const store = data.storeById.get(storeId);
  const list = storeList(data, storeId);
  const showAisles = (data.sectionsByStore.get(storeId)?.length ?? 0) > 1;
  const remaining = list.unplaced.length + list.groups.reduce((n, g) => n + g.entries.length, 0);
  const checkedTotal = data.entries.filter((e) => e.checkedAt).length;

  const toggle = (view: EntryView) => {
    const wasChecked = !!view.entry.checkedAt;
    toggleEntry(view.entry);
    if (!wasChecked) {
      showToast(`${view.item.name} is in the cart`, { label: 'Undo', run: () => setChecked(view.entry, false) });
    }
  };

  const row = (view: EntryView, opts: { done?: boolean; start?: EntrySheetStart } = {}) => (
    <EntryRow
      key={view.entry.id}
      data={data}
      view={view}
      done={opts.done}
      swipe={storeMode}
      onToggle={() => toggle(view)}
      onMore={() => setMenu({ entry: view.entry, start: opts.start ?? 'menu' })}
      onNotHere={() => setMenu({ entry: view.entry, start: 'store' })}
    />
  );

  return (
    <div className={`list ${storeMode ? 'store-mode' : ''}`}>
      <MealsBlock storeMode={storeMode} />

      {list.unplaced.length > 0 && (
        <>
          <div className="section-title warn">
            <span className="grow">Needs an aisle</span>
          </div>
          {list.unplaced.map((view) => row(view, { start: 'aisle' }))}
        </>
      )}

      {list.groups.map(({ section, entries }) => (
        <section key={section.id} aria-label={section.name}>
          {showAisles ? <div className="section-title">{section.name}</div> : <div style={{ height: 8 }} />}
          {entries.map((view) => row(view))}
        </section>
      ))}

      {remaining === 0 && (
        <div className="empty">
          <svg className="empty-art" viewBox="0 0 160 96" aria-hidden="true">
            <circle className="disc" cx="124" cy="24" r="14" />
            <rect className="step" x="8" y="72" width="144" height="24" rx="4" />
            <rect className="step-2" x="32" y="48" width="96" height="24" rx="4" />
            <rect className="step" x="56" y="24" width="48" height="24" rx="4" />
          </svg>
          {list.checked.length > 0 ? (
            <>
              <strong>All done at {store?.name}</strong>
              Everything on this list is in the cart.
            </>
          ) : (
            <>
              <strong>Nothing on the list for {store?.name}</strong>
              Add something with the box below.
            </>
          )}
        </div>
      )}

      {list.checked.length > 0 && (
        <>
          <button className="cart-toggle" onClick={() => setCartOpen(!cartOpen)} aria-expanded={cartOpen}>
            <span className="grow">In the cart ({list.checked.length})</span>
            <ChevronIcon open={cartOpen} />
          </button>
          {cartOpen && list.checked.map((view) => row(view, { done: true }))}
        </>
      )}

      {storeMode && remaining > 0 && <p className="swipe-tip">Swipe right to check off, left if it’s not here.</p>}

      {checkedTotal > 0 && (
        <button className="finish" onClick={() => setConfirmFinish(true)}>
          Finish trip
        </button>
      )}

      {menu && <EntrySheet entry={menu.entry} start={menu.start} onClose={() => setMenu(null)} />}

      {confirmFinish && (
        <FinishSheet checked={checkedTotal} remaining={data.entries.length - checkedTotal} onClose={() => setConfirmFinish(false)} />
      )}
    </div>
  );
}

const SWIPE_DISTANCE = 90;

function EntryRow(props: {
  data: Data;
  view: EntryView;
  done?: boolean;
  swipe: boolean;
  onToggle: () => void;
  onMore: () => void;
  onNotHere: () => void;
}) {
  const { data, view, done = false, swipe, onToggle, onMore, onNotHere } = props;
  const { entry, item } = view;
  const [dx, setDx] = useState(0);
  const drag = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const swiped = useRef(false);

  const qty = entry.qty ? (/^\d+$/.test(entry.qty) ? `×${entry.qty}` : entry.qty) : '';
  const meals = (entry.mealIds ?? []).map((id) => data.mealById.get(id)?.name).filter(Boolean);
  const sub = [entry.note, meals.length ? `for ${meals.join(', ')}` : null, done && entry.checkedBy ? `got it: ${entry.checkedBy}` : null]
    .filter(Boolean)
    .join(' · ');
  const guess = !done && isGuessed(data, item.id, entry.storeId);

  const onPointerDown = (e: PointerEvent) => {
    if (!swipe || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag.current = { x: e.clientX, y: e.clientY, active: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    if (!d.active) {
      if (Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.5) {
        d.active = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } else if (Math.abs(my) > 12) {
        drag.current = null;
        return;
      } else return;
    }
    // Only check-off goes right on checked rows; "Not here" makes no sense for them.
    setDx(done ? Math.max(0, mx) : mx);
  };
  const onPointerEnd = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.active) return;
    // Swallow the click that may follow the drag, but only briefly.
    swiped.current = true;
    setTimeout(() => (swiped.current = false), 350);
    if (dx > SWIPE_DISTANCE) onToggle();
    else if (dx < -SWIPE_DISTANCE) onNotHere();
    setDx(0);
  };
  const guardClick = (fn: () => void) => () => {
    if (swiped.current) {
      swiped.current = false;
      return;
    }
    fn();
  };

  return (
    <div
      className={`row ${done ? 'done' : ''} ${swipe ? 'swipeable' : ''} ${dx ? 'dragging' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      {dx !== 0 && (
        <div className={`swipe-hint ${dx > 0 ? 'right' : 'left'} ${Math.abs(dx) > SWIPE_DISTANCE ? 'armed' : ''}`} aria-hidden="true">
          {dx > 0 ? (done ? 'Put back' : 'Got it') : 'Not here'}
        </div>
      )}
      <div className="row-slide" style={dx ? { transform: `translateX(${dx}px)` } : undefined}>
        <button className="row-main" onClick={guardClick(onToggle)} aria-pressed={done}>
          <span className={`box round ${done ? 'on' : ''}`}>{done && <CheckIcon />}</span>
          <span className="row-text">
            <span className="row-name">{item.name}</span>
            {qty && <span className="qty">{qty}</span>}
            {guess && <span className="tag warn guess">Guess</span>}
            {sub && <div className="row-sub">{sub}</div>}
          </span>
        </button>
        <button className="icon-btn" aria-label={`Options for ${item.name}`} onClick={guardClick(onMore)}>
          <MoreIcon />
        </button>
      </div>
    </div>
  );
}

function FinishSheet({ checked, remaining, onClose }: { checked: number; remaining: number; onClose: () => void }) {
  const hint =
    `${checked} item${checked === 1 ? '' : 's'} in the cart go to history.` +
    (remaining > 0 ? ` ${remaining} you didn't get stay on the list for next time.` : '') +
    ' This week’s meals stay at the top.';
  return (
    <Sheet title="Finish this trip?" hint={hint} onClose={onClose}>
      <div className="actions">
        <button className="btn" onClick={onClose}>Not yet</button>
        <button
          className="btn primary"
          onClick={() => {
            finishTrip();
            showToast('Trip finished. Fresh list started.');
            onClose();
          }}
        >
          Finish trip
        </button>
      </div>
    </Sheet>
  );
}
