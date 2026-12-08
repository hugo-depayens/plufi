package store

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// MaxAmount caps a single amount (in minor units) at one trillion.
const MaxAmount = 100_000_000_000_000

const txSelect = `
	SELECT t.id, t.kind, t.amount, t.category_id, t.debt_id, t.note, t.occurred_at, t.created_at, t.orig_amount, t.orig_currency,
	       COALESCE(c.name, ''), COALESCE(c.emoji, ''), COALESCE(c.color, ''),
	       COALESCE(d.counterparty, ''), COALESCE(d.direction, '')
	FROM transactions t
	LEFT JOIN categories c ON c.id = t.category_id
	LEFT JOIN debts d ON d.id = t.debt_id`

func scanTx(row pgx.Row) (*Transaction, error) {
	t := &Transaction{}
	err := row.Scan(&t.ID, &t.Kind, &t.Amount, &t.CategoryID, &t.DebtID, &t.Note, &t.OccurredAt, &t.CreatedAt, &t.OrigAmount, &t.OrigCurrency,
		&t.CategoryName, &t.CategoryEmoji, &t.CategoryColor, &t.DebtName, &t.DebtDirection)
	return t, notFound(err)
}

type TxFilter struct {
	From, To   time.Time // [From, To)
	CategoryID int64
	DebtID     int64
	Limit      int
}

