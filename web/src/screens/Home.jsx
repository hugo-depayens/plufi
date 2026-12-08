import { month, useQuery, user, prefetch, currency, secondCurrency, convert, rates } from '../lib/store.js';
import { t } from '../lib/i18n.js';
import { money, moneyShort, monthIn, monthTitle, shiftMonth, ymOf, currencySymbol, numberText } from '../lib/format.js';
import { ScrollPage, goTab } from '../components/Navigation.jsx';
import { MonthSwiper } from '../components/MonthSwiper.jsx';
import { AnimatedMoney } from '../components/AnimatedNumber.jsx';
import { TxList } from '../components/TxList.jsx';
import { Skeleton } from '../components/Ui.jsx';
import { Icon } from '../components/Icon.jsx';
import { useEffect } from 'preact/hooks';

export function Home({ onAdd }) {
  const m = month.value;
  const { data: sum } = useQuery(`/summary?month=${m}`);
  const { data: txs } = useQuery(`/transactions?month=${m}`);
  const { data: ov } = useQuery('/overview');
  const isCurrent = m === ymOf(new Date());

  useEffect(() => {
    prefetch(`/summary?month=${shiftMonth(m, -1)}`);
    prefetch(`/transactions?month=${shiftMonth(m, -1)}`);
  }, [m]);

  const expCats = (sum?.categories || []).filter((c) => c.kind === 'expense' && c.total > 0);
  const left = sum ? sum.income - sum.expense : 0;
  const name = user.value?.first_name;
  const main = currency.value;
  const second = secondCurrency.value === main ? (main === 'USD' ? 'UZS' : 'USD') : secondCurrency.value;
  const equiv = sum ? convert(sum.expense, main, second) : null;
  // The CBU rate is the number everyone in Tashkent checks: show it on the card.
  const r = main === 'UZS' && rates.value?.rates?.[second]?.rate;
  const usdRate = r ? `1 ${currencySymbol(second)} = ${numberText(r, r < 100 ? 2 : 0)} ${currencySymbol('UZS')}` : null;

  return (
    <ScrollPage title={monthTitle(m)} subtitle={isCurrent && name ? t('hello', { name }) : 'Plufi'}>
      <MonthSwiper month={m} onChange={(v) => (month.value = v)}>
        <div class="hero">
          <div class="hero-top">
            <span class="hero-mark">plufi</span>
            {usdRate && <span class="num">{usdRate}</span>}
          </div>
          <div class="hero-label">{t('spent_in', { month: monthIn(m) })}</div>
          <div class="hero-amount">
            {sum ? <AnimatedMoney value={sum.expense} /> : <Skeleton h={38} w={190} r={12} />}
          </div>
          <div class="hero-equiv num">{sum && equiv != null && sum.expense > 0 ? `≈ ${money(equiv, { cur: second, whole: true })}` : ''}</div>
          <div class="hero-bar">
            {expCats.slice(0, 7).map((c, i) => (
              <span key={c.category_id ?? 'none'} style={{ flexGrow: c.total, opacity: 1 - i * 0.12 }} />
            ))}
            {!expCats.length && <span class="hero-bar-empty" />}
          </div>
          <div class="hero-stats">
            <div>
              <div class="hero-stat-label">{t('earned')}</div>
              <div class="hero-stat-value num">{sum ? moneyShort(sum.income) : '—'}</div>
            </div>
            <div>
              <div class="hero-stat-label">{t('left')}</div>
              <div class={`hero-stat-value num ${left < 0 ? 'neg' : ''}`}>{sum ? moneyShort(left) : '—'}</div>
            </div>
            <div>
              <div class="hero-stat-label">{t('balance')}</div>
              <div class={`hero-stat-value num ${ov?.balance < 0 ? 'neg' : ''}`}>{ov ? moneyShort(ov.balance) : '—'}</div>
            </div>
          </div>
        </div>
        <div class="hero-dots" aria-hidden="true">
          <Icon name="chevronLeft" size={14} stroke={2.4} />
          <span>{monthTitle(shiftMonth(m, -1), { year: false })}</span>
          {!isCurrent && (
            <>
              <span class="dot-sep" />
              <span>{monthTitle(shiftMonth(m, 1), { year: false })}</span>
              <Icon name="chevronRight" size={14} stroke={2.4} />
            </>
          )}
        </div>
      </MonthSwiper>

      {ov && (ov.owe > 0 || ov.owed > 0) && (
        <div class="debt-chips">
          {ov.owe > 0 && (
            <button class="debt-chip pressable owe" onClick={() => goTab(2)}>
              <Icon name="arrowUp" size={16} stroke={2.6} />
              {t('owe_short', { x: money(ov.owe, { whole: true }) })}
            </button>
          )}
          {ov.owed > 0 && (
            <button class="debt-chip pressable owed" onClick={() => goTab(2)}>
              <Icon name="arrowDown" size={16} stroke={2.6} />
              {t('owed_short', { x: money(ov.owed, { whole: true }) })}
            </button>
          )}
        </div>
      )}

      {!txs ? (
        <div class="tx-list">
          <div class="tx-day">
            <div class="tx-day-body skeleton-rows">
              {[0, 1, 2, 3].map((i) => (
                <div class="tx-row" key={i}>
                  <Skeleton h={40} w={40} r={20} />
                  <div class="tx-main">
                    <Skeleton h={14} w="45%" />
                    <Skeleton h={12} w="25%" style={{ marginTop: '6px' }} />
                  </div>
                  <Skeleton h={14} w={64} />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : txs.length ? (
        <TxList txs={txs} />
      ) : (
        <div class="empty">
          <div class="empty-art">🌱</div>
          <div class="empty-title">{t('empty_title')}</div>
          <div class="empty-text">{t('empty_text')}</div>
          {isCurrent && (
            <button class="btn-primary pressable" onClick={onAdd}>
              <Icon name="plus" size={18} stroke={2.6} /> {t('add')}
            </button>
          )}
        </div>
      )}
    </ScrollPage>
  );
}
