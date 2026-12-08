import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { sheets, removeSheet } from '../lib/store.js';
import { Spring, SPRING, project, rubberband, clamp } from '../lib/spring.js';
import { pan, isClaimed } from '../lib/gesture.js';
import { pushBack, haptic } from '../lib/telegram.js';

/** Renders the modal sheet stack. */
export function SheetHost() {
  const list = sheets.value;
  return (
    <>
      {list.map((s, i) => (
        <SheetFrame key={s.id} entry={s} depth={list.length - 1 - i} index={i} />
      ))}
    </>
  );
}

// The main shell recedes (scale + rounded corners) while a sheet is up, like iOS.
function setShellProgress(p) {
  const shell = document.getElementById('shell');
  const under = document.getElementById('under');
  if (!shell) return;
  p = clamp(p, 0, 1);
  if (p < 0.001) {
    shell.style.transform = '';
    shell.style.borderRadius = '';
    shell.style.filter = '';
    under.style.opacity = '0';
    return;
  }
  shell.style.transform = `translateY(${p * 10}px) scale(${1 - p * 0.07})`;
  shell.style.borderRadius = `${p * 14}px`;
  under.style.opacity = String(p);
}

function SheetFrame({ entry, depth, index }) {
  const { Component, props, id } = entry;
  const el = useRef(null);
  const scrim = useRef(null);
  const spring = useRef(null);
  const closing = useRef(false);
  const [, setTick] = useState(0);

  const height = () => el.current?.offsetHeight || window.innerHeight;

  const apply = (y) => {
    const h = height();
    const p = clamp(1 - y / h, 0, 1);
    if (el.current) el.current.style.transform = `translate3d(0, ${y}px, 0)`;
    if (scrim.current) scrim.current.style.opacity = String(p);
    if (index === 0) setShellProgress(p);
  };

  const close = (value, velocity = 0) => {
    if (closing.current) return;
    closing.current = true;
    el.current?.querySelector(':focus')?.blur?.();
    spring.current
      .to(height() + 40, { ...SPRING.sheet, damping: 1, velocity })
      .then(() => removeSheet(id, value));
  };

  useLayoutEffect(() => {
    spring.current = new Spring(height(), apply, { restDelta: 0.5 });
    apply(height());
    requestAnimationFrame(() => spring.current.to(0, SPRING.sheet));
    return () => {
      spring.current.stop();
      if (index === 0) setShellProgress(0);
    };
  }, []);

  useEffect(() => pushBack(() => close()), []);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && depth === 0 && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [depth]);

  // --- Drag to dismiss ---
  useEffect(() => {
    const node = el.current;
    let startY = 0;
    const dragTo = (dy) => {
      const y = startY + dy;
      spring.current.set(y < 0 ? rubberband(y, height(), 0.3) : y);
    };
    const release = (vy) => {
      const h = height();
      const end = spring.current.value + project(vy, 0.99);
      if (end > h * 0.45 || vy > 900) {
        haptic.soft();
        close(undefined, vy);
      } else {
        spring.current.to(0, { ...SPRING.sheet, velocity: vy });
      }
    };
    // Any scroller under the finger (they can nest) that is not at its top keeps the drag.
    const scrolled = (target) => {
      for (let sc = target.closest?.('.sheet-scroll'); sc; sc = sc.parentElement.closest('.sheet-scroll')) {
        if (sc.scrollTop > 0) return true;
      }
      return false;
    };

    // Mouse / pen: pointer events.
    let pointerType = 'mouse';
    const offPan = pan(node, {
      axis: 'y',
      onDown: (e) => (pointerType = e.pointerType),
      canStart: ({ dy, target }) => {
        if (pointerType === 'touch' || closing.current) return false;
        return dy > 0 && !scrolled(target);
      },
      onStart: () => {
        startY = spring.current.value;
        spring.current.stop();
      },
      onMove: ({ dy }) => dragTo(dy),
      onEnd: ({ vy }) => release(vy),
    });

    // Touch: touch events so we can stop native scrolling once we own the drag.
    let t = null;
    const ts = (e) => {
      if (e.touches.length !== 1 || closing.current) return (t = null);
      const p = e.touches[0];
      t = { x0: p.clientX, y0: p.clientY, decided: false, mine: false, target: e.target, hist: [] };
    };
    const tm = (e) => {
      if (!t) return;
      const p = e.touches[0];
      const dx = p.clientX - t.x0;
      const dy = p.clientY - t.y0;
      if (!t.decided) {
        if (isClaimed()) return (t = null);
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        t.decided = true;
        const fromField = e.target.closest?.('input, textarea, [data-no-pan]');
        t.mine = !fromField && Math.abs(dy) > Math.abs(dx) && dy > 0 && !scrolled(t.target);
        if (!t.mine) return;
        startY = spring.current.value;
        spring.current.stop();
        t.y0 = p.clientY;
      }
      if (!t.mine) return;
      if (e.cancelable) e.preventDefault();
      t.hist.push({ y: p.clientY, t: e.timeStamp });
      if (t.hist.length > 12) t.hist.shift();
      dragTo(p.clientY - t.y0);
    };
    const te = () => {
      if (!t?.mine) return (t = null);
      const h = t.hist;
      let vy = 0;
      if (h.length > 1) {
        const last = h[h.length - 1];
        let first = last;
        for (let i = h.length - 1; i >= 0 && last.t - h[i].t <= 90; i--) first = h[i];
        const dt = (last.t - first.t) / 1000;
        if (dt > 0) vy = (last.y - first.y) / dt;
      }
      t = null;
      release(vy);
    };
    node.addEventListener('touchstart', ts, { passive: true });
    node.addEventListener('touchmove', tm, { passive: false });
    node.addEventListener('touchend', te);
    node.addEventListener('touchcancel', te);
    return () => {
      offPan();
      node.removeEventListener('touchstart', ts);
      node.removeEventListener('touchmove', tm);
      node.removeEventListener('touchend', te);
      node.removeEventListener('touchcancel', te);
    };
  }, []);

  // Re-measure when content size changes (keeps the spring honest).
  useEffect(() => {
    const ro = new ResizeObserver(() => setTick((n) => n + 1));
    ro.observe(el.current);
    return () => ro.disconnect();
  }, []);

  return (
    <div class="sheet-layer" style={{ zIndex: 100 + index * 2 }}>
      <div class="sheet-scrim" ref={scrim} onClick={() => close()} />
      <div
        class={`sheet ${props.full ? 'sheet-full' : ''} ${depth > 0 ? 'sheet-behind' : ''}`}
        ref={el}
        role="dialog"
        aria-modal="true"
      >
        <div class="sheet-grabber" />
        <Component {...props} close={close} />
      </div>
    </div>
  );
}

/** Standard sheet header: Cancel · Title · Action. */
export function SheetHeader({ title, onCancel, cancelLabel, action, onAction, actionDisabled }) {
  return (
    <div class="sheet-header">
      <button class="sheet-header-btn left" onClick={onCancel}>
        {cancelLabel}
      </button>
      <div class="sheet-title">{title}</div>
      {action ? (
        <button class="sheet-header-btn right" disabled={actionDisabled} onClick={onAction}>
          {action}
        </button>
      ) : (
        <span class="sheet-header-btn right" />
      )}
    </div>
  );
}
