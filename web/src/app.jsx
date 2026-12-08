import { useEffect, useState } from 'preact/hooks';
import { api } from './lib/api.js';
import { user, appConfig, categories, themePref, openSheet, updateUser, loadRates } from './lib/store.js';
import { lang, t } from './lib/i18n.js';
import { tg, inTelegram, tgUser, systemScheme, onSchemeChange, setChromeColors, haptic } from './lib/telegram.js';
import { Icon } from './components/Icon.jsx';
import { TabPager, TabBar, PageStack } from './components/Navigation.jsx';
import { SheetHost } from './components/Sheet.jsx';
import { KeyboardDone } from './components/KeyboardDone.jsx';
import { Toasts } from './components/Ui.jsx';
import { Home } from './screens/Home.jsx';
import { Stats } from './screens/Stats.jsx';
import { Debts } from './screens/Debts.jsx';
import { Settings } from './screens/Settings.jsx';
import { AddSheet } from './screens/AddSheet.jsx';

function applyTheme(pref) {
  const scheme = pref === 'system' ? systemScheme() : pref;
  const dark = scheme === 'dark';
  document.documentElement.classList.toggle('dark', dark);
  setChromeColors(dark ? '#000000' : '#EEF1F7', dark ? '#15171F' : '#FFFFFF');
}

export function App() {
  const [state, setState] = useState('loading'); // loading | ready | auth | locked | blocked | error
  const pref = themePref.value;

  useEffect(() => {
    applyTheme(pref);
    return onSchemeChange(() => applyTheme(themePref.value));
  }, [pref]);

  const boot = async () => {
    setState('loading');
    try {
      const [cfg, me, cats] = await Promise.all([api.get('/config'), api.get('/me'), api.get('/categories'), loadRates()]);
      appConfig.value = cfg;
      lang.value = me.language;
      document.documentElement.lang = me.language;
      user.value = me;
      categories.value = cats;
      setState('ready');
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && tz !== me.timezone) updateUser({ timezone: tz }).catch(() => {});
    } catch (e) {
      if (e.code === 'no_access') {
        appConfig.value = await api.get('/config').catch(() => appConfig.value);
        setState(e.access === 'blocked' ? 'blocked' : 'locked');
      } else setState(e.status === 401 ? 'auth' : 'error');
    }
  };

  useEffect(() => {
    lang.value = (tgUser?.language_code || navigator.language || 'ru').startsWith('en') ? 'en' : 'ru';
    boot();
    // CBU publishes once a day; an hourly look is plenty for an open Mini App.
    const id = setInterval(loadRates, 60 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const add = () => {
    haptic.medium();
    openSheet(AddSheet, { full: true });
  };

  if (state === 'loading') {
    return (
      <div class="splash">
        <img class="splash-logo" src="/logo.svg" alt="Plufi" />
      </div>
    );
  }
  if (state === 'locked' || state === 'blocked') {
    const bot = appConfig.value.bot_username;
    const blocked = state === 'blocked';
    return (
      <div class="splash locked">
        <div class="lock-badge">
          <Icon name="lock" size={30} stroke={2} />
        </div>
        <div class="locked-title">{blocked ? t('blocked_title') : t('locked_title')}</div>
        <div class="splash-text">{blocked ? t('blocked_text') : t('locked_text')}</div>
        {!blocked && bot && (
          <button
            class="btn-primary pressable"
            onClick={() => {
              haptic.tap();
              if (tg?.openTelegramLink) {
                tg.openTelegramLink(`https://t.me/${bot}`);
                tg.close();
              } else window.open(`https://t.me/${bot}`, '_blank', 'noopener');
            }}
          >
            {t('open_bot')}
          </button>
        )}
        {!blocked && (
          <button class="btn-secondary pressable" onClick={boot}>
            {t('check_again')}
          </button>
        )}
      </div>
    );
  }
  if (state !== 'ready') {
    return (
      <div class="splash">
        <img class="splash-logo" src="/logo.svg" alt="Plufi" />
        <div class="splash-text">{state === 'auth' ? t('open_in_tg') : t('offline')}</div>
        {state === 'error' && (
          <button class="btn-primary pressable" onClick={boot}>
            {t('retry')}
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <div id="under" />
      <div id="shell">
        {!inTelegram && appConfig.value.dev && <div class="dev-banner">{t('dev_banner')}</div>}
        <TabPager>
          {[<Home onAdd={add} />, <Stats />, <Debts />, <Settings />]}
        </TabPager>
        <TabBar onAdd={add} />
        <PageStack />
      </div>
      <SheetHost />
      <KeyboardDone />
      <Toasts />
    </>
  );
}
