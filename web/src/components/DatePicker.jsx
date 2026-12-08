import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { openSheet } from '../lib/store.js';
import { t, tl, locale } from '../lib/i18n.js';
import { haptic } from '../lib/telegram.js';
import { dayKey } from '../lib/format.js';
import { Spring, SPRING, project, rubberband } from '../lib/spring.js';
import { pan } from '../lib/gesture.js';
import { Icon } from './Icon.jsx';

// Months are counted as one integer (year * 12 + month0) so stepping and
// comparing them is plain arithmetic.
const monthIndex = (key) => {
  const [y, m] = key.split('-').map(Number);
  return y * 12 + m - 1;
};

/**
 * Pick a day in the app's own calendar sheet, stacked over the current sheet.
 * Telegram's iOS webview does not reliably open the native date picker, so
 * nothing here relies on <input type="date">.
 *
 * value, min, max: 'YYYY-MM-DD' (min / max optional, inclusive).
 * Resolves with the picked 'YYYY-MM-DD', or undefined when dismissed.
 */
export function pickDate({ value, min, max } = {}) {
  // A focused text field would keep the system keyboard over the calendar.
  document.activeElement?.blur?.();
  return openSheet(DatePickerSheet, { value, min, max });
}

function DatePickerSheet({ value, min, max, close }) {
  const today = dayKey(new Date());
  const todayM = monthIndex(today);
  const minM = min ? monthIndex(min) : -Infinity;
  const maxM = max ? monthIndex(max) : Infinity;
  const start = Math.min(maxM, Math.max(minM, monthIndex(value || today)));

  // `month` is what the title shows and the grid is centred on. While a swipe
  // re-centres faster than Preact renders, `logical` runs ahead of `rendered`.
  const [month, setMonth] = useState(start);
  const st = useRef({ logical: start, rendered: start, w: 1 });
  const view = useRef(null);
  const track = useRef(null);
  const spring = useRef(null);

  const apply = (x) => {
    const s = st.current;
    if (track.current) track.current.style.transform = `translate3d(${x - (s.logical - s.rendered) * s.w}px,0,0)`;
  };

  useLayoutEffect(() => {
    st.current.w = view.current.offsetWidth || 1;
    spring.current = new Spring(0, apply, { restDelta: 0.3 });
    const ro = new ResizeObserver(() => {
      st.current.w = view.current?.offsetWidth || 1;
      apply(spring.current.value);
    });
    ro.observe(view.current);
    return () => {
      ro.disconnect();
      spring.current.stop();
    };
  }, []);

  // The panels now sit around the new month: drop the interim offset.
  useLayoutEffect(() => {
    st.current.rendered = month;
    apply(spring.current.value);
  }, [month]);

  const canPrev = (m) => m - 1 >= minM;
  const canNext = (m) => m + 1 <= maxM;

  /** Make `m` the shown month; the content keeps its place on screen (x is relative to it). */
  const shift = (dir) => {
    const s = st.current;
    s.logical += dir;
    setMonth(s.logical);
    haptic.select();
  };

  /** Prev / next buttons: slide over from where the track is right now (interruptible). */
  const step = (dir) => {
    const s = st.current;
    if (dir < 0 ? !canPrev(s.logical) : !canNext(s.logical)) return;
    const x = spring.current.value + dir * s.w;
    shift(dir);
    // Rapid taps: never let the track run past the panels that exist.
    spring.current.set(Math.max(-s.w, Math.min(s.w, x)), spring.current.velocity);
    spring.current.to(0, SPRING.default);
  };

  const goToday = () => {
    const s = st.current;
    if (s.logical === todayM) return;
    const dir = todayM > s.logical ? 1 : -1;
    s.logical = todayM;
    setMonth(todayM);
    haptic.select();
    spring.current.set(dir * s.w);
    spring.current.to(0, SPRING.default);
  };

  // Horizontal swipe between months. The track follows the finger, re-centres
  // each time a neighbour month passes the middle, and resists past min / max.
  useEffect(() => {
    let base = 0;
    let from = 0;
    return pan(view.current, {
      axis: 'x',
      onStart: () => {
        spring.current.stop();
        base = spring.current.value;
        from = st.current.logical;
      },
      onMove: ({ dx }) => {
        const s = st.current;
        let x = base + dx;
        if (x < -s.w / 2 && canNext(s.logical)) {
          shift(1);
          base += s.w;
          x += s.w;
        } else if (x > s.w / 2 && canPrev(s.logical)) {
          shift(-1);
          base -= s.w;
          x -= s.w;
        }
        if (x < 0 && !canNext(s.logical)) x = rubberband(x, s.w, 0.35);
        if (x > 0 && !canPrev(s.logical)) x = rubberband(x, s.w, 0.35);
        spring.current.set(x);
      },
      onEnd: ({ vx, cancelled }) => {
        const s = st.current;
        let x = spring.current.value;
        const end = x + (cancelled ? 0 : project(vx, 0.995));
        // One swipe moves one month at most, however hard it is thrown.
        if (end < -s.w * 0.3 && canNext(s.logical) && s.logical <= from) {
          shift(1);
          x += s.w;
        } else if (end > s.w * 0.3 && canPrev(s.logical) && s.logical >= from) {
          shift(-1);
          x -= s.w;
        }
        spring.current.set(x, spring.current.velocity);
        spring.current.to(0, { ...SPRING.default, velocity: cancelled ? 0 : vx });
      },
    });
  }, []);

  const choose = (key) => {
    haptic.select();
    close(key);
  };

  const y = Math.floor(month / 12);
  const m0 = month % 12;
  const off = month !== todayM;

  return (
    <div class="date-sheet">
      <div class="cal-head">
        <button class="cal-title" onClick={goToday} disabled={!off} aria-label={off ? t('to_today') : undefined}>
          <span class="cal-month" key={month}>{tl('months')[m0]}</span>
          <span class="cal-year num">{y}</span>
        </button>
        <div class="cal-actions">
          {off && (
            <button class="chip cal-today" onClick={goToday}>
              {t('today')}
            </button>
          )}
          <button class="cal-nav" onClick={() => step(-1)} disabled={!canPrev(month)} aria-label={t('prev_month')}>
            <Icon name="chevronLeft" size={22} stroke={2.4} />
          </button>
          <button class="cal-nav" onClick={() => step(1)} disabled={!canNext(month)} aria-label={t('next_month')}>
            <Icon name="chevronRight" size={22} stroke={2.4} />
          </button>
        </div>
      </div>
      <div class="cal-weekdays" aria-hidden="true">
        {tl('weekdays_short').map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div class="cal-view" ref={view}>
        <div class="cal-track" ref={track}>
          {[month - 1, month, month + 1].map((mm, i) => (
            <MonthGrid
              key={mm}
              month={mm}
              pos={i - 1}
              today={today}
              value={value}
              min={min}
              max={max}
              onPick={choose}
              hidden={i !== 1}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function MonthGrid({ month, pos, today, value, min, max, onPick, hidden }) {
  const y = Math.floor(month / 12);
  const m0 = month % 12;
  const lead = (new Date(y, m0, 1).getDay() + 6) % 7; // weeks start on Monday
  const days = new Date(y, m0 + 1, 0).getDate();
  const prefix = `${y}-${String(m0 + 1).padStart(2, '0')}-`;
  const label = new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'long', year: 'numeric' });
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = i - lead + 1;
    if (d < 1 || d > days) {
      cells.push(<span key={i} class="cal-cell" />);
      continue;
    }
    const key = prefix + String(d).padStart(2, '0');
    const off = (min && key < min) || (max && key > max);
    const cls = `cal-day${key === value ? ' selected' : ''}${key === today ? ' today' : ''}`;
    cells.push(
      <span key={i} class="cal-cell">
        <button
          class={cls}
          disabled={off}
          aria-label={label.format(new Date(y, m0, d))}
          aria-pressed={key === value}
          aria-current={key === today ? 'date' : undefined}
          onClick={() => onPick(key)}
        >
          {d}
        </button>
      </span>
    );
  }
  return (
    <div class="cal-grid num" style={{ left: `${pos * 100}%` }} inert={hidden} aria-hidden={hidden ? 'true' : undefined}>
      {cells}
    </div>
  );
}
