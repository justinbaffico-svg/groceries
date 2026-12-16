import { useEffect, type ReactNode } from 'react';

/** A bottom sheet on phones, a centered dialog on wider screens. */
export function Sheet({ title, hint, onClose, children }: { title?: string; hint?: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        {title && <h2>{title}</h2>}
        {hint && <p className="hint">{hint}</p>}
        {children}
      </div>
    </div>
  );
}
