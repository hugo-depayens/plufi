package store

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Payment kind for a debt: repaying a borrowed debt is an expense,
// getting back money you lent is an income.
func paymentKind(direction string) string {
	if direction == "borrowed" {
		return "expense"
	}
	return "income"
}

func principalKind(direction string) string {
	if direction == "borrowed" {
		return "income"
	}
	return "expense"
}

const debtSelect = `
	SELECT d.id, d.direction, d.counterparty, d.amount, d.note, to_char(d.due_date, 'YYYY-MM-DD'), d.closed_at, d.created_at,
	       COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.debt_id = d.id
	                 AND t.kind = CASE WHEN d.direction = 'borrowed' THEN 'expense' ELSE 'income' END), 0)
	FROM debts d`

func scanDebt(row pgx.Row) (*Debt, error) {
	d := &Debt{}
	err := row.Scan(&d.ID, &d.Direction, &d.Counterparty, &d.Amount, &d.Note, &d.DueDate, &d.ClosedAt, &d.CreatedAt, &d.Paid)
	d.Remaining = max(d.Amount-d.Paid, 0)
	return d, notFound(err)
}

func (s *Store) ListDebts(ctx context.Context, userID int64) ([]*Debt, error) {
	rows, err := s.pool.Query(ctx, debtSelect+` WHERE d.user_id=$1
		ORDER BY d.closed_at IS NOT NULL, d.due_date NULLS LAST, d.created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*Debt{}
	for rows.Next() {
		d, err := scanDebt(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *Store) GetDebt(ctx context.Context, userID, id int64) (*Debt, error) {
	return scanDebt(s.pool.QueryRow(ctx, debtSelect+` WHERE d.user_id=$1 AND d.id=$2`, userID, id))
}

type DebtInput struct {
	Direction    string     `json:"direction"`
	Counterparty string     `json:"counterparty"`
	Amount       int64      `json:"amount"`
	Note         string     `json:"note"`
	DueDate      *string    `json:"due_date"`
	OccurredAt   *time.Time `json:"occurred_at"`
	// When true (default in the app) the money movement is recorded too:
	// borrowed money arrives as income, lent money leaves as expense.
	RecordTransaction bool `json:"record_transaction"`
}

func validDate(s *string) bool {
	if s == nil {
		return true
	}
	_, err := time.Parse("2006-01-02", *s)
	return err == nil
}

func (s *Store) CreateDebt(ctx context.Context, userID int64, in DebtInput) (*Debt, error) {
	in.Counterparty = cleanName(in.Counterparty)
	in.Note = strings.TrimSpace(in.Note)
	if in.DueDate != nil && *in.DueDate == "" {
		in.DueDate = nil
	}
	if (in.Direction != "borrowed" && in.Direction != "lent") || in.Counterparty == "" ||
		in.Amount <= 0 || in.Amount > MaxAmount || len(in.Note) > 500 || !validDate(in.DueDate) {
		return nil, ErrInvalid
	}
	at := time.Now()
	if in.OccurredAt != nil {
		at = *in.OccurredAt
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var id int64
	if err := tx.QueryRow(ctx, `
		INSERT INTO debts (user_id, direction, counterparty, amount, note, due_date, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
		userID, in.Direction, in.Counterparty, in.Amount, in.Note, in.DueDate, at).Scan(&id); err != nil {
		return nil, err
	}
	if in.RecordTransaction {
		if _, err := tx.Exec(ctx, `
			INSERT INTO transactions (user_id, kind, amount, debt_id, note, occurred_at)
			VALUES ($1, $2, $3, $4, $5, $6)`,
			userID, principalKind(in.Direction), in.Amount, id, in.Note, at); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return s.GetDebt(ctx, userID, id)
}

type DebtPatch struct {
	Counterparty *string `json:"counterparty"`
	Amount       *int64  `json:"amount"`
	Note         *string `json:"note"`
	DueDate      *string `json:"due_date"` // "" clears it
	Closed       *bool   `json:"closed"`
}

func (s *Store) UpdateDebt(ctx context.Context, userID, id int64, p DebtPatch) (*Debt, error) {
	if p.Counterparty != nil {
		n := cleanName(*p.Counterparty)
		if n == "" {
			return nil, ErrInvalid
		}
		p.Counterparty = &n
	}
	if p.Amount != nil && (*p.Amount <= 0 || *p.Amount > MaxAmount) {
		return nil, ErrInvalid
	}
	clearDue := p.DueDate != nil && *p.DueDate == ""
	if clearDue {
		p.DueDate = nil
	}
	if !validDate(p.DueDate) {
		return nil, ErrInvalid
	}
	tag, err := s.pool.Exec(ctx, `
		UPDATE debts SET
			counterparty = COALESCE($3, counterparty),
			amount       = COALESCE($4, amount),
			note         = COALESCE($5, note),
			due_date     = CASE WHEN $6::bool THEN NULL ELSE COALESCE($7::date, due_date) END,
			closed_at    = CASE WHEN $8::bool IS NULL THEN closed_at
			                    WHEN $8::bool THEN COALESCE(closed_at, now()) ELSE NULL END
		WHERE user_id = $1 AND id = $2`,
		userID, id, p.Counterparty, p.Amount, p.Note, clearDue, p.DueDate, p.Closed)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	if p.Amount != nil {
		if err := s.syncDebtClosed(ctx, userID, id); err != nil {
			return nil, err
		}
	}
	return s.GetDebt(ctx, userID, id)
}

// DeleteDebt removes the debt and all its transactions.
func (s *Store) DeleteDebt(ctx context.Context, userID, id int64) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM debts WHERE user_id=$1 AND id=$2`, userID, id)
	if err == nil && tag.RowsAffected() == 0 {
		err = ErrNotFound
	}
	return err
}

type PaymentInput struct {
	Amount     int64      `json:"amount"`
	Note       string     `json:"note"`
	OccurredAt *time.Time `json:"occurred_at"`
}

// AddDebtPayment records a repayment (borrowed) or a return (lent).
func (s *Store) AddDebtPayment(ctx context.Context, userID, id int64, in PaymentInput) (*Transaction, error) {
	d, err := s.GetDebt(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	return s.CreateTransaction(ctx, userID, TxInput{
		Kind:       paymentKind(d.Direction),
		Amount:     in.Amount,
		DebtID:     &d.ID,
		Note:       in.Note,
		OccurredAt: in.OccurredAt,
	})
}

// syncDebtClosed closes a debt once it is fully paid and reopens it if a payment is removed.
func (s *Store) syncDebtClosed(ctx context.Context, userID, id int64) error {
	d, err := s.GetDebt(ctx, userID, id)
	if err != nil {
		return err
	}
	switch {
	case d.Remaining == 0 && d.ClosedAt == nil:
		_, err = s.pool.Exec(ctx, `UPDATE debts SET closed_at=now() WHERE id=$1`, id)
	case d.Remaining > 0 && d.ClosedAt != nil:
		_, err = s.pool.Exec(ctx, `UPDATE debts SET closed_at=NULL WHERE id=$1`, id)
	}
	return err
}
