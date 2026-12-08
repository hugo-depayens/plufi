import { signal, computed } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { api } from './api.js';
import { lang } from './i18n.js';

export const user = signal(null);
export const appConfig = signal({ has_bot: false, currencies: ['RUB'], version: 'dev' });
export const categories = signal([]);
export const currency = computed(() => user.value?.currency || 'UZS');
export const secondCurrency = computed(() => user.value?.second_currency || 'USD');
/** CBU rates: { base: 'UZS', date, rates: { USD: { rate, diff } } } — sum per unit. */
export const rates = signal(null);

export async function loadRates() {
  try {
    const r = await api.get('/rates');
    if (r && Object.keys(r.rates || {}).length) rates.value = r;
  } catch {}
}

/** Convert minor units between currencies through the sum. null when no rate. */
export function convert(minor, from, to) {
  if (from === to) return minor;
  const per = (c) => (c === 'UZS' ? 1 : rates.value?.rates?.[c]?.rate);
  const a = per(from), b = per(to);
  if (!a || !b) return null;
  const v = (minor * a) / b;
  return to === 'UZS' ? Math.round(v / 100) * 100 : Math.round(v);
}
export const themePref = computed(() => user.value?.theme || 'system');

/** Bumped after every mutation; all live queries refetch. */
export const revision = signal(0);

const cache = new Map();
const inflight = new Map();

function load(key, fetcher) {
  if (inflight.has(key)) return inflight.get(key);
  const p = fetcher()
    .then((d) => {
      cache.set(key, d);
      return d;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Prefetch into the cache (e.g. neighbouring months for the pager). */
export function prefetch(path) {
  if (!cache.has(path)) load(path, () => api.get(path)).catch(() => {});
}

/** Stale-while-revalidate query bound to the global revision. */
export function useQuery(path) {
  const [, force] = useState(0);
  const [error, setError] = useState(null);
  const rev = revision.value;
  useEffect(() => {
    if (!path) return;
    let alive = true;
    load(path, () => api.get(path))
      .then(() => {
        if (alive) {
          setError(null);
          force((n) => n + 1);
        }
      })
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [path, rev]);
  return { data: path ? cache.get(path) : undefined, error };
}

export async function refreshCategories() {
  categories.value = await api.get('/categories');
}

export function invalidate() {
  revision.value++;
  refreshCategories().catch(() => {});
}

export async function updateUser(patch) {
  const prev = user.value;
  user.value = { ...prev, ...patch }; // optimistic
  if (patch.language) lang.value = patch.language;
  try {
    user.value = await api.patch('/me', patch);
    if (patch.currency || patch.second_currency) {
      cache.clear();
      invalidate();
    }
  } catch (e) {
    user.value = prev;
    lang.value = prev.language;
    throw e;
  }
}

// --- Toasts ---
export const toasts = signal([]);
let toastId = 0;
export function toast(text, { action, onAction, icon, duration = 3500 } = {}) {
  const id = ++toastId;
  toasts.value = [...toasts.value, { id, text, action, onAction, icon }];
  setTimeout(() => dismissToast(id), duration);
  return id;
}
export function dismissToast(id) {
  toasts.value = toasts.value.filter((x) => x.id !== id);
}

// --- Sheets (modal stack) ---
export const sheets = signal([]);
let sheetId = 0;
/** Open a sheet; resolves with the value passed to close(). */
export function openSheet(Component, props = {}) {
  return new Promise((resolve) => {
    const id = ++sheetId;
    sheets.value = [...sheets.value, { id, Component, props, resolve }];
  });
}
export function removeSheet(id, value) {
  const s = sheets.value.find((x) => x.id === id);
  sheets.value = sheets.value.filter((x) => x.id !== id);
  s?.resolve(value);
}

// --- Pushed pages (settings sub-pages) ---
export const pages = signal([]);
export function pushPage(Component, props = {}) {
  pages.value = [...pages.value, { id: ++sheetId, Component, props }];
}
export function popPage(id) {
  pages.value = pages.value.filter((p) => p.id !== id);
}

/** Global "currently open swipe row" so only one stays open. */
export const openRow = signal(null);

/** Main tab index, shared by the pager and the tab bar. */
export const tab = signal(0);
/** Live pager position in tab units (fractional while dragging). */
export const tabPos = signal(0);

/** Month shown on Home and Insights (YYYY-MM), shared so both stay in sync. */
const now = new Date();
export const month = signal(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
