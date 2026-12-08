// Thin wrapper over Telegram.WebApp that degrades gracefully in a normal browser.

export const tg = window.Telegram?.WebApp;
export const inTelegram = !!tg?.initData;
export const initData = tg?.initData || '';
export const tgUser = tg?.initDataUnsafe?.user || null;

const atLeast = (v) => !!tg?.isVersionAtLeast?.(v);
const mobile = ['ios', 'android'].includes(tg?.platform);

function setInsets() {
  const root = document.documentElement.style;
  if (!inTelegram) return;
  const sa = tg.safeAreaInset || {};
  const ca = tg.contentSafeAreaInset || {};
  root.setProperty('--tg-top', `${(sa.top || 0) + (ca.top || 0)}px`);
  root.setProperty('--tg-bottom', `${(sa.bottom || 0) + (ca.bottom || 0)}px`);
  root.setProperty('--tg-left', `${sa.left || 0}px`);
  root.setProperty('--tg-right', `${sa.right || 0}px`);
}

/**
 * Sheets live in the visible part of the screen. Some keyboards shrink only the
 * visual viewport (the layout one stays full height, the keyboard covers its
 * bottom), so mirror it into --vv-top / --vv-height. Where the whole webview is
 * resized instead (Telegram iOS / Android) these simply equal the window. After
 * a resize, the focused field is brought back into view, together with what it
 * controls when it sits inside a [data-keep-in-view] block (search + results).
 */
let keyboardOpen = false;
const keyboardListeners = new Set();

/** Whether the system keyboard is on screen (the visible height dropped a lot). */
export const isKeyboardOpen = () => keyboardOpen;

/** Calls cb(open) whenever the system keyboard shows or hides. */
export function onKeyboard(cb) {
  keyboardListeners.add(cb);
  return () => keyboardListeners.delete(cb);
}

function trackViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement.style;
  // Full height for the current width: the keyboard is open when we are well below it.
  let full = vv.height;
  let width = vv.width;
  let frame = 0;
  const sync = () => {
    frame = 0;
    if (vv.width !== width) {
      width = vv.width; // rotation: start over
      full = vv.height;
    }
    full = Math.max(full, vv.height);
    root.setProperty('--vv-top', `${vv.offsetTop}px`);
    root.setProperty('--vv-height', `${vv.height}px`);
    const open = vv.height < full - 120;
    if (open !== keyboardOpen) {
      keyboardOpen = open;
      // Same frame as the new height, so the sheet moves once, not down and back up.
      keyboardListeners.forEach((cb) => cb(open));
    }
    // After the sheet has re-laid out for the keyboard (keypad gone, Done bar in).
    if (open) requestAnimationFrame(() => requestAnimationFrame(keepFocusedInView));
  };
  const schedule = () => frame || (frame = requestAnimationFrame(sync));
  sync();
  vv.addEventListener('scroll', schedule);
  vv.addEventListener('resize', schedule);
}

// Scroll only the sheet's own scroll areas: scrollIntoView would also pan the
// page itself on iOS, which jerks the whole sheet.
export function keepFocusedInView() {
  const field = document.activeElement;
  if (!field?.matches?.('input, textarea')) return;
  const block = field.closest('[data-keep-in-view]') || field;
  for (let box = block.parentElement; box && box !== document.body; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight + 1) continue;
    const { overflowY } = getComputedStyle(box);
    if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
    const outer = box.getBoundingClientRect();
    const inner = block.getBoundingClientRect();
    if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom;
    else if (inner.top < outer.top) box.scrollTop -= outer.top - inner.top;
    return;
  }
}

export function initTelegram() {
  trackViewport();
  if (!tg) return;
  tg.ready();
  if (!inTelegram) return;
  tg.expand();
  if (atLeast('7.7')) tg.disableVerticalSwipes();
  if (mobile && atLeast('8.0') && !tg.isFullscreen) {
    try { tg.requestFullscreen(); } catch {}
  }
  setInsets();
  tg.onEvent('safeAreaChanged', setInsets);
  tg.onEvent('contentSafeAreaChanged', setInsets);
  tg.onEvent('fullscreenChanged', setInsets);
  tg.onEvent('viewportChanged', setInsets);
  document.documentElement.classList.add('in-telegram', `tg-${tg.platform}`);
}

/** Color scheme Telegram (or the OS) prefers right now. */
export function systemScheme() {
  if (inTelegram && tg.colorScheme) return tg.colorScheme;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function onSchemeChange(cb) {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const h = () => cb(systemScheme());
  mq.addEventListener?.('change', h);
  tg?.onEvent?.('themeChanged', h);
  return () => {
    mq.removeEventListener?.('change', h);
    tg?.offEvent?.('themeChanged', h);
  };
}

export function setChromeColors(bg, bar) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = bg;
  if (!inTelegram) return;
  try {
    tg.setHeaderColor(bg);
    tg.setBackgroundColor(bg);
    if (atLeast('7.10')) tg.setBottomBarColor(bar || bg);
  } catch {}
}

// --- Haptics: fire on the same frame as the visual change they belong to. ---
const h = () => (inTelegram && atLeast('6.1') ? tg.HapticFeedback : null);
export const haptic = {
  tap: () => h()?.impactOccurred('light'),
  soft: () => h()?.impactOccurred('soft'),
  medium: () => h()?.impactOccurred('medium'),
  rigid: () => h()?.impactOccurred('rigid'),
  select: () => h()?.selectionChanged(),
  success: () => h()?.notificationOccurred('success'),
  warning: () => h()?.notificationOccurred('warning'),
  error: () => h()?.notificationOccurred('error'),
};

// --- Back button: a stack of handlers (sheets, pushed pages). ---
const backStack = [];
function syncBack() {
  if (!inTelegram || !atLeast('6.1')) return;
  if (backStack.length) tg.BackButton.show();
  else tg.BackButton.hide();
}
if (inTelegram && atLeast('6.1')) {
  tg.BackButton.onClick(() => backStack[backStack.length - 1]?.());
}
export function pushBack(handler) {
  backStack.push(handler);
  syncBack();
  return () => {
    const i = backStack.lastIndexOf(handler);
    if (i >= 0) backStack.splice(i, 1);
    syncBack();
  };
}

export function openLink(url) {
  if (inTelegram) tg.openLink(url);
  else window.open(url, '_blank', 'noopener');
}
