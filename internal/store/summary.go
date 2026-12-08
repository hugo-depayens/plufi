package store

import (
	"context"
	"time"
)

type CategoryTotal struct {
	CategoryID *int64 `json:"category_id"`
	Kind       string `json:"kind"`
	Name       string `json:"name"`
	Emoji      string `json:"emoji"`
	Color      string `json:"color"`
	Total      int64  `json:"total"`
	Count      int    `json:"count"`
	PrevTotal  int64  `json:"prev_total"`
}

type DayTotal struct {
	Day     string `json:"day"` // YYYY-MM-DD in the user's time zone
	Expense int64  `json:"expense"`
	Income  int64  `json:"income"`
}

type Summary struct {
	Month       string          `json:"month"` // YYYY-MM
	Currency    string          `json:"currency"`
	Income      int64           `json:"income"`
	Expense     int64           `json:"expense"`
	DebtIn      int64           `json:"debt_in"`  // money received from debts (borrowed or returned to you)
	DebtOut     int64           `json:"debt_out"` // money paid for debts (repaid or lent out)
	PrevIncome  int64           `json:"prev_income"`
	PrevExpense int64           `json:"prev_expense"`
	Count       int             `json:"count"`
	Days        int             `json:"days"`         // days in month
	ElapsedDays int             `json:"elapsed_days"` // days counted for averages
	Categories  []CategoryTotal `json:"categories"`
	ByDay       []DayTotal      `json:"by_day"`
	Biggest     *Transaction    `json:"biggest"`
}

// MonthBounds returns [start, end) of the month containing t, in loc.
func MonthBounds(t time.Time, loc *time.Location) (time.Time, time.Time) {
	t = t.In(loc)
	start := time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, loc)
	return start, start.AddDate(0, 1, 0)
}

type totals struct{ income, expense, debtIn, debtOut int64 }

func (s *Store) totals(ctx context.Context, userID int64, from, to time.Time) (totals, int, error) {
	var t totals
	var n int
	err := s.pool.QueryRow(ctx, `
		SELECT
			COALESCE(SUM(amount) FILTER (WHERE kind='income'  AND debt_id IS NULL), 0),
			COALESCE(SUM(amount) FILTER (WHERE kind='expense' AND debt_id IS NULL), 0),
			COALESCE(SUM(amount) FILTER (WHERE kind='income'  AND debt_id IS NOT NULL), 0),
			COALESCE(SUM(amount) FILTER (WHERE kind='expense' AND debt_id IS NOT NULL), 0),
			COUNT(*)
		FROM transactions WHERE user_id=$1 AND occurred_at >= $2 AND occurred_at < $3`,
		userID, from, to).Scan(&t.income, &t.expense, &t.debtIn, &t.debtOut, &n)
	return t, n, err
}

