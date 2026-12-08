// Pan recognizer with axis locking and nested-gesture arbitration.
//
// Every pan() listens from pointer-down. Once the finger moves past a small
// threshold the axis is decided; the innermost recognizer that accepts the
// axis/direction claims the pointer and all others drop out. Vertical scrolling
// is left to the browser via CSS `touch-action: pan-y` on horizontal areas.

let claimed = null;

export const isClaimed = () => claimed !== null;

function suppressNextClick() {
  const stop = (e) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 50);
}

/**
 * @param {HTMLElement} el
 * @param {{
 *   axis?: 'x'|'y'|'both',
 *   threshold?: number,
 *   canStart?: (i: {axis:string, dx:number, dy:number, x:number, y:number, startX:number, startY:number, target:EventTarget}) => boolean,
 *   onDown?: (e: PointerEvent) => void,
 *   onStart?: (i: object) => void,
 *   onMove?: (i: {dx:number, dy:number, vx:number, vy:number, x:number, y:number}) => void,
 *   onEnd?: (i: {dx:number, dy:number, vx:number, vy:number, cancelled:boolean}) => void,
 * }} opts
 */
export function pan(el, opts) {
  const threshold = opts.threshold ?? 8;
  const axisOpt = opts.axis ?? 'x';
  let s = null;
  const token = {};

  const velocity = () => {
    const h = s.hist;
    const last = h[h.length - 1];
    let first = last;
    for (let i = h.length - 1; i >= 0; i--) {
      if (last.t - h[i].t > 90) break;
      first = h[i];
    }
    const dt = (last.t - first.t) / 1000;
    if (dt <= 0) return { vx: 0, vy: 0 };
    return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt };
  };

  const cleanup = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    if (s?.locked && claimed === token) claimed = null;
    if (s?.locked) document.documentElement.classList.remove('is-dragging');
    s = null;
  };

  const info = (e) => {
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    return { dx, dy, x: e.clientX, y: e.clientY, ...velocity() };
  };

  function move(e) {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (!s.locked) {
      if (claimed) return cleanup();
      if (Math.hypot(dx, dy) < threshold) return;
      const axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      const ok =
        (axisOpt === 'both' || axis === axisOpt) &&
        (!opts.canStart ||
          opts.canStart({ axis, dx, dy, x: e.clientX, y: e.clientY, startX: s.x0, startY: s.y0, target: s.target }));
      if (!ok) return cleanup();
      s.locked = axis;
      claimed = token;
      document.documentElement.classList.add('is-dragging');
      try { el.setPointerCapture(e.pointerId); } catch {}
      s.hist.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
      opts.onStart?.({ axis, ...info(e) });
    }
    s.hist.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (s.hist.length > 20) s.hist.splice(0, s.hist.length - 20);
    if (e.cancelable) e.preventDefault();
    opts.onMove?.(info(e));
  }

  function up(e) {
    if (!s || e.pointerId !== s.id) return;
    if (s.locked) {
      s.hist.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
      const i = info(e);
      suppressNextClick();
      cleanup();
      opts.onEnd?.({ ...i, cancelled: false });
      return;
    }
    cleanup();
  }

  function cancel(e) {
    if (!s || e.pointerId !== s.id) return;
    const locked = s.locked;
    const i = locked ? info(e) : null;
    cleanup();
    if (locked) opts.onEnd?.({ ...i, vx: 0, vy: 0, cancelled: true });
  }

  function down(e) {
    if (e.button !== 0 || s || claimed) return;
    if (e.target.closest?.('input, textarea, select, [data-no-pan]')) return;
    s = { id: e.pointerId, x0: e.clientX, y0: e.clientY, target: e.target, locked: null, hist: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }] };
    opts.onDown?.(e);
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  }

  el.addEventListener('pointerdown', down);
  return () => {
    el.removeEventListener('pointerdown', down);
    cleanup();
  };
}
