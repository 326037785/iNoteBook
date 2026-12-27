import { useEffect, useRef, useState, type ReactNode } from "react";

const widthKey = "inotebook_sidebar_width";
const minWidth = 184;
const maxWidth = 360;

type Props = {
  children: ReactNode;
  drawer: boolean;
  open: boolean;
  onClose: () => void;
};

export function useDrawerLayout() {
  const [query] = useState(() => window.matchMedia("(max-width: 960px)"));
  const [drawer, setDrawer] = useState(query.matches);
  useEffect(() => {
    const update = () => setDrawer(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return drawer;
}

export default function WorkspaceSidebar({ children, drawer, open, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(() => {
    const stored = Number(localStorage.getItem(widthKey));
    return stored >= minWidth && stored <= maxWidth ? stored : null;
  });
  const drag = useRef<{ id: number; offset: number } | null>(null);

  useEffect(() => {
    drag.current = null;
    if (!drawer) return;
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [drawer, open]);

  useEffect(() => {
    if (width === null) localStorage.removeItem(widthKey);
    else localStorage.setItem(widthKey, String(width));
  }, [width]);

  useEffect(() => {
    const stop = () => { drag.current = null; };
    window.addEventListener("blur", stop);
    return () => window.removeEventListener("blur", stop);
  }, []);

  function resize(value: number) {
    setWidth(Math.max(minWidth, Math.min(maxWidth, Math.round(value))));
  }

  if (drawer) {
    return (
      <dialog ref={dialog} className="sidebar drawer" aria-label="Project navigation"
        onCancel={onClose} onClick={event => {
          if (event.clientX > event.currentTarget.getBoundingClientRect().right) onClose();
        }}>
        <button className="drawer-close" aria-label="Close navigation" onClick={onClose}>&times;</button>
        {children}
      </dialog>
    );
  }

  return (
    <>
      <aside ref={panel} className="sidebar" style={{ width: width ?? "clamp(184px, 18vw, 300px)" }}>
        {children}
      </aside>
      <div className="sidebar-handle" role="separator" tabIndex={0} aria-label="Sidebar width"
        aria-orientation="vertical" aria-valuemin={minWidth} aria-valuemax={maxWidth}
        aria-valuenow={width ?? Math.max(minWidth, Math.min(300, Math.round(innerWidth * 0.18)))}
        title="Drag to resize. Double-click to reset."
        onDoubleClick={() => setWidth(null)}
        onKeyDown={event => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            resize((panel.current?.offsetWidth ?? minWidth) + (event.key === "ArrowRight" ? 12 : -12));
          }
          if (event.key === "Enter") setWidth(null);
        }}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, offset: event.clientX - (panel.current?.offsetWidth ?? 0) };
        }}
        onPointerMove={event => {
          if (drag.current?.id !== event.pointerId) return;
          if (!(event.buttons & 1)) drag.current = null;
          else resize(event.clientX - drag.current.offset);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      />
    </>
  );
}
