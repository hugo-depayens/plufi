import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Spring } from '../lib/spring.js';
import { pan } from '../lib/gesture.js';
import { haptic } from '../lib/telegram.js';
import { money, shortDate } from '../lib/format.js';

const R = 78;
const C = 2 * Math.PI * R;
const GAP = 3; // px gap between segments along the ring

/**
 * Donut chart. Segments sweep in with a spring when the data set changes;
 * tapping a segment focuses it.
 */
export function Donut({ segments, dataKey, selected, onSelect, children }) {
  const paths = useRef([]);
  const spring = useRef(null);
  const total = segments.reduce((s, x) => s + x.value, 0);

  const draw = (p) => {
    let acc = 0;
    const multi = segments.length > 1;
    segments.forEach((seg, i) => {
      const el = paths.current[i];
      if (!el) return;
      const frac = total ? seg.value / total : 0;
      const len = Math.max(0, frac * C * p - (multi ? GAP : 0));
      el.setAttribute('stroke-dasharray', `${len} ${C}`);
      el.setAttribute('stroke-dashoffset', String(-acc * p));
      acc += frac * C;
    });
  };

  useLayoutEffect(() => {
    spring.current = new Spring(0, draw, { restDelta: 0.001 });
    return () => spring.current.stop();
  }, []);

  useLayoutEffect(() => {
    spring.current.onUpdate = draw;
    spring.current.set(0);
    spring.current.to(1, { damping: 1, response: 0.75 });
  }, [dataKey]);

  useLayoutEffect(() => {
    if (!spring.current.moving) draw(spring.current.value);
  });

  return (
    <div class="donut">
      <svg viewBox="0 0 200 200" class="donut-svg">
        <circle cx="100" cy="100" r={R} class="donut-track" />
        <g transform="rotate(-90 100 100)">
          {segments.map((seg, i) => (
            <circle
              key={seg.key}
              ref={(el) => (paths.current[i] = el)}
              cx="100"
              cy="100"
              r={R}
              class={`donut-seg ${selected != null ? (selected === seg.key ? 'focus' : 'dim') : ''}`}
              stroke={seg.color}
              stroke-dasharray={`0 ${C}`}
              onClick={(e) => {
                e.stopPropagation();
                haptic.select();
                onSelect?.(selected === seg.key ? null : seg.key);
              }}
            />
          ))}
        </g>
      </svg>
      <div class="donut-center">{children}</div>
    </div>
  );
}

/**
 * Daily bars. Drag across them to scrub (like Stocks): the value under the
 * finger shows up with a selection tick per bar.
 */
export function DayBars({ days, avg, dataKey, todayKey, value = (d) => d.expense, format = (d) => money(d.expense, { whole: true }) }) {
  const root = useRef(null);
  const [sel, setSel] = useState(null);
  const [shown, setShown] = useState(false);
  // One huge day (rent) would flatten every other bar: cap the scale and mark the outlier as clipped.
  const vals = days.map(value).sort((a, b) => b - a);
  const cap = Math.max((vals[1] || 0) * 1.2, (avg || 0) * 2.5, 1);
  const max = vals[0] > cap * 1.5 ? cap : Math.max(1, vals[0], avg || 0);

  useEffect(() => {
    setShown(false);
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(id);
  }, [dataKey]);

  useEffect(() => {
    const indexAt = (x) => {
      const r = root.current.getBoundingClientRect();
      return Math.max(0, Math.min(days.length - 1, Math.floor(((x - r.left) / r.width) * days.length)));
    };
    let last = -1;
    return pan(root.current, {
      axis: 'x',
      threshold: 4,
      onStart: ({ x }) => {
        last = indexAt(x);
        setSel(last);
        haptic.select();
      },
      onMove: ({ x }) => {
        const i = indexAt(x);
        if (i !== last) {
          last = i;
          setSel(i);
          haptic.select();
        }
      },
      onEnd: () => setTimeout(() => setSel(null), 900),
    });
  }, [days.length]);

  const d = sel != null ? days[sel] : null;
  return (
    <div class="bars-wrap">
      <div class={`bars-tip ${d ? 'show' : ''}`} style={{ '--x': sel != null ? (sel + 0.5) / days.length : 0.5 }}>
        {d && (
          <>
            <span class="bars-tip-date">{shortDate(d.day)}</span>
            <span class="bars-tip-val num">{format(d)}</span>
          </>
        )}
      </div>
      <div
        class={`bars ${shown ? 'shown' : ''} ${sel != null ? 'scrubbing' : ''}`}
        ref={root}
        onClick={(e) => {
          const r = root.current.getBoundingClientRect();
          const i = Math.floor(((e.clientX - r.left) / r.width) * days.length);
          haptic.select();
          setSel(sel === i ? null : i);
        }}
      >
        {avg > 0 && <div class="bars-avg" style={{ bottom: `${(avg / max) * 100}%` }} />}
        {days.map((day, i) => (
          <div
            key={day.day}
            class={`bar ${i === sel ? 'sel' : ''} ${value(day) > max ? 'clipped' : ''} ${todayKey && day.day > todayKey ? 'future' : ''} ${day.day === todayKey ? 'today' : ''}`}
            style={{ '--h': Math.min(1, value(day) / max), '--i': i }}
          >
            <span />
          </div>
        ))}
      </div>
    </div>
  );
}
