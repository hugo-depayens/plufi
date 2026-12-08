import { useEffect, useState } from 'preact/hooks';
import { month, useQuery, prefetch, appConfig, toast, openSheet } from '../lib/store.js';
import { api } from '../lib/api.js';
import { t, tn } from '../lib/i18n.js';
import { haptic } from '../lib/telegram.js';
import { money, monthTitle, shiftMonth, ymOf, pct, dayKey, shortDate, currencySymbol } from '../lib/format.js';
import { ScrollPage } from '../components/Navigation.jsx';
import { MonthSwiper } from '../components/MonthSwiper.jsx';
import { Segmented } from '../components/Segmented.jsx';
import { Donut, DayBars } from '../components/Charts.jsx';
import { AnimatedMoney } from '../components/AnimatedNumber.jsx';
import { CatIcon, Skeleton } from '../components/Ui.jsx';
import { Icon } from '../components/Icon.jsx';
import { TxList } from '../components/TxList.jsx';

function CategorySheet({ cat, m, close }) {
  const q = cat.category_id ? `/transactions?month=${m}&category_id=${cat.category_id}` : `/transactions?month=${m}`;
  const { data } = useQuery(q);
  const txs = (data || []).filter((x) => x.kind === cat.kind && !x.debt_id && (x.category_id ?? null) === (cat.category_id ?? null));
  return (
    <div class="cat-sheet">
      <div class="cat-sheet-head">
        <CatIcon emoji={cat.emoji} color={cat.color} name={cat.name} size={56} />
        <div class="cat-sheet-name">{cat.name || t('no_category')}</div>
        <div class="cat-sheet-total rounded num">{money(cat.total)}</div>
        <div class="muted">
          {monthTitle(m)}, {tn('ops_count', cat.count)}
        </div>
      </div>
      <div class="sheet-scroll cat-sheet-list">{data ? <TxList txs={txs} /> : <Skeleton h={120} r={16} />}</div>
    </div>
  );
}

function Delta({ cur, prev, invert }) {
  const p = pct(cur, prev);
  if (p === null || !isFinite(p)) return null;
  const up = p > 0;
  const good = invert ? up : !up;
  return (
    <span class={`delta ${p === 0 ? '' : good ? 'good' : 'bad'}`}>
      {p !== 0 && <Icon name={up ? 'arrowUp' : 'arrowDown'} size={12} stroke={3} />}
      {Math.abs(p)}%
    </span>
  );
}

