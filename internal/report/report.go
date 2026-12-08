// Package report builds monthly reports and sends them on the 1st of every month.
package report

import (
	"context"
	"fmt"
	"html"
	"log/slog"
	"math"
	"strings"
	"time"

	"plufi/internal/fx"
	"plufi/internal/i18n"
	"plufi/internal/store"
	"plufi/internal/tg"
)

// Build renders the month report for u as Telegram HTML.
func Build(ctx context.Context, st *store.Store, rates *fx.Service, u *store.User, month time.Time) (string, bool, error) {
	s, err := st.MonthSummary(ctx, u, month)
	if err != nil {
		return "", false, err
	}
	lang, cur := u.Language, u.Currency
	m := func(v int64) string { return i18n.Money(v, cur, lang) }
	// Totals also get an equivalent in the second currency ("≈ $1 234").
	mm := func(v int64) string {
		s := m(v)
		if u.SecondCurrency != "" && u.SecondCurrency != cur && rates != nil {
			if x, err := rates.Convert(v, cur, u.SecondCurrency); err == nil && x > 0 {
				s += " ≈ " + i18n.Money(x/100*100, u.SecondCurrency, lang)
			}
		}
		return s
	}
	from, _ := store.MonthBounds(month, u.Location())

	var b strings.Builder
	b.WriteString(i18n.T(lang, "report_title", i18n.MonthTitle(from, lang)) + "\n\n")
	if s.Count == 0 {
		b.WriteString(i18n.T(lang, "report_empty"))
		return b.String(), false, nil
	}
	b.WriteString(i18n.T(lang, "report_expense", mm(s.Expense)) + "\n")
	b.WriteString(i18n.T(lang, "report_income", mm(s.Income)) + "\n")
	if diff := s.Income - s.Expense; diff >= 0 {
		b.WriteString(i18n.T(lang, "report_saved", m(diff)) + "\n")
	} else {
		b.WriteString(i18n.T(lang, "report_overspent", m(-diff)) + "\n")
	}
	if s.ElapsedDays > 0 && s.Expense > 0 {
		b.WriteString(i18n.T(lang, "report_avg", m(s.Expense/int64(s.ElapsedDays))) + "\n")
	}
	if s.PrevExpense > 0 {
		pct := math.Round(float64(s.Expense-s.PrevExpense) / float64(s.PrevExpense) * 100)
		sign := "+"
		if pct < 0 {
			sign = "−"
			pct = -pct
		}
		b.WriteString(i18n.T(lang, "report_vs_prev", fmt.Sprintf("%s%.0f%%", sign, pct)) + "\n")
	}

	var cats []store.CategoryTotal
	for _, c := range s.Categories {
		if c.Kind == "expense" && c.Total > 0 {
			cats = append(cats, c)
		}
	}
	if len(cats) > 0 && s.Expense > 0 {
		b.WriteString("\n" + i18n.T(lang, "report_top") + "\n")
		for i, c := range cats {
			if i == 8 {
				break
			}
			name := c.Name
			if name == "" {
				name = i18n.T(lang, "no_category")
			}
			emoji := c.Emoji
			if emoji == "" {
				emoji = "•"
			}
			share := float64(c.Total) / float64(s.Expense)
			fmt.Fprintf(&b, "%s %s — %s · %.0f%%\n<code>%s</code>\n", emoji, html.EscapeString(name), m(c.Total), share*100, bar(share))
		}
	}
	if s.Biggest != nil {
		label := s.Biggest.CategoryName
		if s.Biggest.Note != "" {
			label = s.Biggest.Note
		}
		if label == "" {
			label = i18n.T(lang, "no_category")
		}
		b.WriteString("\n" + i18n.T(lang, "report_biggest", html.EscapeString(label), m(s.Biggest.Amount)) + "\n")
	}
	if o, err := st.Overview(ctx, u); err == nil && (o.Owe > 0 || o.Owed > 0) {
		b.WriteString(i18n.T(lang, "report_debts", m(o.Owe), m(o.Owed)) + "\n")
	}
	return b.String(), true, nil
}

func bar(share float64) string {
	const width = 16
	n := int(math.Round(share * width))
	if n == 0 && share > 0 {
		n = 1
	}
	return strings.Repeat("▓", n) + strings.Repeat("░", width-n)
}

// Scheduler sends last month's report to every user once their local date reaches
// the 1st (after 10:00). It is safe to restart: progress is stored per user.
func Scheduler(ctx context.Context, st *store.Store, rates *fx.Service, bot *tg.Client) {
	tick := time.NewTicker(10 * time.Minute)
	defer tick.Stop()
	for {
		runOnce(ctx, st, rates, bot)
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

func runOnce(ctx context.Context, st *store.Store, rates *fx.Service, bot *tg.Client) {
	users, err := st.UsersWithReports(ctx)
	if err != nil {
		slog.Error("report: list users", "err", err)
		return
	}
	for _, u := range users {
		now := time.Now().In(u.Location())
		prev := now.AddDate(0, 0, -now.Day()) // last day of previous month
		month := prev.Format("2006-01")
		if u.LastReportMonth >= month || (now.Day() == 1 && now.Hour() < 10) {
			continue
		}
		text, hasData, err := Build(ctx, st, rates, u, prev)
		if err != nil {
			slog.Error("report: build", "user", u.ID, "err", err)
			continue
		}
		if hasData {
			_, err = bot.Send(ctx, tg.SendMessage{ChatID: u.ID, ParseMode: "HTML",
				Text: i18n.T(u.Language, "report_monthly_intro") + "\n\n" + text})
			if err != nil {
				slog.Warn("report: send", "user", u.ID, "err", err)
				var te *tg.Error
				if !asTgError(err, &te) || te.Code != 403 { // 403 = user blocked the bot; don't retry forever
					continue
				}
			}
		}
		if err := st.SetLastReportMonth(ctx, u.ID, month); err != nil {
			slog.Error("report: mark sent", "user", u.ID, "err", err)
		}
	}
}

func asTgError(err error, target **tg.Error) bool {
	e, ok := err.(*tg.Error)
	if ok {
		*target = e
	}
	return ok
}
