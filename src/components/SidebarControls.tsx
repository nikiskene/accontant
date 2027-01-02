import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type PointerEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

const storageKey = 'samly.sidebarWidth.v1';
const minimum = 68, maximum = 320, threshold = 160;
const snap = (width: number) => width < threshold ? minimum : Math.max(200, Math.min(maximum, Math.round(width)));
function savedWidth() {
  try { const value = Number(localStorage.getItem(storageKey)); return Number.isFinite(value) && value >= minimum ? snap(value) : 256; }
  catch { return 256; }
}

export function useSidebarControls() {
  const [width, setWidth] = useState(savedWidth);
  const [preview, setPreview] = useState<number | null>(null);
  const [pinned, setPinned] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const drag = useRef<{ id: number; x: number; width: number } | null>(null);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const update = () => { setPinned(media.matches); setPreview(null); drag.current = null; };
    const sync = (event: StorageEvent) => { if (event.key === storageKey && !drag.current) setWidth(savedWidth()); };
    media.addEventListener('change', update); window.addEventListener('storage', sync);
    return () => { media.removeEventListener('change', update); window.removeEventListener('storage', sync); };
  }, []);
  const commit = (next: number) => {
    const value = snap(next); setWidth(value); setPreview(null);
    try { localStorage.setItem(storageKey, String(value)); } catch { /* The current session still retains the choice. */ }
  };
  const effective = preview ?? width;
  return {
    width: pinned ? effective : 256, compact: pinned && effective < threshold, pinned, dragging: preview !== null,
    toggle: () => commit(effective < threshold ? 256 : minimum),
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (!pinned || (event.pointerType === 'mouse' && event.button !== 0)) return;
      event.preventDefault(); event.currentTarget.focus();
      drag.current = { id: event.pointerId, x: event.clientX, width }; event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (drag.current?.id !== event.pointerId) return;
      setPreview(Math.max(minimum, Math.min(maximum, drag.current.width + event.clientX - drag.current.x)));
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      if (drag.current?.id !== event.pointerId) return;
      const next = drag.current.width + event.clientX - drag.current.x; drag.current = null; commit(next);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    },
    onPointerCancel: () => { drag.current = null; setPreview(null); },
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape']; if (!keys.includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Escape') { drag.current = null; setPreview(null); return; }
      if (event.key === 'Home') commit(minimum);
      else if (event.key === 'End') commit(maximum);
      else if (event.key === 'ArrowLeft') commit(width <= 200 ? minimum : width - 24);
      else commit(width < threshold ? 200 : width + 24);
    },
  };
}

export function SidebarResizeHandle({ controls, label }: { controls: ReturnType<typeof useSidebarControls>; label: string }) {
  return <div role="separator" aria-label={label} aria-orientation="vertical" aria-valuemin={minimum} aria-valuemax={maximum} aria-valuenow={controls.width} tabIndex={0} title={label}
    onPointerDown={controls.onPointerDown} onPointerMove={controls.onPointerMove} onPointerUp={controls.onPointerUp} onPointerCancel={controls.onPointerCancel} onLostPointerCapture={controls.onPointerCancel} onKeyDown={controls.onKeyDown} onDoubleClick={controls.toggle}
    className="group absolute -right-3 bottom-0 top-0 z-10 hidden w-6 cursor-col-resize touch-none select-none items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 md:flex">
    <span className="h-12 w-1 rounded-full bg-gray-400/40 transition-colors group-hover:bg-blue-500 group-focus-visible:bg-blue-500" />
  </div>;
}

type HintButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { compact: boolean; hint: string };
export function SidebarHintButton({ compact, hint, children, onClick, ...props }: HintButtonProps) {
  const id = useId();
  const [tip, setTip] = useState<{ left: number; top: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(), closing = useRef<ReturnType<typeof setTimeout>>(), resetting = useRef<ReturnType<typeof setTimeout>>();
  const held = useRef(false), start = useRef<{ x: number; y: number } | null>(null);
  const clearHold = () => { clearTimeout(timer.current); start.current = null; };
  const show = (element: HTMLButtonElement) => {
    if (!compact) return;
    const box = element.getBoundingClientRect();
    setTip({ left: Math.min(box.right + 8, window.innerWidth - 180), top: Math.max(24, Math.min(window.innerHeight - 24, box.top + box.height / 2)) });
  };
  useEffect(() => { setTip(null); held.current = false; clearTimeout(timer.current); }, [compact]);
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(closing.current); clearTimeout(resetting.current); }, []);
  useEffect(() => {
    if (!tip) return;
    const hide = () => setTip(null);
    window.addEventListener('scroll', hide, true); window.addEventListener('resize', hide);
    return () => { window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, [tip]);
  return <>
    <button {...props} className={`${props.className || ''} select-none`} style={{ ...props.style, ...(compact ? { WebkitTouchCallout: 'none' } : {}) }} type={props.type || 'button'} aria-label={props['aria-label'] || hint} aria-describedby={tip ? id : undefined} title={compact ? undefined : hint}
      onPointerEnter={event => { if (event.pointerType !== 'touch') show(event.currentTarget); }}
      onPointerLeave={() => { clearHold(); setTip(null); }}
      onPointerDown={event => {
        held.current = false; clearTimeout(closing.current); clearTimeout(resetting.current);
        if (!compact || event.pointerType !== 'touch') return;
        const element = event.currentTarget; start.current = { x: event.clientX, y: event.clientY };
        timer.current = setTimeout(() => { held.current = true; show(element); }, 450);
      }}
      onPointerMove={event => { if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 12) { clearHold(); setTip(null); } }}
      onPointerUp={() => { clearHold(); if (held.current) { closing.current = setTimeout(() => setTip(null), 2000); resetting.current = setTimeout(() => { held.current = false; }, 250); } }}
      onPointerCancel={() => { clearHold(); held.current = false; setTip(null); }}
      onFocus={event => show(event.currentTarget)} onBlur={() => { clearHold(); setTip(null); }}
      onContextMenu={event => { if (compact) event.preventDefault(); }}
      onClick={event => { if (held.current) { held.current = false; event.preventDefault(); event.stopPropagation(); return; } setTip(null); onClick?.(event); }}>
      {children}
    </button>
    {tip && compact && createPortal(<div id={id} role="tooltip" style={{ left: tip.left, top: tip.top }} className="pointer-events-none fixed z-[70] max-w-56 -translate-y-1/2 rounded-lg bg-gray-900 px-3 py-2 text-xs font-medium text-white shadow-lg">{hint}</div>, document.body)}
  </>;
}