export function Stats() {
  const m = month.value;
  const [kind, setKind] = useState('expense');
  const [sel, setSel] = useState(null);
  const { data: sum } = useQuery(`/summary?month=${m}`);

  useEffect(() => {
    prefetch(`/summary?month=${shiftMonth(m, -1)}`);
    setSel(null);
  }, [m, kind]);

  const cats = (sum?.categories || []).filter((c) => c.kind === kind && c.total > 0);
  const total = kind === 'expense' ? sum?.expense || 0 : sum?.income || 0;
  const prevTotal = kind === 'expense' ? sum?.prev_expense || 0 : sum?.prev_income || 0;
  const focused = cats.find((c) => (c.category_id ?? 0) === sel);
  const isCurrent = m === ymOf(new Date());
  const avg = sum && sum.elapsed_days ? Math.round(sum.expense / sum.elapsed_days) : 0;

  const sendReport = async () => {
    haptic.tap();
    try {
      await api.post('/report/send', { month: m });
      haptic.success();
      toast(t('report_sent'), { icon: 'send' });
    } catch {
      haptic.error();
      toast(t('error'), { icon: 'info' });
    }
  };

  return (
    <ScrollPage title={t('stats')} subtitle={monthTitle(m)}>
      <Segmented
        class="stats-kind"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'expense', label: t('expenses') },
          { value: 'income', label: t('incomes') },
        ]}
      />

      <MonthSwiper month={m} onChange={(v) => (month.value = v)}>
        <div class="card donut-card">
          <div class="month-nav">
            <button class="month-nav-btn pressable" onClick={() => { haptic.select(); month.value = shiftMonth(m, -1); }} aria-label="prev">
              <Icon name="chevronLeft" size={20} stroke={2.6} />
            </button>
            <div class="month-nav-title">{monthTitle(m)}</div>
            <button
              class="month-nav-btn pressable"
              disabled={isCurrent}
              onClick={() => { haptic.select(); month.value = shiftMonth(m, 1); }}
              aria-label="next"
            >
              <Icon name="chevronRight" size={20} stroke={2.6} />
            </button>
          </div>
          {sum ? (
            <Donut
              dataKey={`${m}-${kind}`}
              segments={cats.length ? cats.map((c) => ({ key: c.category_id ?? 0, value: c.total, color: c.color })) : []}
              selected={sel}
              onSelect={setSel}
            >
              {focused ? (
                <>
                  <div class="donut-emoji">{focused.emoji || '•'}</div>
                  <div class="donut-total rounded num">{money(focused.total, { whole: true, bare: true })}</div>
                  <div class="donut-cur">{currencySymbol()}</div>
                  <div class="donut-caption">{focused.name || t('no_category')} {Math.round((focused.total / total) * 100)}%</div>
                </>
              ) : (
                <>
                  <div class="donut-caption">{t('total')}</div>
                  <div class="donut-total rounded">
                    <AnimatedMoney value={total} bare />
                  </div>
                  <div class="donut-cur">{currencySymbol()}</div>
                  <Delta cur={total} prev={prevTotal} invert={kind === 'income'} />
                </>
              )}
            </Donut>
          ) : (
            <div class="donut">
              <Skeleton h={200} w={200} r={100} />
            </div>
          )}
        </div>
      </MonthSwiper>

      {sum && !cats.length && <div class="empty small"><div class="empty-text">{t('no_data')}</div></div>}

      {cats.length > 0 && (
        <div class="group">
          <div class="group-title">{t('by_category')}</div>
          <div class="group-body">
            {cats.map((c, i) => {
              const share = total ? c.total / total : 0;
              const key = c.category_id ?? 0;
              return (
                <button
                  key={key}
                  class={`cat-stat ${sel === key ? 'focus' : ''}`}
                  style={{ '--i': i }}
                  onClick={() => {
                    haptic.select();
                    if (sel === key) openSheet(CategorySheet, { cat: c, m });
                    else setSel(key);
                  }}
                >
                  <CatIcon emoji={c.emoji} color={c.color} name={c.name} size={38} />
                  <div class="cat-stat-main">
                    <div class="cat-stat-top">
                      <span class="cat-stat-name">{c.name || t('no_category')}</span>
                      <span class="cat-stat-amount num">{money(c.total, { whole: true })}</span>
                    </div>
                    <div class="cat-stat-bar">
                      <span style={{ '--w': share, background: c.color }} />
                    </div>
                    <div class="cat-stat-bottom">
                      <span>{Math.round(share * 100)}%, {tn('ops_count', c.count)}</span>
                      <Delta cur={c.total} prev={c.prev_total} invert={kind === 'income'} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {sum && kind === 'expense' && sum.expense > 0 && (
        <div class="group">
          <div class="group-title">{t('by_day')}</div>
          <div class="group-body bars-card">
            <DayBars days={sum.by_day} avg={avg} dataKey={m} todayKey={isCurrent ? dayKey(new Date()) : null} />
          </div>
        </div>
      )}

      {sum && sum.count > 0 && (
        <div class="tiles">
          <div class="tile">
            <div class="tile-label">{t('per_day')}</div>
            <div class="tile-value num">{money(avg, { whole: true })}</div>
          </div>
          <div class="tile">
            <div class="tile-label">{t('ops')}</div>
            <div class="tile-value num">{sum.count}</div>
          </div>
          {sum.biggest && (
            <div class="tile wide">
              <div class="tile-label">{t('biggest')}</div>
              <div class="tile-row">
                <CatIcon emoji={sum.biggest.category_emoji} color={sum.biggest.category_color} name={sum.biggest.category_name} size={32} />
                <div class="tile-main">
                  <div class="tile-title">{sum.biggest.note || sum.biggest.category_name || t('no_category')}</div>
                  <div class="tile-sub">{shortDate(sum.biggest.occurred_at)}</div>
                </div>
                <div class="tile-value num">{money(sum.biggest.amount, { whole: true })}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {appConfig.value.has_bot && sum && sum.count > 0 && (
        <button class="btn-secondary pressable report-btn" onClick={sendReport}>
          <Icon name="send" size={18} stroke={2.2} />
          {t('send_report')}
        </button>
      )}
    </ScrollPage>
  );
}
