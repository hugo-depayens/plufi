import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Spring, SPRING, project, rubberband } from '../lib/spring.js';
import { pan } from '../lib/gesture.js';
import { haptic } from '../lib/telegram.js';
import { shiftMonth, ymOf } from '../lib/format.js';

/**
 * Swipe horizontally to move between months. The content follows the finger,
 * resists past the current month, and when thrown far enough slides out while
 * the next month slides in from the opposite side (symmetric paths).
 */
export function MonthSwiper({ month, onChange, children, class: cls }) {
  const root = useRef(null);
  const inner = useRef(null);
  const spring = useRef(null);
  const st = useRef({ month, onChange });
  st.current = { month, onChange };

  useLayoutEffect(() => {
    spring.current = new Spring(0, (x) => {
      if (!inner.current) return;
      const w = root.current.offsetWidth || 1;
      inner.current.style.transform = x ? `translate3d(${x}px,0,0)` : '';
      inner.current.style.opacity = String(1 - Math.min(0.6, Math.abs(x) / w));
    }, { restDelta: 0.3 });
    return () => spring.current.stop();
  }, []);

  useEffect(() => {
    let start = 0;
    const current = ymOf(new Date());
    return pan(root.current, {
      axis: 'x',
      onStart: () => {
        start = spring.current.value;
        spring.current.stop();
      },
      onMove: ({ dx }) => {
        let x = start + dx;
        const w = root.current.offsetWidth;
        // Nothing to the right of the current month: resist.
        if (x < 0 && st.current.month >= current) x = rubberband(x, w, 0.35);
        spring.current.set(x);
      },
      onEnd: ({ vx }) => {
        const w = root.current.offsetWidth;
        const x = spring.current.value;
        const end = x + project(vx, 0.995);
        const dir = end > w * 0.35 ? -1 : end < -w * 0.35 && st.current.month < current ? 1 : 0;
        if (!dir) {
          spring.current.to(0, { ...SPRING.default, velocity: vx });
          return;
        }
        haptic.select();
        // Leave along the swipe direction, come back from the other side.
        spring.current.to(dir * -w * 0.6, { ...SPRING.snappy, velocity: vx }).then(() => {
          st.current.onChange(shiftMonth(st.current.month, dir));
          spring.current.set(dir * w * 0.6);
          spring.current.to(0, SPRING.flick);
        });
      },
    });
  }, []);

  return (
    <div class={`month-swiper ${cls || ''}`} ref={root}>
      <div class="month-swiper-inner" ref={inner}>
        {children}
      </div>
    </div>
  );
}
