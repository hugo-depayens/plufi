import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Spring, SPRING, project, rubberband } from '../lib/spring.js';
import { pan } from '../lib/gesture.js';
import { haptic } from '../lib/telegram.js';
import { openRow } from '../lib/store.js';
import { Icon } from './Icon.jsx';
import { t } from '../lib/i18n.js';

const OPEN = 84;

/**
 * Swipe left to reveal Delete; swipe all the way (or flick) to delete at once.
 * Content tracks the finger 1:1, the release inherits the finger's velocity.
 */
export function SwipeRow({ id, children, onDelete, onClick, class: cls }) {
  const wrap = useRef(null);
  const fg = useRef(null);
  const action = useRef(null);
  const spring = useRef(null);
  const armed = useRef(false);
  const gone = useRef(false);
  const cb = useRef({ onDelete, onClick });
  cb.current = { onDelete, onClick };

  const width = () => wrap.current?.offsetWidth || 360;

  const apply = (x) => {
    if (!fg.current) return;
    fg.current.style.transform = x ? `translate3d(${x}px,0,0)` : '';
    const w = Math.max(0, -x);
    action.current.style.width = `${w}px`;
    action.current.style.opacity = w > 4 ? '1' : '0';
    const p = Math.min(1, w / OPEN);
    action.current.style.setProperty('--p', p.toFixed(3));
  };

  const setArmed = (v) => {
    if (armed.current === v) return;
    armed.current = v;
    action.current.classList.toggle('armed', v);
    haptic.rigid();
  };

  const collapse = (velocity = 0) => {
    if (gone.current) return;
    gone.current = true;
    haptic.medium();
    action.current.classList.add('armed');
    spring.current.to(-width() - 20, { ...SPRING.snappy, velocity }).then(() => {
      const el = wrap.current;
      if (!el) return;
      el.style.height = `${el.offsetHeight}px`;
      el.offsetHeight; // reflow
      el.classList.add('collapsing');
      el.style.height = '0px';
      setTimeout(() => cb.current.onDelete?.(), 260);
    });
  };

  const close = () => spring.current?.to(0, SPRING.default);

  useLayoutEffect(() => {
    spring.current = new Spring(0, apply, { restDelta: 0.3 });
    return () => spring.current.stop();
  }, []);

  useEffect(
    () =>
      openRow.subscribe((v) => {
        if (v !== id && spring.current && spring.current.target !== 0 && !gone.current) close();
      }),
    [id]
  );

  useEffect(() => {
    let start = 0;
    return pan(wrap.current, {
      axis: 'x',
      canStart: ({ dx }) => !gone.current && (dx < 0 || spring.current.value < -1),
      onStart: () => {
        start = spring.current.value;
        spring.current.stop();
        openRow.value = id;
      },
      onMove: ({ dx }) => {
        let x = start + dx;
        if (x > 0) x = rubberband(x, 120, 0.4);
        spring.current.set(x);
        setArmed(x < -width() * 0.55);
      },
      onEnd: ({ vx }) => {
        const x = spring.current.value;
        const end = x + project(vx, 0.995);
        // Deleting needs a real full swipe (armed); a flick only reveals the button.
        if (armed.current && vx < 400) return collapse(Math.min(vx, 0));
        setArmed(false);
        if (end < -OPEN / 2) {
          spring.current.to(-OPEN, { ...SPRING.flick, velocity: vx });
        } else {
          spring.current.to(0, { ...SPRING.default, velocity: vx });
          if (openRow.value === id) openRow.value = null;
        }
      },
    });
  }, [id]);

  return (
    <div class={`swipe-row ${cls || ''}`} ref={wrap}>
      <button class="swipe-action" ref={action} onClick={() => collapse()} aria-label={t('delete')}>
        <span class="swipe-action-inner">
          <Icon name="trash" size={20} />
          <span class="swipe-action-label">{t('delete')}</span>
        </span>
      </button>
      <div
        class="swipe-fg"
        ref={fg}
        onClick={(e) => {
          if (spring.current.value < -1) {
            e.stopPropagation();
            close();
            openRow.value = null;
            return;
          }
          cb.current.onClick?.(e);
        }}
      >
        {children}
      </div>
    </div>
  );
}
