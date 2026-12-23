"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { FiX } from "react-icons/fi";

/** Native modal dialog: focus trapping, Escape and top-layer come from the browser. */
export default function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className="drawer" aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && (
        <div className="drawer-body">
          <header>
            <h2>{title}</h2>
            <button type="button" className="icon-btn" onClick={onClose} aria-label={`Close ${title}`}><FiX /></button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}
