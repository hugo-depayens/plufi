import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { tab, tabPos, pages, popPage, openSheet } from '../lib/store.js';
import { Spring, SPRING, project, rubberband, clamp } from '../lib/spring.js';
import { pan } from '../lib/gesture.js';
import { haptic, pushBack } from '../lib/telegram.js';
import { Icon } from './Icon.jsx';
import { t } from '../lib/i18n.js';

const TABS = [
  { icon: 'home', label: 'home' },
  { icon: 'chart', label: 'stats' },
  { icon: 'debts', label: 'debts' },
  { icon: 'settings', label: 'settings' },
];

let pagerSpring = null;

/** Programmatic tab switch with the pager's spring. */
export function goTab(i) {
  if (!pagerSpring) return;
  if (tab.value === i) {
    // Re-tapping the active tab scrolls it to the top.
    document.querySelectorAll('.tab-page')[i]?.querySelector('.page-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  haptic.select();
  tab.value = i;
  pagerSpring.to(i, SPRING.default);
}

/**
 * Horizontal pager for the main tabs. Pages track the finger 1:1, rubber-band
 * at the ends, and a flick is projected forward to pick the next page.
 */
export function TabPager({ children }) {
  const root = useRef(null);
  const strip = useRef(null);

  useLayoutEffect(() => {
    const apply = (p) => {
      const w = root.current?.offsetWidth || 0;
      if (strip.current) strip.current.style.transform = `translate3d(${-p * w}px,0,0)`;
      tabPos.value = p;
    };
    pagerSpring = new Spring(tab.value, apply, { restDelta: 0.0005 });
    apply(tab.value);
    const onResize = () => apply(pagerSpring.value);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      pagerSpring.stop();
    };
  }, []);

  useEffect(() => {
    let start = 0;
    const n = TABS.length;
    return pan(root.current, {
      axis: 'x',
      canStart: () => pages.value.length === 0,
      onStart: () => {
        start = pagerSpring.value;
        pagerSpring.stop();
      },
      onMove: ({ dx }) => {
        const w = root.current.offsetWidth;
        let p = start - dx / w;
        if (p < 0) p = rubberband(p * w, w, 0.5) / w;
        if (p > n - 1) p = n - 1 + rubberband((p - (n - 1)) * w, w, 0.5) / w;
        pagerSpring.set(p);
      },
      onEnd: ({ vx }) => {
        const w = root.current.offsetWidth;
        const from = Math.round(start);
        const projected = pagerSpring.value - project(vx, 0.99) / w;
        const target = clamp(Math.round(clamp(projected, from - 1, from + 1)), 0, n - 1);
        if (target !== tab.value) haptic.select();
        tab.value = target;
        pagerSpring.to(target, { ...SPRING.default, velocity: -vx / w });
      },
    });
  }, []);

  return (
    <div class="pager" ref={root}>
      <div class="pager-strip" ref={strip}>
        {children.map((c, i) => (
          <section class="tab-page" key={i} aria-hidden={tab.value !== i}>
            {c}
          </section>
        ))}
      </div>
    </div>
  );
}

/** Floating glass tab bar; the selection pill follows the pager continuously. */
export function TabBar({ onAdd }) {
  const pill = useRef(null);
  const items = useRef([]);

  useEffect(
    () =>
      tabPos.subscribe((p) => {
        if (!pill.current) return;
        pill.current.style.transform = `translateX(${p * 100}%)`;
        items.current.forEach((el, i) => {
          if (!el) return;
          const a = clamp(1 - Math.abs(p - i), 0, 1);
          el.style.setProperty('--a', a.toFixed(3));
        });
      }),
    []
  );

  return (
    <nav class="tabbar-wrap">
      <div class="tabbar glass">
        <div class="tabbar-pill" ref={pill} />
        {TABS.map((tb, i) => (
          <button
            key={tb.icon}
            ref={(el) => (items.current[i] = el)}
            class="tabbar-item"
            onClick={() => goTab(i)}
            aria-label={t(tb.label)}
          >
            <Icon name={tb.icon} size={23} stroke={2} />
            <span class="tabbar-label">{t(tb.label)}</span>
          </button>
        ))}
      </div>
      <button class="fab glass pressable" onClick={onAdd} aria-label={t('add')}>
        <Icon name="plus" size={28} stroke={2.6} />
      </button>
    </nav>
  );
}

/** Scroll container with an iOS large title that hands over to a compact bar. */
export function ScrollPage({ title, subtitle, right, children, onScrollEl }) {
  const root = useRef(null);
  const scroller = useRef(null);
  useEffect(() => {
    const el = scroller.current;
    onScrollEl?.(el);
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = el.scrollTop;
        root.current.style.setProperty('--s', clamp((y - 24) / 24, 0, 1).toFixed(3));
        root.current.style.setProperty('--pull', Math.max(0, -y).toFixed(1));
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <div class="scroll-page" ref={root}>
      <header class="compact-bar">
        <div class="compact-title">{title}</div>
      </header>
      <div class="page-scroll" ref={scroller}>
        <div class="large-title-row">
          <div>
            {subtitle && <div class="large-subtitle">{subtitle}</div>}
            <h1 class="large-title">{title}</h1>
          </div>
          {right}
        </div>
        {children}
      </div>
    </div>
  );
}

/** Pushed pages (iOS navigation stack) with swipe-back from anywhere. */
export function PageStack() {
  return (
    <>
      {pages.value.map((p, i) => (
        <PushedPage key={p.id} entry={p} index={i} />
      ))}
    </>
  );
}

function PushedPage({ entry, index }) {
  const el = useRef(null);
  const shade = useRef(null);
  const spring = useRef(null);
  const closing = useRef(false);
  const w = () => el.current?.offsetWidth || window.innerWidth;

  const back = (velocity = 0) => {
    if (closing.current) return;
    closing.current = true;
    spring.current.to(w(), { ...SPRING.default, velocity }).then(() => popPage(entry.id));
  };

  useLayoutEffect(() => {
    spring.current = new Spring(w(), (x) => {
      if (!el.current) return;
      el.current.style.transform = `translate3d(${x}px,0,0)`;
      shade.current.style.opacity = String(clamp(1 - x / w(), 0, 1));
      const shell = document.querySelector('.pager');
      if (shell && index === 0) shell.style.transform = x < w() - 0.5 ? `translate3d(${-(1 - x / w()) * w() * 0.28}px,0,0)` : '';
    }, { restDelta: 0.3 });
    requestAnimationFrame(() => spring.current.to(0, SPRING.default));
    return () => {
      spring.current.stop();
      const shell = document.querySelector('.pager');
      if (shell && index === 0) shell.style.transform = '';
    };
  }, []);

  useEffect(() => pushBack(() => back()), []);

  useEffect(() => {
    let start = 0;
    return pan(el.current, {
      axis: 'x',
      canStart: ({ dx }) => dx > 0 && !closing.current,
      onStart: () => {
        start = spring.current.value;
        spring.current.stop();
      },
      onMove: ({ dx }) => spring.current.set(Math.max(0, start + dx)),
      onEnd: ({ vx }) => {
        const end = spring.current.value + project(vx, 0.995);
        if (end > w() * 0.5) {
          haptic.soft();
          back(vx);
        } else spring.current.to(0, { ...SPRING.default, velocity: vx });
      },
    });
  }, []);

  const { Component, props } = entry;
  return (
    <>
      <div class="push-shade" ref={shade} style={{ zIndex: 60 + index * 2 }} />
      <div class="pushed-page" ref={el} style={{ zIndex: 61 + index * 2 }}>
        <div class="pushed-nav">
          <button class="back-btn" onClick={() => back()}>
            <Icon name="chevronLeft" size={24} stroke={2.4} />
            <span>{props.backLabel || t('settings')}</span>
          </button>
        </div>
        <Component {...props} back={back} />
      </div>
    </>
  );
}

export { openSheet };
