import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Spring } from '../lib/spring.js';
import { pan } from '../lib/gesture.js';
import { haptic } from '../lib/telegram.js';

/**
 * iOS segmented control. The thumb springs between segments and can be
 * dragged directly; it lands on the segment nearest to where it was thrown.
 */
export function Segmented({ options, value, onChange, class: cls }) {
  const root = useRef(null);
  const thumb = useRef(null);
  const spring = useRef(null);
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  const n = options.length;
  const state = useRef({ idx, onChange, options });
  state.current = { idx, onChange, options };

  const width = () => (root.current ? (root.current.clientWidth - 4) / n : 0);

  useLayoutEffect(() => {
    spring.current = new Spring(idx, (v) => {
      if (thumb.current) thumb.current.style.transform = `translateX(${v * 100}%)`;
    });
    spring.current.set(idx);
    return () => spring.current.stop();
  }, []);

  useEffect(() => {
    spring.current.to(idx, { damping: 0.82, response: 0.34 });
  }, [idx]);

  useEffect(() => {
    let start = 0;
    let last = idx;
    return pan(root.current, {
      axis: 'x',
      canStart: ({ startX }) => {
        // Only drag when the press began on the thumb itself (like iOS).
        const r = thumb.current.getBoundingClientRect();
        return startX >= r.left && startX <= r.right;
      },
      onStart: () => {
        start = spring.current.value;
        last = state.current.idx;
        thumb.current.classList.add('lifted');
      },
      onMove: ({ dx }) => {
        const v = Math.min(n - 1, Math.max(0, start + dx / width()));
        spring.current.set(v);
        const near = Math.round(v);
        if (near !== last) {
          last = near;
          haptic.select();
        }
      },
      onEnd: () => {
        thumb.current.classList.remove('lifted');
        const near = Math.round(spring.current.value);
        spring.current.to(near, { damping: 0.82, response: 0.34 });
        const o = state.current.options[near];
        if (o && near !== state.current.idx) state.current.onChange(o.value);
      },
    });
  }, [n]);

  return (
    <div class={`segmented ${cls || ''}`} ref={root} style={{ '--n': n }}>
      <div class="segmented-thumb" ref={thumb} />
      {options.map((o, i) => (
        <button
          key={o.value}
          class={`segmented-item ${i === idx ? 'active' : ''}`}
          onClick={() => {
            if (o.value !== value) {
              haptic.select();
              onChange(o.value);
            }
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
