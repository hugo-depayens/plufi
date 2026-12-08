import { useState } from 'preact/hooks';
import { user, appConfig, categories, updateUser, pushPage, openSheet, invalidate, toast, rates } from '../lib/store.js';
import { api } from '../lib/api.js';
import { t, lang } from '../lib/i18n.js';
import { haptic, inTelegram, tgUser } from '../lib/telegram.js';
import { currencySymbol, numberText, shortDate } from '../lib/format.js';
import { guessEmoji } from '../lib/emoji.js';
import { ScrollPage } from '../components/Navigation.jsx';
import { Group, Cell, Switch, CatIcon } from '../components/Ui.jsx';
import { Segmented } from '../components/Segmented.jsx';
import { SwipeRow } from '../components/SwipeRow.jsx';
import { Icon } from '../components/Icon.jsx';
import { AdminPage } from './Admin.jsx';

const CURRENCY_NAMES = {
  UZS: ['Узбекский сум', 'Uzbekistani som'], USD: ['Доллар США', 'US dollar'], EUR: ['Евро', 'Euro'],
  RUB: ['Российский рубль', 'Russian ruble'], KZT: ['Казахстанский тенге', 'Kazakhstani tenge'],
  KGS: ['Киргизский сом', 'Kyrgyz som'], TJS: ['Таджикский сомони', 'Tajikistani somoni'],
  GBP: ['Фунт стерлингов', 'British pound'], CNY: ['Китайский юань', 'Chinese yuan'], TRY: ['Турецкая лира', 'Turkish lira'],
  AED: ['Дирхам ОАЭ', 'UAE dirham'], KRW: ['Южнокорейская вона', 'South Korean won'], JPY: ['Японская иена', 'Japanese yen'],
  GEL: ['Грузинский лари', 'Georgian lari'], BYN: ['Белорусский рубль', 'Belarusian ruble'], UAH: ['Украинская гривна', 'Ukrainian hryvnia'],
};
const curName = (c) => (CURRENCY_NAMES[c] || [c, c])[lang.value === 'en' ? 1 : 0];

