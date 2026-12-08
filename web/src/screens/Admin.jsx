import { useQuery, invalidate, openSheet, toast, appConfig } from '../lib/store.js';
import { api } from '../lib/api.js';
import { t, tn, locale } from '../lib/i18n.js';
import { haptic } from '../lib/telegram.js';
import { shortDate, dayKey } from '../lib/format.js';
import { Group, Skeleton } from '../components/Ui.jsx';
import { Segmented } from '../components/Segmented.jsx';
import { DayBars } from '../components/Charts.jsx';
import { Icon } from '../components/Icon.jsx';
import { Avatar } from './Debts.jsx';

/*
 * Admin panel: who has access, how they get in, and how much Plufi is used.
 * Only counters reach this screen; amounts, notes and categories stay private.
 */

const fullName = (u) => [u.first_name, u.last_name].filter(Boolean).join(' ') || (u.username ? `@${u.username}` : `ID ${u.id}`);

/** "сегодня", "вчера", "3 дня назад", "12 нояб." */
function ago(date) {
  if (!date) return t('adm_never');
  const d = new Date(date);
  const days = Math.round((new Date(dayKey(new Date())) - new Date(dayKey(d))) / 864e5);
  if (days <= 0) return t('today').toLowerCase();
  if (days < 7) return new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto' }).format(-days, 'day');
  return shortDate(d);
}

function UserPhoto({ u, size = 40 }) {
  if (u.photo_url) return <img class="adm-photo" src={u.photo_url} alt="" width={size} height={size} style={{ width: `${size}px`, height: `${size}px` }} />;
  return <Avatar name={fullName(u)} size={size} />;
}

async function setAccess(u, access) {
  haptic.medium();
  try {
    await api.post(`/admin/users/${u.id}/access`, { access });
    haptic.success();
    toast(access === 'granted' ? t('adm_granted_toast', { name: fullName(u) }) : t('adm_blocked_toast', { name: fullName(u) }), {
      icon: access === 'granted' ? 'check' : 'lock',
    });
  } catch {
    haptic.error();
    toast(t('error'), { icon: 'info' });
  }
  invalidate();
}

const via = (u) => (u.access_via ? t(`adm_via_${u.access_via}`) : '');

function UserRow({ u }) {
  const meta = u.access === 'pending'
    ? t('adm_wrote', { when: ago(u.created_at) })
    : `${tn('adm_records', u.records)}, ${u.last_seen_at ? ago(u.last_seen_at) : t('adm_not_in_yet')}`;
  return (
    <button class="cell cell-tappable adm-row" onClick={() => { haptic.tap(); openSheet(UserSheet, { id: u.id }); }}>
      <UserPhoto u={u} />
      <span class="cell-main">
        <span class="cell-title">
          {fullName(u)}
          {u.is_admin && <span class="adm-tag">{t('adm_admin')}</span>}
        </span>
        <span class="cell-subtitle">{meta}</span>
      </span>
      {u.access === 'pending' ? (
        <span
          class="adm-let-in pressable"
          role="button"
          onClick={(e) => {
            e.stopPropagation();
            setAccess(u, 'granted');
          }}
        >
          {t('adm_let_in')}
        </span>
      ) : (
        <Icon name="chevronRight" size={16} stroke={2.4} class="cell-chevron" />
      )}
    </button>
  );
}

function Stat({ label, value, hint }) {
  return (
    <div class="adm-stat">
      <div class="adm-stat-value">{value}</div>
      <div class="adm-stat-label">{label}</div>
      {hint && <div class="adm-stat-hint">{hint}</div>}
    </div>
  );
}