func (s *Store) ListTransactions(ctx context.Context, userID int64, f TxFilter) ([]*Transaction, error) {
	if f.Limit <= 0 {
		f.Limit = 2000
	}
	f.Limit = min(f.Limit, 100000)
	q := txSelect + ` WHERE t.user_id = $1`
	args := []any{userID}
	add := func(cond string, v any) {
		args = append(args, v)
		q += " AND " + strings.ReplaceAll(cond, "?", "$"+strconv.Itoa(len(args)))
	}
	if !f.From.IsZero() {
		add("t.occurred_at >= ?", f.From)
	}
	if !f.To.IsZero() {
		add("t.occurred_at < ?", f.To)
	}
	if f.CategoryID != 0 {
		add("t.category_id = ?", f.CategoryID)
	}
	if f.DebtID != 0 {
		add("t.debt_id = ?", f.DebtID)
	}
	args = append(args, f.Limit)
	q += ` ORDER BY t.occurred_at DESC, t.id DESC LIMIT $` + strconv.Itoa(len(args))

	rows, err := s.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*Transaction{}
	for rows.Next() {
		t, err := scanTx(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Store) GetTransaction(ctx context.Context, userID, id int64) (*Transaction, error) {
	return scanTx(s.pool.QueryRow(ctx, txSelect+` WHERE t.user_id=$1 AND t.id=$2`, userID, id))
}

type TxInput struct {
	Kind         string     `json:"kind"`
	Amount       int64      `json:"amount"`
	CategoryID   *int64     `json:"category_id"`
	CategoryName string     `json:"category_name"` // created on the fly when no category_id is given
	DebtID       *int64     `json:"debt_id"`
	Note         string     `json:"note"`
	OccurredAt   *time.Time `json:"occurred_at"`
	OrigAmount   *int64     `json:"orig_amount"`   // amount in OrigCurrency, when entered in another currency
	OrigCurrency *string    `json:"orig_currency"` // the API converts it into Amount
	Source       string     `json:"-"`             // "bot" for chat entries; default "app"
}

func (s *Store) CreateTransaction(ctx context.Context, userID int64, in TxInput) (*Transaction, error) {
	in.Note = strings.TrimSpace(in.Note)
	if !validKind(in.Kind) || in.Amount <= 0 || in.Amount > MaxAmount || len(in.Note) > 500 {
		return nil, ErrInvalid
	}
	if in.CategoryID == nil && strings.TrimSpace(in.CategoryName) != "" {
		c, err := s.CreateCategory(ctx, userID, CategoryInput{Kind: in.Kind, Name: in.CategoryName})
		if err != nil {
			return nil, err
		}
		in.CategoryID = &c.ID
	}
	if err := s.checkRefs(ctx, userID, in.Kind, in.CategoryID, in.DebtID); err != nil {
		return nil, err
	}
	at := time.Now()
	if in.OccurredAt != nil {
		at = *in.OccurredAt
	}
	source := "app"
	if in.Source == "bot" {
		source = "bot"
	}
	var id int64
	err := s.pool.QueryRow(ctx, `
		INSERT INTO transactions (user_id, kind, amount, category_id, debt_id, note, occurred_at, orig_amount, orig_currency, source)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
		userID, in.Kind, in.Amount, in.CategoryID, in.DebtID, in.Note, at, in.OrigAmount, in.OrigCurrency, source).Scan(&id)
	if err != nil {
		return nil, err
	}
	if in.DebtID != nil {
		if err := s.syncDebtClosed(ctx, userID, *in.DebtID); err != nil {
			return nil, err
		}
	}
	return s.GetTransaction(ctx, userID, id)
}

type TxPatch struct {
	Amount       *int64     `json:"amount"`
	CategoryID   *int64     `json:"category_id"`
	CategoryName *string    `json:"category_name"`
	Note         *string    `json:"note"`
	OccurredAt   *time.Time `json:"occurred_at"`
	Kind         *string    `json:"kind"`
	OrigAmount   *int64     `json:"orig_amount"`
	OrigCurrency *string    `json:"orig_currency"` // "" clears the original currency
}

func (s *Store) UpdateTransaction(ctx context.Context, userID, id int64, p TxPatch) (*Transaction, error) {
	cur, err := s.GetTransaction(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	kind := cur.Kind
	if p.Kind != nil {
		if !validKind(*p.Kind) || cur.DebtID != nil {
			return nil, ErrInvalid
		}
		kind = *p.Kind
	}
	if p.Amount != nil && (*p.Amount <= 0 || *p.Amount > MaxAmount) {
		return nil, ErrInvalid
	}
	if p.Note != nil {
		n := strings.TrimSpace(*p.Note)
		if len(n) > 500 {
			return nil, ErrInvalid
		}
		p.Note = &n
	}
	catID := cur.CategoryID
	if p.CategoryName != nil && strings.TrimSpace(*p.CategoryName) != "" && p.CategoryID == nil {
		c, err := s.CreateCategory(ctx, userID, CategoryInput{Kind: kind, Name: *p.CategoryName})
		if err != nil {
			return nil, err
		}
		catID = &c.ID
	} else if p.CategoryID != nil {
		catID = p.CategoryID
	}
	if p.Kind != nil && *p.Kind != cur.Kind && p.CategoryID == nil && p.CategoryName == nil {
		catID = nil // the old category belongs to the other kind
	}
	if err := s.checkRefs(ctx, userID, kind, catID, nil); err != nil {
		return nil, err
	}
	_, err = s.pool.Exec(ctx, `
		UPDATE transactions SET
			kind        = $3,
			amount      = COALESCE($4, amount),
			category_id = $5,
			note        = COALESCE($6, note),
			occurred_at = COALESCE($7, occurred_at),
			orig_amount   = CASE WHEN $9::text IS NULL THEN orig_amount WHEN $9 = '' THEN NULL ELSE $8 END,
			orig_currency = CASE WHEN $9::text IS NULL THEN orig_currency WHEN $9 = '' THEN NULL ELSE $9 END
		WHERE user_id = $1 AND id = $2`,
		userID, id, kind, p.Amount, catID, p.Note, p.OccurredAt, p.OrigAmount, p.OrigCurrency)
	if err != nil {
		return nil, err
	}
	if cur.DebtID != nil {
		if err := s.syncDebtClosed(ctx, userID, *cur.DebtID); err != nil {
			return nil, err
		}
	}
	return s.GetTransaction(ctx, userID, id)
}

func (s *Store) DeleteTransaction(ctx context.Context, userID, id int64) (*Transaction, error) {
	cur, err := s.GetTransaction(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	if _, err := s.pool.Exec(ctx, `DELETE FROM transactions WHERE user_id=$1 AND id=$2`, userID, id); err != nil {
		return nil, err
	}
	if cur.DebtID != nil {
		if err := s.syncDebtClosed(ctx, userID, *cur.DebtID); err != nil {
			return nil, err
		}
	}
	return cur, nil
}

// checkRefs makes sure referenced rows belong to the user and fit the kind.
func (s *Store) checkRefs(ctx context.Context, userID int64, kind string, catID, debtID *int64) error {
	if catID != nil {
		c, err := s.GetCategory(ctx, userID, *catID)
		if err != nil {
			return ErrInvalid
		}
		if c.Kind != kind {
			return ErrInvalid
		}
	}
	if debtID != nil {
		var ok bool
		s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM debts WHERE user_id=$1 AND id=$2)`, userID, *debtID).Scan(&ok)
		if !ok {
			return ErrInvalid
		}
	}
	return nil
}