const PALETTE = ['#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#00C7BE', '#30B0C7', '#32ADE6', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55', '#A2845E', '#8E8E93'];

function CurrencySheet({ close, field = 'currency' }) {
  const cur = user.value[field];
  return (
    <div class="list-sheet">
      <div class="list-sheet-title">{t(field)}</div>
      <div class="sheet-scroll list-sheet-body">
        <div class="group-body">
          {appConfig.value.currencies.map((c) => (
            <Cell
              key={c}
              icon={<span class="cur-sym">{currencySymbol(c)}</span>}
              iconBg="var(--fill)"
              title={curName(c)}
              subtitle={c}
              onClick={async () => {
                haptic.select();
                close();
                if (c !== cur) await updateUser({ [field]: c }).catch(() => toast(t('error')));
              }}
            >
              {c === cur && <Icon name="check" size={20} stroke={2.6} class="check-mark" />}
            </Cell>
          ))}
        </div>
      </div>
    </div>
  );
}

function CategoryEditSheet({ close, cat, kind }) {
  const [name, setName] = useState(cat?.name || '');
  const [emoji, setEmoji] = useState(cat?.emoji || '');
  const [color, setColor] = useState(cat?.color || PALETTE[(categories.value.length * 5) % PALETTE.length]);
  const [busy, setBusy] = useState(false);
  const shownEmoji = emoji || guessEmoji(name);

  const save = async () => {
    if (!name.trim() || busy) {
      haptic.error();
      return;
    }
    setBusy(true);
    try {
      const body = { name: name.trim(), emoji: shownEmoji, color };
      if (cat) await api.patch(`/categories/${cat.id}`, body);
      else await api.post('/categories', { ...body, kind });
      haptic.success();
      invalidate();
      close(true);
    } catch (e) {
      haptic.error();
      toast(e.status === 409 ? '⚠️ ' + name : t('error'));
      setBusy(false);
    }
  };

  return (
    <div class="cat-edit">
      <div class="sheet-header">
        <button class="sheet-header-btn left" onClick={() => close()}>{t('cancel')}</button>
        <div class="sheet-title">{cat ? t('edit') : t('new_category')}</div>
        <button class="sheet-header-btn right" disabled={!name.trim()} onClick={save}>{t('done')}</button>
      </div>
      <div class="cat-edit-preview">
        <CatIcon emoji={shownEmoji} color={color} name={name} size={84} />
      </div>
      <div class="group-body form">
        <label class="form-row">
          <span>{t('name')}</span>
          <input value={name} maxLength={64} placeholder={t('name')} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <label class="form-row">
          <span>{t('emoji')}</span>
          <input
            value={emoji}
            placeholder={guessEmoji(name) || '🙂'}
            onInput={(e) => setEmoji([...e.currentTarget.value].slice(-2).join('').trim())}
          />
        </label>
      </div>
      <div class="palette">
        {PALETTE.map((c) => (
          <button
            key={c}
            class={`swatch ${c === color ? 'on' : ''}`}
            style={{ '--c': c }}
            onClick={() => {
              haptic.select();
              setColor(c);
            }}
            aria-label={c}
          />
        ))}
      </div>
    </div>
  );
}

function CategoriesPage() {
  const [kind, setKind] = useState('expense');
  const list = categories.value.filter((c) => c.kind === kind);
  const active = list.filter((c) => !c.archived);
  const archived = list.filter((c) => c.archived);

  const remove = async (c) => {
    const r = await api.del(`/categories/${c.id}`);
    invalidate();
    toast(r.archived ? t('cat_archived') : t('deleted'), {
      icon: r.archived ? 'archive' : 'trash',
      action: r.archived ? t('restore') : undefined,
      onAction: async () => {
        await api.patch(`/categories/${c.id}`, { archived: false });
        invalidate();
      },
    });
  };

  return (
    <div class="page-scroll pushed-scroll">
      <div class="large-title-row">
        <h1 class="large-title">{t('categories')}</h1>
        <button class="title-action pressable" onClick={() => openSheet(CategoryEditSheet, { kind })} aria-label={t('add')}>
          <Icon name="plus" size={22} stroke={2.6} />
        </button>
      </div>
      <Segmented
        class="stats-kind"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'expense', label: t('cat_expense') },
          { value: 'income', label: t('cat_income') },
        ]}
      />
      <div class="group">
        <div class="group-body">
          {active.map((c) => (
            <SwipeRow key={c.id} id={`cat${c.id}`} onDelete={() => remove(c)} onClick={() => openSheet(CategoryEditSheet, { cat: c })}>
              <div class="cell">
                <CatIcon emoji={c.emoji} color={c.color} name={c.name} size={32} />
                <span class="cell-main">
                  <span class="cell-title">{c.name}</span>
                </span>
                <Icon name="chevronRight" size={16} stroke={2.4} class="cell-chevron" />
              </div>
            </SwipeRow>
          ))}
        </div>
      </div>
      {archived.length > 0 && (
        <Group title={t('archived')}>
          {archived.map((c) => (
            <Cell
              key={c.id}
              icon={<CatIcon emoji={c.emoji} color={c.color} name={c.name} size={32} />}
              title={c.name}
              class="archived"
              onClick={async () => {
                haptic.tap();
                await api.patch(`/categories/${c.id}`, { archived: false });
                invalidate();
              }}
            >
              <span class="cell-link">{t('restore')}</span>
            </Cell>
          ))}
        </Group>
      )}
    </div>
  );
}

