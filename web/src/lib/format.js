import { lang, locale } from './i18n.js';
import { currency } from './store.js';

// Sum has no coins in practice, so it is always shown whole.
export const fractionDigits = (cur) => ((cur || currency.value) === 'UZS' ? 0 : 2);

const SYMBOLS = {
  UZS: { ru: 'сум', en: 'so’m' },
  USD: { ru: '$', en: '$' },
  EUR: { ru: '€', en: '€' },
  RUB: { ru: '₽', en: '₽' },
  KZT: { ru: '₸', en: '₸' },
  KGS: { ru: 'сом', en: 'som' },
  TJS: { ru: 'смн', en: 'SM' },
  GBP: { ru: '£', en: '£' },
  CNY: { ru: '¥', en: '¥' },
  JPY: { ru: '¥', en: '¥' },
  KRW: { ru: '₩', en: '₩' },
  TRY: { ru: '₺', en: '₺' },
  GEL: { ru: '₾', en: '₾' },
  UAH: { ru: '₴', en: '₴' },
  BYN: { ru: 'Br', en: 'Br' },
  AED: { ru: 'AED', en: 'AED' },
};

export function currencySymbol(cur) {
  const c = cur || currency.value;
  return SYMBOLS[c]?.[lang.value === 'en' ? 'en' : 'ru'] || c;
}

/** Symbols that read naturally before the number ($25, €10). */
const PREFIX = new Set(['USD', 'EUR', 'GBP']);
export const symbolFirst = (cur) => PREFIX.has(cur || currency.value);

const nfCache = new Map();
function nf(frac) {
  const key = `${locale.value}|${frac}`;
  let f = nfCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale.value, { minimumFractionDigits: frac, maximumFractionDigits: frac });
    nfCache.set(key, f);
  }
  return f;
}

/** Plain grouped number: 12 450 000 / 12,450,000. */
export function numberText(value, frac = 0) {
  return nf(frac).format(value).replace(/ /g, ' ');
}

/**
 * Money from minor units.
 *   sign: prefix "+"/"−"   kind: decides the sign from expense/income
 *   whole: drop cents      cur: currency (default: the user's)
 */
export function money(minor, { sign = false, kind, cur, whole = false, bare = false } = {}) {
  const c = cur || currency.value;
  const abs = Math.abs(minor) / 100;
  const frac = whole || fractionDigits(c) === 0 || Number.isInteger(abs) ? 0 : 2;
  const n = numberText(frac ? abs : Math.round(abs), frac);
  const sym = currencySymbol(c);
  let s = bare ? n : symbolFirst(c) ? `${sym}${n}` : `${n} ${sym}`;
  const neg = kind ? kind === 'expense' : minor < 0;
  if (sign && minor !== 0) s = (neg ? '−' : '+') + s;
  else if (!kind && minor < 0) s = '−' + s;
  return s;
}

/** Compact money for tight spots: 12,4 млн сум / 12.4M so’m. */
export function moneyShort(minor, { cur } = {}) {
  const c = cur || currency.value;
  const v = Math.abs(minor) / 100;
  if (v < 100000) return money(minor, { cur: c, whole: true });
  const ru = lang.value !== 'en';
  const [d, suf] = v >= 1e9 ? [1e9, ru ? ' млрд' : 'B'] : v >= 1e6 ? [1e6, ru ? ' млн' : 'M'] : [1e3, ru ? ' тыс' : 'K'];
  const n = nf(1).format(Math.round((v / d) * 10) / 10).replace(/[.,]0$/, '');
  const sym = currencySymbol(c);
  const s = symbolFirst(c) ? `${sym}${n}${suf}` : `${n}${suf} ${sym}`;
  return minor < 0 ? '−' + s : s;
}

export const decimalSep = () => (lang.value === 'en' ? '.' : ',');

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function monthTitle(ym, { year = true } = {}) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  const name = cap(new Intl.DateTimeFormat(locale.value, { month: 'long' }).format(d));
  return year && y !== new Date().getFullYear() ? `${name} ${y}` : name;
}

/** "декабре" for "Потрачено в декабре" (ru prepositional), "December" for en. */
export function monthIn(ym) {
  const [y, m] = ym.split('-').map(Number);
  if (lang.value === 'en') return new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date(y, m - 1, 1));
  const forms = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
  return forms[m - 1];
}

export function ymOf(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  return ymOf(new Date(y, m - 1 + delta, 1));
}

export function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function dayTitle(key, t) {
  const today = dayKey(new Date());
  const yest = dayKey(new Date(Date.now() - 864e5));
  if (key === today) return t('today');
  if (key === yest) return t('yesterday');
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const opts = { weekday: 'long', day: 'numeric', month: 'long' };
  if (y !== new Date().getFullYear()) opts.year = 'numeric';
  return cap(new Intl.DateTimeFormat(locale.value, opts).format(date));
}

export function shortDate(date) {
  const d = typeof date === 'string' && date.length === 10 ? new Date(date + 'T00:00:00') : new Date(date);
  const opts = { day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return new Intl.DateTimeFormat(locale.value, opts).format(d);
}

export function timeOf(date) {
  return new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit' }).format(new Date(date));
}

export function pct(a, b) {
  if (!b) return null;
  return Math.round(((a - b) / b) * 100);
}
