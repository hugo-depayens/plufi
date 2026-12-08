// Package i18n holds the bot's texts and money/date formatting (ru, en).
package i18n

import (
	"fmt"
	"strings"
	"time"
)

var symbols = map[string]string{
	"RUB": "₽", "USD": "$", "EUR": "€", "KZT": "₸", "UAH": "₴", "BYN": "Br", "KGS": "сом", "TJS": "SM",
	"GEL": "₾", "TRY": "₺", "GBP": "£", "CNY": "¥", "AED": "AED", "KRW": "₩", "JPY": "¥",
}

func Symbol(currency string) string {
	return SymbolIn(currency, "ru")
}

func SymbolIn(currency, lang string) string {
	if currency == "UZS" {
		if lang == "en" {
			return "so'm"
		}
		return "сум"
	}
	if s, ok := symbols[currency]; ok {
		return s
	}
	return currency
}

// Money formats an amount in minor units: 1234550 → "12 345,50 ₽" (ru) or "12,345.50 ₽" (en).
// Kopecks are shown only when present.
func Money(minor int64, currency, lang string) string {
	neg := minor < 0
	if neg {
		minor = -minor
	}
	whole, frac := minor/100, minor%100
	sep, dec := " ", ","
	if lang == "en" {
		sep, dec = ",", "."
	}
	s := groupDigits(whole, sep)
	if frac != 0 {
		s += fmt.Sprintf("%s%02d", dec, frac)
	}
	sym := SymbolIn(currency, lang)
	if lang == "en" && (sym == "$" || sym == "€" || sym == "£") {
		s = sym + s
	} else {
		s += " " + sym
	}
	if neg {
		s = "−" + s
	}
	return s
}

func groupDigits(n int64, sep string) string {
	s := fmt.Sprint(n)
	if len(s) <= 3 {
		return s
	}
	var b strings.Builder
	pre := len(s) % 3
	if pre > 0 {
		b.WriteString(s[:pre])
	}
	for i := pre; i < len(s); i += 3 {
		if b.Len() > 0 {
			b.WriteString(sep)
		}
		b.WriteString(s[i : i+3])
	}
	return b.String()
}

var monthsRu = []string{"январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"}

// MonthTitle → "Декабрь 2026" / "December 2026".
func MonthTitle(t time.Time, lang string) string {
	if lang == "en" {
		return t.Format("January 2006")
	}
	m := monthsRu[t.Month()-1]
	return strings.ToUpper(m[:2]) + m[2:] + " " + fmt.Sprint(t.Year())
}