export function Settings() {
  const u = user.value;
  if (!u) return null;
  const photo = u.photo_url || tgUser?.photo_url;
  const fullName = [u.first_name, u.last_name].filter(Boolean).join(' ') || 'Plufi';

  const exportData = async () => {
    haptic.tap();
    try {
      if (appConfig.value.has_bot && inTelegram) {
        await api.post('/export/send');
        haptic.success();
        toast(t('export_sent'), { icon: 'send' });
      } else {
        const blob = await api.get('/export.csv');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `plufi-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } catch {
      haptic.error();
      toast(t('error'), { icon: 'info' });
    }
  };

  const second = u.second_currency || 'USD';
  const rateCur = u.currency === 'UZS' ? (second === 'UZS' ? 'USD' : second) : u.currency;
  const q = rates.value?.rates?.[rateCur];

  const set = (patch) => {
    haptic.select();
    if (patch.theme) document.documentElement.classList.add('theme-anim');
    updateUser(patch).catch(() => toast(t('error')));
    setTimeout(() => document.documentElement.classList.remove('theme-anim'), 450);
  };

  return (
    <ScrollPage title={t('settings')}>
      <div class="profile card">
        {photo ? <img class="profile-photo" src={photo} alt="" /> : <span class="profile-photo initials">{fullName[0]}</span>}
        <div>
          <div class="profile-name">{fullName}</div>
          <div class="muted">{u.username ? `@${u.username}` : `ID ${u.id}`}</div>
        </div>
      </div>

      <Group title={t('appearance')}>
        <div class="cell cell-stack">
          <div class="cell-row-title">
            <span class="cell-icon" style={{ background: 'var(--cobalt)' }}><Icon name="moon" size={17} stroke={2.2} /></span>
            {t('theme')}
          </div>
          <Segmented
            value={u.theme}
            onChange={(v) => set({ theme: v })}
            options={[
              { value: 'system', label: t('theme_system') },
              { value: 'light', label: t('theme_light') },
              { value: 'dark', label: t('theme_dark') },
            ]}
          />
        </div>
        <div class="cell cell-stack">
          <div class="cell-row-title">
            <span class="cell-icon" style={{ background: 'var(--turquoise)' }}><Icon name="globe" size={17} stroke={2.2} /></span>
            {t('language')}
          </div>
          <Segmented
            value={u.language}
            onChange={(v) => set({ language: v })}
            options={[
              { value: 'ru', label: 'Русский' },
              { value: 'en', label: 'English' },
            ]}
          />
        </div>
      </Group>

      <Group>
        <Cell
          icon="wallet"
          iconBg="var(--turquoise)"
          title={t('currency')}
          value={curName(u.currency)}
          chevron
          onClick={() => openSheet(CurrencySheet)}
        />
        <Cell
          icon="repeat"
          iconBg="var(--cobalt)"
          title={t('second_currency')}
          value={second}
          chevron
          onClick={() => openSheet(CurrencySheet, { field: 'second_currency' })}
        />
        {q && (
          <Cell
            icon="trend"
            iconBg="var(--saffron)"
            title={t('cbu_rate')}
            subtitle={t('cbu_source', { date: shortDate(rates.value.date) })}
          >
            <span class="rate-value num">
              {`${numberText(q.rate, 2)} ${currencySymbol('UZS')}`}
              {q.diff ? <span class={`rate-diff ${q.diff > 0 ? 'up' : 'down'}`}>{`${q.diff > 0 ? '+' : '−'}${numberText(Math.abs(q.diff), 2)}`}</span> : null}
            </span>
          </Cell>
        )}
      </Group>

      <Group>
        <Cell
          icon="tag"
          iconBg="var(--saffron)"
          title={t('categories')}
          value={String(categories.value.filter((c) => !c.archived).length)}
          chevron
          onClick={() => {
            haptic.tap();
            pushPage(CategoriesPage, { backLabel: t('settings') });
          }}
        />
        <Cell icon="bell" iconBg="var(--pomegranate)" title={t('monthly_report')} subtitle={t('monthly_report_hint')}>
          <Switch checked={u.monthly_report} onChange={(v) => set({ monthly_report: v })} />
        </Cell>
        <Cell icon="clock" iconBg="#7a8199" title={t('timezone')} value={u.timezone.replace(/_/g, ' ')} />
      </Group>

      {u.is_admin && (
        <Group>
          <Cell
            icon="shield"
            iconBg="var(--cobalt)"
            title={t('admin')}
            chevron
            onClick={() => {
              haptic.tap();
              pushPage(AdminPage, { backLabel: t('settings') });
            }}
          />
        </Group>
      )}

      <Group title={t('data')}>
        <Cell icon="download" iconBg="var(--turquoise)" title={t('export_csv')} chevron onClick={exportData} />
      </Group>

      <Group title={t('about')} footer={t('about_footer', { v: appConfig.value.version })}>
        <Cell icon="sparkle" iconBg="var(--cobalt)" title="Plufi" value={appConfig.value.version} />
      </Group>
    </ScrollPage>
  );
}