func (s *Store) MonthSummary(ctx context.Context, u *User, month time.Time) (*Summary, error) {
	loc := u.Location()
	from, to := MonthBounds(month, loc)
	prevFrom, _ := MonthBounds(from.AddDate(0, -1, 0), loc)

	cur, n, err := s.totals(ctx, u.ID, from, to)
	if err != nil {
		return nil, err
	}
	prev, _, err := s.totals(ctx, u.ID, prevFrom, from)
	if err != nil {
		return nil, err
	}
	sum := &Summary{
		Month: from.Format("2006-01"), Currency: u.Currency,
		Income: cur.income, Expense: cur.expense, DebtIn: cur.debtIn, DebtOut: cur.debtOut,
		PrevIncome: prev.income, PrevExpense: prev.expense, Count: n,
		Days: to.AddDate(0, 0, -1).Day(),
	}
	now := time.Now().In(loc)
	switch {
	case now.Before(from):
		sum.ElapsedDays = 0
	case now.Before(to):
		sum.ElapsedDays = now.Day()
	default:
		sum.ElapsedDays = sum.Days
	}

	// Per-category totals for this and the previous month (debts excluded).
	rows, err := s.pool.Query(ctx, `
		SELECT t.category_id, t.kind, COALESCE(c.name, ''), COALESCE(c.emoji, ''), COALESCE(c.color, '#8E8E93'),
		       COALESCE(SUM(t.amount) FILTER (WHERE t.occurred_at >= $3), 0),
		       COUNT(*) FILTER (WHERE t.occurred_at >= $3),
		       COALESCE(SUM(t.amount) FILTER (WHERE t.occurred_at < $3), 0)
		FROM transactions t
		LEFT JOIN categories c ON c.id = t.category_id
		WHERE t.user_id = $1 AND t.debt_id IS NULL AND t.occurred_at >= $2 AND t.occurred_at < $4
		GROUP BY t.category_id, t.kind, c.name, c.emoji, c.color
		ORDER BY 6 DESC`, u.ID, prevFrom, from, to)
	if err != nil {
		return nil, err
	}
	sum.Categories = []CategoryTotal{}
	for rows.Next() {
		var c CategoryTotal
		if err := rows.Scan(&c.CategoryID, &c.Kind, &c.Name, &c.Emoji, &c.Color, &c.Total, &c.Count, &c.PrevTotal); err != nil {
			rows.Close()
			return nil, err
		}
		sum.Categories = append(sum.Categories, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Daily totals, every day of the month present.
	days := map[string]*DayTotal{}
	sum.ByDay = make([]DayTotal, 0, sum.Days)
	for d := from; d.Before(to); d = d.AddDate(0, 0, 1) {
		sum.ByDay = append(sum.ByDay, DayTotal{Day: d.Format("2006-01-02")})
	}
	for i := range sum.ByDay {
		days[sum.ByDay[i].Day] = &sum.ByDay[i]
	}
	rows, err = s.pool.Query(ctx, `
		SELECT to_char(occurred_at AT TIME ZONE $4, 'YYYY-MM-DD'), kind, SUM(amount)
		FROM transactions
		WHERE user_id = $1 AND debt_id IS NULL AND occurred_at >= $2 AND occurred_at < $3
		GROUP BY 1, 2`, u.ID, from, to, loc.String())
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var day, kind string
		var total int64
		if err := rows.Scan(&day, &kind, &total); err != nil {
			rows.Close()
			return nil, err
		}
		if d := days[day]; d != nil {
			if kind == "expense" {
				d.Expense = total
			} else {
				d.Income = total
			}
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	big, err := scanTx(s.pool.QueryRow(ctx, txSelect+`
		WHERE t.user_id=$1 AND t.kind='expense' AND t.debt_id IS NULL AND t.occurred_at >= $2 AND t.occurred_at < $3
		ORDER BY t.amount DESC LIMIT 1`, u.ID, from, to))
	if err == nil {
		sum.Biggest = big
	} else if err != ErrNotFound {
		return nil, err
	}
	return sum, nil
}

type Overview struct {
	Balance  int64 `json:"balance"`   // all money in minus all money out, debts included
	Owe      int64 `json:"owe"`       // still to repay (borrowed)
	Owed     int64 `json:"owed"`      // still to get back (lent)
	OpenDebt int   `json:"open_debt"` // open debts count
	Overdue  int   `json:"overdue"`
}

func (s *Store) Overview(ctx context.Context, u *User) (*Overview, error) {
	o := &Overview{}
	if err := s.pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount ELSE -amount END), 0)
		FROM transactions WHERE user_id=$1`, u.ID).Scan(&o.Balance); err != nil {
		return nil, err
	}
	debts, err := s.ListDebts(ctx, u.ID)
	if err != nil {
		return nil, err
	}
	today := time.Now().In(u.Location()).Format("2006-01-02")
	for _, d := range debts {
		if d.ClosedAt != nil {
			continue
		}
		o.OpenDebt++
		if d.Direction == "borrowed" {
			o.Owe += d.Remaining
		} else {
			o.Owed += d.Remaining
		}
		if d.DueDate != nil && *d.DueDate < today {
			o.Overdue++
		}
	}
	return o, nil
}
