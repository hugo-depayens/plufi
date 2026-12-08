import { signal, computed } from '@preact/signals';

export const lang = signal('ru');
export const locale = computed(() => (lang.value === 'en' ? 'en-US' : 'ru-RU'));

const dict = {
  ru: {
    home: 'Главная', stats: 'Аналитика', debts: 'Долги', settings: 'Настройки',
    spent_in: 'Потрачено в {month}', earned: 'Доход', left: 'Остаток', balance: 'Баланс',
    today: 'Сегодня', yesterday: 'Вчера',
    expense: 'Расход', income: 'Доход', expenses: 'Расходы', incomes: 'Доходы',
    add: 'Добавить', save: 'Сохранить', cancel: 'Отмена', delete: 'Удалить', done: 'Готово', edit: 'Изменить',
    undo: 'Отменить', deleted: 'Удалено', saved: 'Сохранено',
    note: 'Заметка', note_ph: 'Комментарий', category: 'Категория',
    search_or_create: 'Найти или создать', create_x: 'Создать «{x}»', new_category: 'Новая',
    pick_category: 'Выберите категорию', enter_amount: 'Введите сумму',
    empty_title: 'Пока пусто', empty_text: 'Нажмите «+», чтобы записать первую трату.\nИли напишите боту: 35000 кофе',
    no_category: 'Без категории',
    debt_label: 'Долг: {name}',
    you_owe: 'Я должен', owed_to_you: 'Мне должны', owe_short: 'Вы должны {x}', owed_short: 'Вам должны {x}',
    debt_new: 'Новый долг', debt_borrowed: 'Я взял в долг', debt_lent: 'Я дал в долг',
    who: 'Кто', who_ph: 'Имя', amount: 'Сумма', due: 'Вернуть до', no_due: 'Без срока',
    record_tx: 'Учесть в балансе', record_tx_hint_borrowed: 'Сумма придёт как доход, возвраты — как расходы',
    record_tx_hint_lent: 'Сумма уйдёт как расход, возвраты — как доходы',
    remaining: 'Осталось', paid_x_of_y: '{x} из {y}', repay: 'Внести платёж', collect: 'Получить возврат',
    close_debt: 'Закрыть долг', reopen_debt: 'Открыть снова', delete_debt: 'Удалить долг',
    delete_debt_q: 'Удалить долг и все его платежи?', overdue: 'Просрочен', due_in: 'до {date}', closed: 'Закрыт',
    debts_empty: 'Долгов нет', debts_empty_text: 'И это прекрасно ✨', active: 'Активные', history_closed: 'Закрытые',
    payments: 'История', payment: 'Платёж', took: 'Взял', gave: 'Дал', returned: 'Вернул', got_back: 'Вернули',
    month_vs: 'к прошлому месяцу', per_day: 'В среднем в день', biggest: 'Крупнейшая трата', ops: 'Операций',
    by_category: 'По категориям', by_day: 'По дням', no_data: 'Нет данных за этот месяц', total: 'Всего',
    send_report: 'Прислать отчёт в чат', report_sent: 'Отчёт отправлен в чат', avg: 'среднее',
    appearance: 'Оформление', theme: 'Тема', theme_system: 'Авто', theme_light: 'Светлая', theme_dark: 'Тёмная',
    second_currency: 'Пересчитывать в', second_hint: 'Сумма «≈» рядом с итогами и быстрый ввод в этой валюте',
    cbu_rate: 'Курс ЦБ', cbu_source: 'ЦБ РУз, {date}', about_footer: 'Plufi {v}. Открытый код, лицензия MIT',
    language: 'Язык', currency: 'Валюта', categories: 'Категории', monthly_report: 'Отчёт в конце месяца',
    monthly_report_hint: 'Бот пришлёт итоги 1-го числа', data: 'Данные', export_csv: 'Экспорт в CSV',
    export_sent: 'Файл отправлен в чат', about: 'О приложении', source: 'Исходный код', version: 'Версия',
    timezone: 'Часовой пояс',
    cat_expense: 'Расходы', cat_income: 'Доходы', archived: 'Архив', name: 'Название', emoji: 'Иконка', color: 'Цвет',
    cat_delete_q: 'Удалить категорию?', cat_archived: 'Категория в архиве — история сохранена', restore: 'Вернуть',
    edit_tx: 'Операция', delete_tx: 'Удалить операцию', date: 'Дата', other_date: 'Дата…',
    months: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
    weekdays_short: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
    prev_month: 'Предыдущий месяц', next_month: 'Следующий месяц', to_today: 'К сегодняшнему дню',
    ops_count: ['{n} операция', '{n} операции', '{n} операций'],
    error: 'Что-то пошло не так', offline: 'Нет связи с сервером', retry: 'Повторить',
    dev_banner: 'Режим разработки — вне Telegram',
    admin: 'Админ-панель', adm_who_gets_in: 'Кто может войти', adm_mode_invite: 'По приглашению', adm_mode_open: 'Все желающие',
    adm_invite_text: 'Новый человек один раз отправляет боту пароль из .env. Ещё можно пустить вручную: здесь или кнопкой в уведомлении бота.',
    adm_invite_nopw_text: 'Пароль не задан, поэтому пускаете только вы: здесь или кнопкой в уведомлении бота.',
    adm_open_text: 'Любой, кто напишет боту, сразу получает доступ. Закрытые вручную аккаунты остаются закрытыми.',
    adm_open_on: 'Доступ открыт для всех', adm_open_off: 'Вход только по приглашению',
    adm_people: ['человек с доступом', 'человека с доступом', 'человек с доступом'],
    adm_waiting_n: 'ждут: {n}', adm_today_n: 'сегодня: {n}', adm_active_7d: 'активны за 7 дней', adm_records_30d: 'записей за 30 дней',
    adm_via_bot: 'записей через бота', adm_rest_app: 'остальные в приложении', adm_activity: 'Записи по дням',
    adm_records: ['{n} запись', '{n} записи', '{n} записей'],
    adm_pending: 'Ждут доступа', adm_users: 'С доступом', adm_blocked: 'Доступ закрыт',
    adm_privacy: 'Здесь только счётчики. Суммы, заметки и категории людей админу не видны.',
    adm_wrote: 'написал(а) боту {when}', adm_not_in_yet: 'ещё не открывал(а)', adm_categories: 'категорий', adm_never: 'ещё не было', adm_admin: 'админ',
    adm_let_in: 'Пустить', adm_decline: 'Отклонить', adm_block: 'Закрыть доступ', adm_unblock: 'Вернуть доступ',
    adm_granted_toast: '{name}: доступ открыт', adm_blocked_toast: '{name}: доступ закрыт',
    adm_st_granted: 'С доступом', adm_st_pending: 'Ждёт доступа', adm_st_blocked: 'Доступ закрыт',
    adm_via_password: 'по паролю', adm_via_admin: 'выдан вручную', adm_via_open: 'в открытом режиме', adm_via_owner: 'администратор', adm_via_legacy: 'до паролей',
    adm_records_all: 'записей всего', adm_active_days: 'активных дней из 30', adm_opens: 'открытий приложения', adm_msgs: 'сообщений боту',
    adm_open_debts: 'открытых долгов', adm_debts_total: 'всего {n}', adm_joined: 'В Plufi с', adm_last_seen: 'Последний визит', adm_last_record: 'Последняя запись',
    locked_title: 'Нужен доступ', locked_text: 'Отправьте боту пароль одним сообщением. Это нужно сделать один раз, потом приложение откроется само.',
    locked_wait: 'Вход по приглашению. Запрос уже у администратора, бот напишет, когда доступ откроют.',
    blocked_title: 'Доступ закрыт', blocked_text: 'Администратор закрыл доступ для этого аккаунта.',
    open_bot: 'Открыть чат с ботом', check_again: 'Проверить снова',
    hello: 'Привет, {name}', open_in_tg: 'Откройте приложение через бота в Telegram',
  },
  en: {
    home: 'Home', stats: 'Insights', debts: 'Debts', settings: 'Settings',
    spent_in: 'Spent in {month}', earned: 'Income', left: 'Left', balance: 'Balance',
    today: 'Today', yesterday: 'Yesterday',
    expense: 'Expense', income: 'Income', expenses: 'Expenses', incomes: 'Income',
    add: 'Add', save: 'Save', cancel: 'Cancel', delete: 'Delete', done: 'Done', edit: 'Edit',
    undo: 'Undo', deleted: 'Deleted', saved: 'Saved',
    note: 'Note', note_ph: 'Comment', category: 'Category',
    search_or_create: 'Find or create', create_x: 'Create “{x}”', new_category: 'New',
    pick_category: 'Pick a category', enter_amount: 'Enter an amount',
    empty_title: 'Nothing here yet', empty_text: 'Tap “+” to log your first expense.\nOr text the bot: 4.5 coffee',
    no_category: 'No category',
    debt_label: 'Debt: {name}',
    you_owe: 'I owe', owed_to_you: 'Owed to me', owe_short: 'You owe {x}', owed_short: 'You are owed {x}',
    debt_new: 'New debt', debt_borrowed: 'I borrowed', debt_lent: 'I lent',
    who: 'Who', who_ph: 'Name', amount: 'Amount', due: 'Due', no_due: 'No due date',
    record_tx: 'Count in balance', record_tx_hint_borrowed: 'The amount comes in as income, repayments go out as expenses',
    record_tx_hint_lent: 'The amount goes out as an expense, returns come in as income',
    remaining: 'Remaining', paid_x_of_y: '{x} of {y}', repay: 'Make a payment', collect: 'Record a return',
    close_debt: 'Close debt', reopen_debt: 'Reopen', delete_debt: 'Delete debt',
    delete_debt_q: 'Delete this debt and all its payments?', overdue: 'Overdue', due_in: 'by {date}', closed: 'Closed',
    debts_empty: 'No debts', debts_empty_text: 'And that’s great ✨', active: 'Active', history_closed: 'Closed',
    payments: 'History', payment: 'Payment', took: 'Borrowed', gave: 'Lent', returned: 'Repaid', got_back: 'Returned',
    month_vs: 'vs last month', per_day: 'Daily average', biggest: 'Biggest expense', ops: 'Transactions',
    by_category: 'By category', by_day: 'By day', no_data: 'No data for this month', total: 'Total',
    send_report: 'Send report to chat', report_sent: 'Report sent to the chat', avg: 'average',
    appearance: 'Appearance', theme: 'Theme', theme_system: 'Auto', theme_light: 'Light', theme_dark: 'Dark',
    second_currency: 'Convert to', second_hint: 'The “≈” amount next to totals and quick entry in this currency',
    cbu_rate: 'CBU rate', cbu_source: 'CBU, {date}', about_footer: 'Plufi {v}. Open source, MIT license',
    language: 'Language', currency: 'Currency', categories: 'Categories', monthly_report: 'Month-end report',
    monthly_report_hint: 'The bot sends a summary on the 1st', data: 'Data', export_csv: 'Export to CSV',
    export_sent: 'File sent to the chat', about: 'About', source: 'Source code', version: 'Version',
    timezone: 'Time zone',
    cat_expense: 'Expenses', cat_income: 'Income', archived: 'Archived', name: 'Name', emoji: 'Icon', color: 'Color',
    cat_delete_q: 'Delete this category?', cat_archived: 'Category archived — history is kept', restore: 'Restore',
    edit_tx: 'Transaction', delete_tx: 'Delete transaction', date: 'Date', other_date: 'Date…',
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    weekdays_short: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
    prev_month: 'Previous month', next_month: 'Next month', to_today: 'Back to today',
    ops_count: ['{n} transaction', '{n} transactions'],
    error: 'Something went wrong', offline: 'Can’t reach the server', retry: 'Retry',
    dev_banner: 'Dev mode — outside Telegram',
    admin: 'Admin panel', adm_who_gets_in: 'Who can get in', adm_mode_invite: 'Invite only', adm_mode_open: 'Everyone',
    adm_invite_text: 'A new person sends the password from .env to the bot once. You can also let people in by hand, here or from the bot notification.',
    adm_invite_nopw_text: 'No password is set, so only you let people in: here or from the bot notification.',
    adm_open_text: 'Anyone who writes to the bot gets in right away. Accounts you closed stay closed.',
    adm_open_on: 'Open to everyone', adm_open_off: 'Invite only',
    adm_people: ['person with access', 'people with access'],
    adm_waiting_n: 'waiting: {n}', adm_today_n: 'today: {n}', adm_active_7d: 'active in 7 days', adm_records_30d: 'records in 30 days',
    adm_via_bot: 'records via the bot', adm_rest_app: 'the rest in the app', adm_activity: 'Records per day',
    adm_records: ['{n} record', '{n} records'],
    adm_pending: 'Waiting for access', adm_users: 'With access', adm_blocked: 'Access closed',
    adm_privacy: 'Counters only. Amounts, notes and categories stay private.',
    adm_wrote: 'wrote to the bot {when}', adm_not_in_yet: 'not opened yet', adm_categories: 'categories', adm_never: 'not yet', adm_admin: 'admin',
    adm_let_in: 'Let in', adm_decline: 'Decline', adm_block: 'Close access', adm_unblock: 'Restore access',
    adm_granted_toast: '{name} is in', adm_blocked_toast: '{name}: access closed',
    adm_st_granted: 'Has access', adm_st_pending: 'Waiting', adm_st_blocked: 'Access closed',
    adm_via_password: 'with the password', adm_via_admin: 'let in by hand', adm_via_open: 'in open mode', adm_via_owner: 'admin', adm_via_legacy: 'before passwords',
    adm_records_all: 'records in total', adm_active_days: 'active days of 30', adm_opens: 'app opens', adm_msgs: 'bot messages',
    adm_open_debts: 'open debts', adm_debts_total: '{n} in total', adm_joined: 'Joined', adm_last_seen: 'Last seen', adm_last_record: 'Last record',
    locked_title: 'Access needed', locked_text: 'Send the password to the bot as one message. You only do it once; after that the app just opens.',
    locked_wait: 'Invite only. Your request is with the admin; the bot will message you once you are in.',
    blocked_title: 'Access closed', blocked_text: 'The admin closed access for this account.',
    open_bot: 'Open the bot chat', check_again: 'Check again',
    hello: 'Hi, {name}', open_in_tg: 'Open the app through the bot in Telegram',
  },
};

function fill(s, vars) {
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : s;
}

export function t(key, vars) {
  const d = dict[lang.value] || dict.ru;
  const s = d[key] ?? dict.ru[key] ?? key;
  return fill(Array.isArray(s) ? s[0] : s, vars);
}

/** A whole list from the dictionary (month names, weekday names). */
export function tl(key) {
  return (dict[lang.value] || dict.ru)[key] ?? dict.ru[key] ?? [];
}

/** Plural form: tn('ops_count', 5) → "5 операций". */
export function tn(key, n) {
  const forms = (dict[lang.value] || dict.ru)[key];
  let i;
  if (lang.value === 'en') i = n === 1 ? 0 : 1;
  else {
    const m10 = n % 10, m100 = n % 100;
    i = m10 === 1 && m100 !== 11 ? 0 : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 1 : 2;
  }
  return fill(forms[i], { n });
}
