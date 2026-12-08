import { api } from '../lib/api.js';
import { invalidate, toast, openSheet } from '../lib/store.js';
import { t } from '../lib/i18n.js';
import { money, dayKey, dayTitle, timeOf } from '../lib/format.js';
import { currency } from '../lib/store.js';
import { SwipeRow } from './SwipeRow.jsx';
import { CatIcon } from './Ui.jsx';
import { AddSheet } from '../screens/AddSheet.jsx';

// Ids rendered at least once: anything new gets an entrance animation.
const seen = new Set();
let primed = false;

export function txTitle(tx) {
  if (tx.debt_id) return t('debt_label', { name: tx.debt_name });
  return tx.category_name || t('no_category');
}

export async function deleteTx(tx) {
  await api.del(`/transactions/${tx.id}`);
  invalidate();
  toast(t('deleted'), {
    icon: 'trash',
    action: t('undo'),
    duration: 5500,
    onAction: async () => {
      await api.post('/transactions', {
        kind: tx.kind, amount: tx.amount, orig_amount: tx.orig_amount, orig_currency: tx.orig_currency,
        category_id: tx.category_id, debt_id: tx.debt_id,
        note: tx.note, occurred_at: tx.occurred_at,
      });
      invalidate();
    },
  });
}

export function TxRow({ tx, isNew }) {
  return (
    <SwipeRow
      id={`tx${tx.id}`}
      class={isNew ? 'row-enter' : ''}
      onDelete={() => deleteTx(tx).catch(() => toast(t('error')))}
      onClick={() => openSheet(AddSheet, { tx, full: true })}
    >
      <div class="tx-row">
        <CatIcon emoji={tx.category_emoji} color={tx.debt_id ? '#8E8E93' : tx.category_color} name={txTitle(tx)} debt={!!tx.debt_id} />
        <div class="tx-main">
          <div class="tx-title">{txTitle(tx)}</div>
          <div class="tx-sub">{tx.note || timeOf(tx.occurred_at)}</div>
        </div>
        <div class="tx-amounts">
          <div class={`tx-amount num ${tx.kind === 'income' ? 'pos' : ''}`}>{money(tx.amount, { sign: true, kind: tx.kind })}</div>
          {tx.orig_currency && tx.orig_currency !== currency.value && (
            <div class="tx-orig num">{money(tx.orig_amount, { cur: tx.orig_currency })}</div>
          )}
        </div>
      </div>
    </SwipeRow>
  );
}

export function TxList({ txs }) {
  const groups = [];
  let cur = null;
  for (const tx of txs) {
    const k = dayKey(tx.occurred_at);
    if (!cur || cur.key !== k) {
      cur = { key: k, items: [], expense: 0 };
      groups.push(cur);
    }
    cur.items.push(tx);
    if (tx.kind === 'expense' && !tx.debt_id) cur.expense += tx.amount;
  }
  const fresh = (id) => {
    const isNew = primed && !seen.has(id);
    seen.add(id);
    return isNew;
  };
  const out = (
    <div class="tx-list">
      {groups.map((g) => (
        <div class="tx-day" key={g.key}>
          <div class="tx-day-head">
            <span>{dayTitle(g.key, t)}</span>
            {g.expense > 0 && <span class="num">{money(-g.expense)}</span>}
          </div>
          <div class="tx-day-body">
            {g.items.map((tx) => (
              <TxRow key={tx.id} tx={tx} isNew={fresh(tx.id)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
  primed = true;
  return out;
}
