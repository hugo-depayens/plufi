import { useMemo, useRef, useState } from 'preact/hooks';
import { categories, invalidate, toast, tab, currency, secondCurrency, convert, rates } from '../lib/store.js';
import { api } from '../lib/api.js';
import { t } from '../lib/i18n.js';
import { haptic } from '../lib/telegram.js';
import { guessEmoji } from '../lib/emoji.js';
import { dayKey, shortDate, money, currencySymbol, numberText } from '../lib/format.js';
import { Segmented } from '../components/Segmented.jsx';
import { Keypad, AmountDisplay, pressKey, amountToMinor, minorToAmount } from '../components/Keypad.jsx';
import { CatIcon } from '../components/Ui.jsx';
import { Icon } from '../components/Icon.jsx';
import { pickDate } from '../components/DatePicker.jsx';

/** Combine a picked calendar day with the current time of day (keeps ordering natural). */
function withNowTime(day) {
  const now = new Date();
  const d = new Date(day);
  d.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), 0);
  return d;
}

/**
 * Which currency the typed number is in. In the second currency the live
 * equivalent at today's CBU rate is shown under the amount.
 */
function CurrencySwitch({ value, main, second, amt, onChange }) {
  if (main === second) return null;
  const foreign = value !== main;
  const minor = amountToMinor(amt);
  const conv = foreign ? convert(minor, value, main) : null;
  const rate = rates.value?.rates?.[foreign ? value : second]?.rate;
  return (
    <div class="cur-row">
      <div class="cur-switch" role="radiogroup">
        {[main, second].map((c) => (
          <button key={c} role="radio" aria-checked={value === c} class={value === c ? 'on' : ''} onClick={() => value !== c && onChange(c)}>
            {currencySymbol(c)}
          </button>
        ))}
      </div>
      <span class="cur-hint num">
        {foreign && minor > 0 && conv != null
          ? `≈ ${money(conv)}`
          : rate
            ? `1 ${currencySymbol(foreign ? value : second)} = ${numberText(rate, 2)} ${currencySymbol('UZS')}`
            : ''}
      </span>
    </div>
  );
}