export function AdminPage() {
  const { data: o } = useQuery('/admin/overview');
  const { data: users } = useQuery('/admin/users');

  const setMode = async (mode) => {
    haptic.select();
    await api.patch('/admin/settings', { open_access: mode === 'open' });
    toast(mode === 'open' ? t('adm_open_on') : t('adm_open_off'), { icon: mode === 'open' ? 'globe' : 'lock' });
    invalidate();
  };

  const pending = (users || []).filter((u) => u.access === 'pending');
  const granted = (users || []).filter((u) => u.access === 'granted');
  const blocked = (users || []).filter((u) => u.access === 'blocked');
  const botShare = o && o.records_30d ? Math.round((o.bot_records_30d / o.records_30d) * 100) : 0;
  const bot = appConfig.value.bot_username;

  return (
    <div class="page-scroll pushed-scroll admin">
      <div class="large-title-row">
        <h1 class="large-title">{t('admin')}</h1>
      </div>

      <div class="adm-mode card">
        <div class="adm-mode-head">
          <Icon name={o?.open_access ? 'globe' : 'lock'} size={20} stroke={2.2} />
          {t('adm_who_gets_in')}
        </div>
        <Segmented
          value={o ? (o.open_access ? 'open' : 'invite') : 'invite'}
          onChange={setMode}
          options={[
            { value: 'invite', label: t('adm_mode_invite') },
            { value: 'open', label: t('adm_mode_open') },
          ]}
        />
        <p class="adm-mode-text">
          {!o ? ' ' : o.open_access ? t('adm_open_text') : o.password_set ? t('adm_invite_text') : t('adm_invite_nopw_text')}
        </p>
        {bot && <p class="adm-mode-link">t.me/{bot}</p>}
      </div>

      <div class="adm-stats">
        {o ? (
          <>
            <Stat value={o.granted} label={tn('adm_people', o.granted)} hint={o.pending ? t('adm_waiting_n', { n: o.pending }) : null} />
            <Stat value={o.active_7d} label={t('adm_active_7d')} hint={t('adm_today_n', { n: o.active_today })} />
            <Stat value={o.records_30d} label={t('adm_records_30d')} hint={t('adm_today_n', { n: o.records_today })} />
            <Stat value={`${botShare}%`} label={t('adm_via_bot')} hint={t('adm_rest_app')} />
          </>
        ) : (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} h={92} r={20} />)
        )}
      </div>

      {o && (
        <Group title={t('adm_activity')}>
          <div class="adm-chart">
            <DayBars
              days={o.days}
              dataKey="admin"
              todayKey={dayKey(new Date())}
              value={(d) => d.records}
              format={(d) => `${tn('adm_records', d.records)}, ${tn('adm_people', d.active)}`}
            />
          </div>
        </Group>
      )}

      {pending.length > 0 && (
        <Group title={t('adm_pending')}>
          {pending.map((u) => <UserRow key={u.id} u={u} />)}
        </Group>
      )}

      <Group title={t('adm_users')} footer={t('adm_privacy')}>
        {!users
          ? [0, 1, 2].map((i) => (
              <div class="cell" key={i}>
                <Skeleton h={40} w={40} r={20} />
                <span class="cell-main"><Skeleton h={14} w="50%" /></span>
              </div>
            ))
          : granted.map((u) => <UserRow key={u.id} u={u} />)}
      </Group>

      {blocked.length > 0 && (
        <Group title={t('adm_blocked')}>
          {blocked.map((u) => <UserRow key={u.id} u={u} />)}
        </Group>
      )}
    </div>
  );
}

function UserSheet({ id, close }) {
  const { data: u } = useQuery(`/admin/users/${id}`);
  if (!u) return <div class="adm-sheet"><Skeleton h={300} r={20} /></div>;
  const botPct = u.records ? Math.round((u.bot_records / u.records) * 100) : 0;
  const status = { granted: t('adm_st_granted'), pending: t('adm_st_pending'), blocked: t('adm_st_blocked') }[u.access];

  return (
    <div class="adm-sheet sheet-scroll">
      <div class="adm-sheet-head">
        <UserPhoto u={u} size={64} />
        <div class="adm-sheet-name">{fullName(u)}</div>
        <div class="muted">{[u.username && `@${u.username}`, `ID ${u.id}`].filter(Boolean).join(', ')}</div>
        <div class={`adm-status ${u.access}`}>
          {status}
          {u.access === 'granted' && u.access_at && <span>{`${via(u)}, ${shortDate(u.access_at)}`}</span>}
        </div>
      </div>

      <div class="adm-grid">
        <Stat value={u.records} label={t('adm_records_all')} />
        <Stat value={u.records_30d} label={t('adm_records_30d')} />
        <Stat value={`${botPct}%`} label={t('adm_via_bot')} />
        <Stat value={u.active_days_30d} label={t('adm_active_days')} />
        <Stat value={u.opens_30d} label={t('adm_opens')} />
        <Stat value={u.bot_msgs_30d} label={t('adm_msgs')} />
        <Stat value={u.categories} label={t('adm_categories')} />
        <Stat value={u.open_debts} label={t('adm_open_debts')} hint={u.debts ? t('adm_debts_total', { n: u.debts }) : null} />
      </div>

      <div class="adm-dates">
        <div><span>{t('adm_joined')}</span><b>{shortDate(u.created_at)}</b></div>
        <div><span>{t('adm_last_seen')}</span><b>{ago(u.last_seen_at)}</b></div>
        <div><span>{t('adm_last_record')}</span><b>{ago(u.last_record_at)}</b></div>
      </div>

      {!u.is_admin && (
        <div class="adm-actions">
          {u.access === 'granted' ? (
            <button class="btn-secondary danger pressable wide" onClick={async () => { await setAccess(u, 'blocked'); close(); }}>
              <Icon name="lock" size={18} stroke={2.2} /> {t('adm_block')}
            </button>
          ) : (
            <button class="btn-primary pressable wide" onClick={async () => { await setAccess(u, 'granted'); close(); }}>
              <Icon name="check" size={18} stroke={2.6} /> {u.access === 'pending' ? t('adm_let_in') : t('adm_unblock')}
            </button>
          )}
          {u.access === 'pending' && (
            <button class="btn-secondary danger pressable wide" onClick={async () => { await setAccess(u, 'blocked'); close(); }}>
              {t('adm_decline')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
