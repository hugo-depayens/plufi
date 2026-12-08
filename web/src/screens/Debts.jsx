import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useQuery, openSheet, invalidate, toast } from '../lib/store.js';
import { api } from '../lib/api.js';
import { t } from '../lib/i18n.js';
import { haptic } from '../lib/telegram.js';
import { money, shortDate, dayKey, currencySymbol } from '../lib/format.js';
import { Spring } from '../lib/spring.js';
import { ScrollPage } from '../components/Navigation.jsx';
import { Segmented } from '../components/Segmented.jsx';
import { Keypad, AmountDisplay, pressKey, amountToMinor, minorToAmount } from '../components/Keypad.jsx';
import { AnimatedMoney } from '../components/AnimatedNumber.jsx';
import { Skeleton, Switch } from '../components/Ui.jsx';
import { Icon } from '../components/Icon.jsx';
import { pickDate } from '../components/DatePicker.jsx';

const AVATAR_COLORS = ['#FF9500', '#34C759', '#007AFF', '#AF52DE', '#FF2D55', '#5856D6', '#30B0C7', '#FF3B30'];
function avatarColor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function Avatar({ name, size = 44 }) {
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const c = avatarColor(name);
  return (
    <span class="avatar" style={{ width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.4}px`, '--c': c }}>
      {initials}
    </span>
  );
}

function dueInfo(d) {
  if (d.closed_at) return { text: t('closed'), cls: 'closed' };
  if (!d.due_date) return null;
  const today = dayKey(new Date());
  if (d.due_date < today) return { text: `${t('overdue')}, ${shortDate(d.due_date)}`, cls: 'overdue' };
  return { text: t('due_in', { date: shortDate(d.due_date) }), cls: '' };
}

/** Progress ring that sweeps to its value with a spring. */
function Ring({ value, color, size = 120, stroke = 10, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const arc = useRef(null);
  const sp = useRef(null);
  useLayoutEffect(() => {
    sp.current = new Spring(0, (p) => arc.current?.setAttribute('stroke-dashoffset', String(c * (1 - p))), { restDelta: 0.001 });
    return () => sp.current.stop();
  }, []);
  useLayoutEffect(() => {
    sp.current.to(Math.min(1, Math.max(0, value)), { damping: 0.9, response: 0.8 });
  }, [value]);
  return (
    <div class="ring" style={{ width: `${size}px`, height: `${size}px` }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fill)" stroke-width={stroke} />
        <circle
          ref={arc}
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          stroke-width={stroke}
          stroke-linecap="round"
          stroke-dasharray={c}
          stroke-dashoffset={c}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div class="ring-center">{children}</div>
    </div>
  );
}

function DebtCard({ d, onClick }) {
  const due = dueInfo(d);
  const p = d.amount ? d.paid / d.amount : 0;
  const color = d.direction === 'borrowed' ? 'var(--orange)' : 'var(--green)';
  return (
    <button class={`debt-card card pressable ${d.closed_at ? 'is-closed' : ''}`} onClick={onClick}>
      <Avatar name={d.counterparty} />
      <div class="debt-main">
        <div class="debt-name">{d.counterparty}</div>
        <div class="debt-sub">
          {due && <span class={`due ${due.cls}`}>{due.text}</span>}
          {!due && (d.note || (d.direction === 'borrowed' ? t('you_owe') : t('owed_to_you')))}
        </div>
        <div class="debt-progress">
          <span style={{ '--w': p, background: color }} />
        </div>
      </div>
      <div class="debt-right">
        <div class="debt-remaining num">{money(d.closed_at ? d.amount : d.remaining, { whole: true })}</div>
        <div class="debt-of num">{t('paid_x_of_y', { x: money(d.paid, { whole: true }), y: money(d.amount, { whole: true }) })}</div>
      </div>
    </button>
  );
}

export function Debts() {
  const { data: debts } = useQuery('/debts');
  const [side, setSide] = useState('borrowed');
  const all = debts || [];
  const owe = all.filter((d) => d.direction === 'borrowed' && !d.closed_at).reduce((s, d) => s + d.remaining, 0);
  const owed = all.filter((d) => d.direction === 'lent' && !d.closed_at).reduce((s, d) => s + d.remaining, 0);
  const list = all.filter((d) => d.direction === side);
  const active = list.filter((d) => !d.closed_at);
  const closed = list.filter((d) => d.closed_at);

  const add = () => {
    haptic.tap();
    openSheet(NewDebtSheet, { full: true, direction: side });
  };

  return (
    <ScrollPage
      title={t('debts')}
      right={
        <button class="title-action pressable" onClick={add} aria-label={t('debt_new')}>
          <Icon name="plus" size={22} stroke={2.6} />
        </button>
      }
    >
      <div class="debt-totals">
        <button class={`debt-total pressable ${side === 'borrowed' ? 'on' : ''}`} onClick={() => { haptic.select(); setSide('borrowed'); }}>
          <span class="debt-total-label">
            <Icon name="arrowUp" size={14} stroke={2.8} /> {t('you_owe')}
          </span>
          <span class="debt-total-value rounded">
            <AnimatedMoney value={owe} bare />
            <span class="debt-total-cur">{currencySymbol()}</span>
          </span>
        </button>
        <button class={`debt-total lent pressable ${side === 'lent' ? 'on' : ''}`} onClick={() => { haptic.select(); setSide('lent'); }}>
          <span class="debt-total-label">
            <Icon name="arrowDown" size={14} stroke={2.8} /> {t('owed_to_you')}
          </span>
          <span class="debt-total-value rounded">
            <AnimatedMoney value={owed} bare />
            <span class="debt-total-cur">{currencySymbol()}</span>
          </span>
        </button>
      </div>

      {!debts ? (
        <div class="debt-list">
          <Skeleton h={84} r={22} />
          <Skeleton h={84} r={22} />
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <div class="debt-list">
              {active.map((d) => (
                <DebtCard key={d.id} d={d} onClick={() => openSheet(DebtSheet, { id: d.id })} />
              ))}
            </div>
          )}
          {!active.length && (
            <div class="empty small">
              <div class="empty-art">🤝</div>
              <div class="empty-title">{t('debts_empty')}</div>
              <div class="empty-text">{t('debts_empty_text')}</div>
              <button class="btn-primary pressable" onClick={add}>
                <Icon name="plus" size={18} stroke={2.6} /> {t('debt_new')}
              </button>
            </div>
          )}
          {closed.length > 0 && (
            <>
              <div class="group-title spaced">{t('history_closed')}</div>
              <div class="debt-list">
                {closed.map((d) => (
                  <DebtCard key={d.id} d={d} onClick={() => openSheet(DebtSheet, { id: d.id })} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </ScrollPage>
  );
}

function DebtSheet({ id, close }) {
  const { data: debts } = useQuery('/debts');
  const { data: history } = useQuery(`/transactions?debt_id=${id}`);
  const d = (debts || []).find((x) => x.id === id);
  if (!d) return <div class="debt-sheet"><Skeleton h={240} r={20} /></div>;
  const borrowed = d.direction === 'borrowed';
  const color = borrowed ? 'var(--orange)' : 'var(--green)';
  const due = dueInfo(d);

  const toggleClosed = async () => {
    haptic.tap();
    await api.patch(`/debts/${d.id}`, { closed: !d.closed_at });
    invalidate();
  };
  const remove = async () => {
    const ok = await new Promise((res) => {
      const tg = window.Telegram?.WebApp;
      if (tg?.initData && tg.showConfirm) tg.showConfirm(t('delete_debt_q'), res);
      else res(window.confirm(t('delete_debt_q')));
    });
    if (!ok) return;
    haptic.medium();
    await api.del(`/debts/${d.id}`);
    invalidate();
    close();
    toast(t('deleted'), { icon: 'trash' });
  };

  return (
    <div class="debt-sheet">
      <div class="debt-sheet-head">
        <Avatar name={d.counterparty} size={52} />
        <div class="debt-sheet-name">{d.counterparty}</div>
        <div class="muted">{borrowed ? t('you_owe') : t('owed_to_you')}{due ? `, ${due.text}` : ''}</div>
      </div>
      <Ring value={d.amount ? d.paid / d.amount : 0} color={color} size={156} stroke={12}>
        <div class="ring-label">{t('remaining')}</div>
        <div class="ring-value rounded">
          <AnimatedMoney value={d.remaining} />
        </div>
        <div class="ring-sub num">{t('paid_x_of_y', { x: money(d.paid, { whole: true }), y: money(d.amount, { whole: true }) })}</div>
      </Ring>
      {d.note && <div class="debt-note">{d.note}</div>}
      <div class="debt-actions">
        {!d.closed_at && (
          <button
            class="btn-primary pressable wide"
            style={{ background: color }}
            onClick={() => openSheet(PaymentSheet, { debt: d, full: true })}
          >
            <Icon name={borrowed ? 'arrowUp' : 'arrowDown'} size={18} stroke={2.6} />
            {borrowed ? t('repay') : t('collect')}
          </button>
        )}
        <div class="debt-actions-row">
          <button class="btn-secondary pressable" onClick={toggleClosed}>
            <Icon name={d.closed_at ? 'restore' : 'check'} size={18} stroke={2.4} />
            {d.closed_at ? t('reopen_debt') : t('close_debt')}
          </button>
          <button class="btn-secondary danger pressable" onClick={remove}>
            <Icon name="trash" size={18} stroke={2.2} />
            {t('delete')}
          </button>
        </div>
      </div>
      {history && history.length > 0 && (
        <div class="group">
          <div class="group-title">{t('payments')}</div>
          <div class="group-body">
            {history.map((x) => {
              const principal = borrowed ? x.kind === 'income' : x.kind === 'expense';
              const label = principal ? (borrowed ? t('took') : t('gave')) : borrowed ? t('returned') : t('got_back');
              return (
                <div class="hist-row" key={x.id}>
                  <span class={`hist-dot ${principal ? '' : 'pay'}`} />
                  <div class="hist-main">
                    <div>{label}</div>
                    <div class="hist-sub">{shortDate(x.occurred_at)}{x.note ? `, ${x.note}` : ''}</div>
                  </div>
                  <div class={`num ${x.kind === 'income' ? 'pos' : ''}`}>{money(x.amount, { sign: true, kind: x.kind })}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function PaymentSheet({ debt, close }) {
  const [amt, setAmt] = useState('');
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const borrowed = debt.direction === 'borrowed';

  const submit = async () => {
    const amount = amountToMinor(amt);
    if (amount <= 0 || busy) {
      haptic.error();
      setShake((n) => n + 1);
      return;
    }
    setBusy(true);
    try {
      await api.post(`/debts/${debt.id}/payments`, { amount });
      haptic.success();
      invalidate();
      close(true);
      if (amount >= debt.remaining) toast(`🎉 ${t('closed')}`);
    } catch {
      haptic.error();
      setBusy(false);
    }
  };

  return (
    <div class="add-sheet sheet-scroll">
      <div class="add-top">
        <button class="circle-btn" onClick={() => close()} aria-label={t('cancel')}>
          <Icon name="x" size={18} stroke={2.6} />
        </button>
        <div class="add-title">{borrowed ? t('repay') : t('collect')}</div>
        <span class="circle-btn ghost" />
      </div>
      <div class="pay-who">
        <Avatar name={debt.counterparty} size={36} />
        <span>{debt.counterparty}</span>
      </div>
      <AmountDisplay amt={amt} kind={borrowed ? 'expense' : 'income'} shakeKey={shake} />
      <div class="add-picked">
        <button class="chip on" onClick={() => { haptic.select(); setAmt(minorToAmount(debt.remaining)); }}>
          {t('remaining')}: {money(debt.remaining)}
        </button>
      </div>
      <div class="cat-area" />
      <Keypad
        onKey={(k) => setAmt((a) => pressKey(a, k))}
        onSubmit={submit}
        submitColor={borrowed ? 'var(--orange)' : 'var(--green)'}
      />
    </div>
  );
}

function NewDebtSheet({ close, direction: initial = 'borrowed' }) {
  const [direction, setDirection] = useState(initial);
  const [name, setName] = useState('');
  const [amt, setAmt] = useState('');
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const [record, setRecord] = useState(true);
  const [shake, setShake] = useState(0);
  const [nameShake, setNameShake] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const amount = amountToMinor(amt);
    if (!name.trim()) {
      haptic.error();
      setNameShake(true);
      setTimeout(() => setNameShake(false), 600);
      return;
    }
    if (amount <= 0) {
      haptic.error();
      setShake((n) => n + 1);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await api.post('/debts', { direction, counterparty: name.trim(), amount, due_date: due || null, note, record_transaction: record });
      haptic.success();
      invalidate();
      close(true);
    } catch {
      haptic.error();
      toast(t('error'), { icon: 'info' });
      setBusy(false);
    }
  };

  return (
    <div class="add-sheet sheet-scroll">
      <div class="add-top">
        <button class="circle-btn" onClick={() => close()} aria-label={t('cancel')}>
          <Icon name="x" size={18} stroke={2.6} />
        </button>
        <Segmented
          class="add-kind"
          value={direction}
          onChange={setDirection}
          options={[
            { value: 'borrowed', label: t('debt_borrowed') },
            { value: 'lent', label: t('debt_lent') },
          ]}
        />
        <span class="circle-btn ghost" />
      </div>
      <label class={`name-field ${nameShake ? 'shake' : ''}`}>
        {name.trim() ? <Avatar name={name.trim()} size={30} /> : <span class="avatar ghost" style={{ width: '30px', height: '30px' }} />}
        <input
          value={name}
          maxLength={64}
          placeholder={t('who_ph')}
          onInput={(e) => setName(e.currentTarget.value)}
          enterKeyHint="done"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
      <AmountDisplay amt={amt} kind={direction === 'borrowed' ? 'income' : 'expense'} shakeKey={shake} />
      <div class="cat-area debt-opts">
        <div class="add-meta">
          <label class="note-field">
            <Icon name="pencil" size={16} stroke={2.2} />
            <input value={note} maxLength={200} placeholder={t('note_ph')} onInput={(e) => setNote(e.currentTarget.value)} />
          </label>
          <div class="date-chips">
            <button
              class={`chip ${due ? 'on' : ''}`}
              onMouseDown={(e) => e.preventDefault() /* keep the keyboard until pickDate() closes it */}
              onClick={async () => {
                haptic.tap();
                // Same rules as before: any day, no limits.
                const v = await pickDate({ value: due });
                if (v) setDue(v);
              }}
            >
              <Icon name="calendar" size={15} stroke={2.2} />
              {due ? `${t('due')} ${shortDate(due)}` : t('no_due')}
            </button>
            {due && (
              <button class="chip" onClick={() => setDue('')} aria-label="clear">
                <Icon name="x" size={12} stroke={3} />
              </button>
            )}
          </div>
        </div>
        <div class="record-row">
          <div>
            <div>{t('record_tx')}</div>
            <div class="record-hint">{direction === 'borrowed' ? t('record_tx_hint_borrowed') : t('record_tx_hint_lent')}</div>
          </div>
          <Switch checked={record} onChange={setRecord} />
        </div>
      </div>
      <Keypad
        onKey={(k) => setAmt((a) => pressKey(a, k))}
        onSubmit={submit}
        submitColor={direction === 'borrowed' ? 'var(--orange)' : 'var(--green)'}
      />
    </div>
  );
}