export function AddSheet({ close, tx, kind: initialKind = 'expense' }) {
  const editing = !!tx;
  const isDebt = !!tx?.debt_id;
  const [kind, setKind] = useState(tx?.kind || initialKind);
  const main = currency.value;
  const [inCur, setInCur] = useState(tx?.orig_currency || main);
  const [amt, setAmt] = useState(tx ? minorToAmount(tx.orig_currency ? tx.orig_amount : tx.amount) : '');
  const [catId, setCatId] = useState(tx?.category_id ?? null);
  const [newName, setNewName] = useState('');
  const [query, setQuery] = useState('');
  const [note, setNote] = useState(tx?.note || '');
  const [date, setDate] = useState(tx ? new Date(tx.occurred_at) : new Date());
  const [shake, setShake] = useState(0);
  const [catShake, setCatShake] = useState(false);
  const [busy, setBusy] = useState(false);
  const grid = useRef(null);

  const list = useMemo(
    () => categories.value.filter((c) => c.kind === kind && (!c.archived || c.id === catId)),
    [categories.value, kind, catId]
  );
  const q = query.trim().toLowerCase();
  const filtered = q ? list.filter((c) => c.name.toLowerCase().includes(q)) : list;
  const exact = q && list.some((c) => c.name.toLowerCase() === q);
  const selected = list.find((c) => c.id === catId);

  const today = dayKey(new Date());
  const yesterday = dayKey(new Date(Date.now() - 864e5));
  const dk = dayKey(date);

  const switchKind = (k) => {
    setKind(k);
    setCatId(null);
    setNewName('');
  };

  const pick = (c) => {
    haptic.select();
    setCatId(c.id);
    setNewName('');
    setCatShake(false);
  };

  const pickNew = () => {
    haptic.select();
    setNewName(query.trim());
    setCatId(null);
    setCatShake(false);
  };

  const submit = async () => {
    if (busy) return;
    const amount = amountToMinor(amt);
    if (amount <= 0) {
      haptic.error();
      setShake((n) => n + 1);
      return;
    }
    if (!isDebt && !catId && !newName) {
      haptic.error();
      setCatShake(true);
      grid.current?.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(() => setCatShake(false), 600);
      return;
    }
    setBusy(true);
    const foreign = inCur !== main;
    const money_ = foreign
      ? { amount: convert(amount, inCur, main) || amount, orig_amount: amount, orig_currency: inCur }
      : { amount, ...(tx?.orig_currency ? { orig_currency: '' } : {}) };
    try {
      let category_id = catId;
      if (!isDebt && !category_id && newName) {
        const c = await api.post('/categories', { kind, name: newName, emoji: guessEmoji(newName) });
        category_id = c.id;
      }
      const occurred_at = (dk === dayKey(tx?.occurred_at || 0) ? new Date(tx.occurred_at) : dk === today ? new Date() : withNowTime(date)).toISOString();
      if (editing) {
        const patch = { ...money_, note, occurred_at };
        if (!isDebt) Object.assign(patch, { kind, category_id });
        await api.patch(`/transactions/${tx.id}`, patch);
      } else {
        await api.post('/transactions', { kind, ...money_, category_id, note, occurred_at });
      }
      haptic.success();
      invalidate();
      if (editing || tab.value !== 0) toast(t('saved'), { icon: 'check' });
      close(true);
    } catch (e) {
      haptic.error();
      toast(t('error'), { icon: 'info' });
      setBusy(false);
    }
  };

  const remove = async () => {
    haptic.medium();
    const copy = tx;
    await api.del(`/transactions/${tx.id}`);
    invalidate();
    close(true);
    toast(t('deleted'), {
      icon: 'trash',
      action: t('undo'),
    duration: 5500,
      onAction: async () => {
        await api.post('/transactions', {
          kind: copy.kind, amount: copy.amount, orig_amount: copy.orig_amount, orig_currency: copy.orig_currency, category_id: copy.category_id,
          debt_id: copy.debt_id, note: copy.note, occurred_at: copy.occurred_at,
        });
        invalidate();
      },
    });
  };

  // Keep a focused field focused until the click lands; pickDate() then closes the
  // keyboard itself. Otherwise the keypad comes back mid-tap and moves the chip.
  const keepFocus = (e) => e.preventDefault();

  const openDate = async () => {
    haptic.tap();
    // Same rules as before: any past day, nothing after today.
    const v = await pickDate({ value: dk, max: today });
    if (v) setDate(new Date(v + 'T12:00:00'));
  };

  const submitColor = kind === 'income' ? 'var(--green)' : 'var(--accent)';

  return (
    <div class="add-sheet sheet-scroll">
      <div class="add-top">
        <button class="circle-btn" onClick={() => close()} aria-label={t('cancel')}>
          <Icon name="x" size={18} stroke={2.6} />
        </button>
        {isDebt ? (
          <div class="add-title">{t('debt_label', { name: tx.debt_name })}</div>
        ) : (
          <Segmented
            class="add-kind"
            value={kind}
            onChange={switchKind}
            options={[
              { value: 'expense', label: t('expense') },
              { value: 'income', label: t('income') },
            ]}
          />
        )}
        {editing ? (
          <button class="circle-btn danger" onClick={remove} aria-label={t('delete')}>
            <Icon name="trash" size={18} stroke={2.2} />
          </button>
        ) : (
          <span class="circle-btn ghost" />
        )}
      </div>

      <AmountDisplay amt={amt} kind={kind} shakeKey={shake} cur={inCur}>
        <CurrencySwitch value={inCur} main={main} second={secondCurrency.value} amt={amt} onChange={(c) => {
          haptic.select();
          setInCur(c);
          if (c === 'UZS') setAmt((a) => a.split('.')[0]);
        }} />
      </AmountDisplay>

      <div class="add-picked">
        {selected || newName ? (
          <span class="picked-pill" key={selected?.id || newName}>
            <CatIcon emoji={selected ? selected.emoji : guessEmoji(newName)} color={selected?.color || 'var(--accent)'} name={selected?.name || newName} size={22} />
            {selected?.name || newName}
            {newName && <span class="picked-new">{t('new_category')}</span>}
          </span>
        ) : !isDebt ? (
          <span class={`picked-hint ${catShake ? 'alert' : ''}`}>{t('pick_category')}</span>
        ) : null}
      </div>

      {!isDebt && (
        <div class={`cat-area ${catShake ? 'shake' : ''}`} data-keep-in-view>
          <label class="cat-search">
            <Icon name="search" size={17} stroke={2.2} />
            <input
              value={query}
              placeholder={t('search_or_create')}
              onInput={(e) => setQuery(e.currentTarget.value)}
              enterKeyHint="done"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                  if (filtered.length === 1) pick(filtered[0]);
                  else if (q && !exact) pickNew();
                }
              }}
            />
            {query && (
              <button
                class="cat-search-clear"
                onMouseDown={(e) => e.preventDefault() /* keep the field (and its keyboard) focused */}
                onClick={() => setQuery('')}
                aria-label="clear"
              >
                <Icon name="x" size={12} stroke={3} />
              </button>
            )}
          </label>
          <div class="cat-grid sheet-scroll" ref={grid}>
            {q && !exact && (
              <button class={`cat-chip create ${newName && newName.toLowerCase() === q ? 'selected' : ''}`} onClick={pickNew}>
                <span class="cat-chip-icon create-icon">
                  {guessEmoji(query) || <Icon name="plus" size={22} stroke={2.4} />}
                </span>
                <span class="cat-chip-name">{t('create_x', { x: query.trim() })}</span>
              </button>
            )}
            {filtered.map((c, i) => (
              <button
                key={c.id}
                class={`cat-chip ${c.id === catId ? 'selected' : ''}`}
                style={{ '--c': c.color, '--i': i }}
                onClick={() => pick(c)}
              >
                <CatIcon emoji={c.emoji} color={c.color} name={c.name} size={50} />
                <span class="cat-chip-name">{c.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {isDebt && <div class="cat-area" />}

      <div class="add-meta">
        <label class="note-field">
          <Icon name="pencil" size={16} stroke={2.2} />
          <input
            value={note}
            maxLength={200}
            placeholder={t('note_ph')}
            onInput={(e) => setNote(e.currentTarget.value)}
            enterKeyHint="done"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
        <div class="date-chips">
          <button class={`chip ${dk === today ? 'on' : ''}`} onClick={() => { haptic.select(); setDate(new Date()); }}>
            {t('today')}
          </button>
          <button class={`chip ${dk === yesterday ? 'on' : ''}`} onClick={() => { haptic.select(); setDate(new Date(Date.now() - 864e5)); }}>
            {t('yesterday')}
          </button>
          <button class={`chip ${dk !== today && dk !== yesterday ? 'on' : ''}`} onMouseDown={keepFocus} onClick={openDate} aria-label={dk === today || dk === yesterday ? t('date') : undefined}>
            <Icon name="calendar" size={15} stroke={2.2} />
            {dk !== today && dk !== yesterday ? shortDate(date) : ''}
          </button>
        </div>
      </div>

      <Keypad
        onKey={(k) => setAmt((a) => pressKey(a, k))}
        onSubmit={submit}
        submitDisabled={busy}
        submitColor={submitColor}
        cur={inCur}
      />
    </div>
  );
}
