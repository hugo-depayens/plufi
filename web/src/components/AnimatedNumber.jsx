import { useEffect, useRef } from 'preact/hooks';
import { Spring } from '../lib/spring.js';
import { money } from '../lib/format.js';

/**
 * Money value that springs from its previous on-screen value to the new one.
 * Text is written straight to the DOM each frame — no re-renders.
 */
export function AnimatedMoney({ value, sign = false, kind, class: cls, whole = true, bare = false, from }) {
  const ref = useRef(null);
  const spring = useRef(null);

  const fmt = (v) => money(Math.round(v / 100) * 100, { sign, kind, whole, bare });

  useEffect(() => {
    if (!spring.current) {
      spring.current = new Spring(from ?? 0, (v) => {
        if (ref.current) ref.current.textContent = fmt(v);
      }, { damping: 1, response: 0.7, restDelta: 1 });
    }
    spring.current.to(value || 0);
  }, [value]);

  useEffect(() => () => spring.current?.stop(), []);

  return (
    <span ref={ref} class={`num ${cls || ''}`}>
      {fmt(spring.current ? spring.current.value : from ?? 0)}
    </span>
  );
}