var texts = map[string][2]string{ // key → {ru, en}
	"welcome": {
		"Привет, %s! 👋\n\nЯ <b>Plufi</b> — твой личный учёт денег.\n\n" +
			"✍️ Пиши трату прямо сюда: <code>35000 кофе</code> или <code>$25 такси</code>\n" +
			"💰 Доход — с плюсом: <code>+15000000 зарплата</code>\n" +
			"📊 /report — отчёт за месяц",
		"Hi, %s! 👋\n\nI'm <b>Plufi</b>, your personal money tracker.\n\n" +
			"✍️ Write an expense right here: <code>35000 coffee</code> or <code>$25 taxi</code>\n" +
			"💰 Income starts with a plus: <code>+15000000 salary</code>\n" +
			"📊 /report — monthly report",
	},
	"welcome_app": {"\n\nА удобнее всего — в приложении 👇", "\n\nThe app is the comfiest way 👇"},
	"open_app":    {"Открыть Plufi", "Open Plufi"},
	"menu_button": {"Plufi", "Plufi"},
	"ask_password": {
		"Привет, %s! 👋\n\nPlufi пока работает по приглашениям 🔒\nОтправь пароль доступа одним сообщением. Ввести его нужно только один раз.",
		"Hi, %s! 👋\n\nPlufi is invite-only for now 🔒\nSend the access password as one message. You only need to do it once.",
	},
	"wait_admin": {
		"Plufi пока работает по приглашениям 🔒\nЯ передал запрос администратору и напишу, когда доступ откроют.",
		"Plufi is invite-only for now 🔒\nI've passed your request to the admin and will message you once you're in.",
	},
	"wrong_password":    {"Пароль не подошёл. Осталось попыток: %d", "Wrong password. Attempts left: %d"},
	"too_many":          {"Слишком много попыток. Попробуй через час.", "Too many attempts. Try again in an hour."},
	"access_blocked":    {"Доступ к Plufi закрыт 🔒", "Your access to Plufi is closed 🔒"},
	"access_granted":    {"🎉 Доступ открыт!\n\n", "🎉 You're in!\n\n"},
	"no_access":         {"Сначала нужен доступ: отправь пароль сообщением", "You need access first: send the password as a message"},
	"admin_new":         {"🆕 %s хочет пользоваться Plufi", "🆕 %s wants to use Plufi"},
	"admin_joined_pw":   {"🔑 %s вошёл по паролю", "🔑 %s got in with the password"},
	"admin_joined_open": {"👋 %s присоединился (открытый доступ)", "👋 %s joined (open access)"},
	"admin_let_in":      {"✅ Пустить", "✅ Let in"},
	"admin_decline":     {"🚫 Отклонить", "🚫 Decline"},
	"admin_granted":     {"✅ Доступ выдан: %s", "✅ Access granted: %s"},
	"admin_blocked":     {"🚫 Доступ закрыт: %s", "🚫 Access closed: %s"},
	"help":              {"Пиши суммы прямо в чат:\n<code>35000 кофе</code> — расход\n<code>$25 такси</code> — в долларах, по курсу ЦБ\n<code>+15000000 зарплата</code> — доход\n\n/report — отчёт за текущий месяц\n/report 2026-11 — за конкретный месяц\n/today — траты за сегодня", "Write amounts right in the chat:\n<code>35000 coffee</code> — expense\n<code>$25 taxi</code> — in dollars, at the central bank rate\n<code>+15000000 salary</code> — income\n\n/report — this month's report\n/report 2026-11 — a specific month\n/today — today's spending"},
	"not_understood":    {"Не понял 🤔 Напиши сумму и категорию, например <code>35000 кофе</code>", "I didn't get that 🤔 Write an amount and a category, e.g. <code>35000 coffee</code>"},
	"pick_category":     {"%s — в какую категорию?", "%s — which category?"},
	"create_cat":        {"➕ Создать «%s»", "➕ Create “%s”"},
	"saved":             {"✅ %s · %s", "✅ %s · %s"},
	"undo":              {"↩️ Отменить", "↩️ Undo"},
	"undone":            {"Отменено", "Undone"},
	"expired":           {"Запрос устарел, напиши сумму ещё раз", "This request expired, send the amount again"},
	"cmd_start":         {"Начать", "Start"},
	"cmd_report":        {"Отчёт за месяц", "Monthly report"},
	"cmd_today":         {"Траты за сегодня", "Today's spending"},
	"cmd_help":          {"Как пользоваться", "How to use"},
	"today_none":        {"Сегодня трат нет 🌿", "No spending today 🌿"},
	"today_title":       {"<b>Сегодня</b> · потрачено %s", "<b>Today</b> · spent %s"},
	"no_category":       {"Без категории", "No category"},
	"debt":              {"Долг", "Debt"},
	"no_rate":           {"Курс ЦБ пока не загружен, попробуй через минуту", "The exchange rate isn't loaded yet, try again in a minute"},
	"export_caption":    {"Plufi · все операции", "Plufi · all transactions"},

	"report_title":         {"📊 <b>%s</b>", "📊 <b>%s</b>"},
	"report_empty":         {"За этот месяц операций нет.", "No transactions this month."},
	"report_expense":       {"Расходы: <b>%s</b>", "Spent: <b>%s</b>"},
	"report_income":        {"Доходы: <b>%s</b>", "Earned: <b>%s</b>"},
	"report_saved":         {"Осталось: <b>%s</b>", "Left over: <b>%s</b>"},
	"report_overspent":     {"Перерасход: <b>%s</b>", "Overspent: <b>%s</b>"},
	"report_avg":           {"В среднем в день: %s", "Daily average: %s"},
	"report_vs_prev":       {"К прошлому месяцу: %s", "vs last month: %s"},
	"report_top":           {"<b>Куда ушли деньги</b>", "<b>Where the money went</b>"},
	"report_biggest":       {"Самая крупная трата: %s — %s", "Biggest expense: %s — %s"},
	"report_debts":         {"Долги: должен %s, должны мне %s", "Debts: you owe %s, owed to you %s"},
	"report_monthly_intro": {"Месяц закрыт! Вот как он прошёл 👇", "Month closed! Here's how it went 👇"},
}

func T(lang, key string, args ...any) string {
	t, ok := texts[key]
	if !ok {
		return key
	}
	s := t[0]
	if lang == "en" {
		s = t[1]
	}
	if len(args) > 0 {
		return fmt.Sprintf(s, args...)
	}
	return s
}
