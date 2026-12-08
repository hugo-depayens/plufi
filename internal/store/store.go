// Package store holds all database access for Plufi.
package store

import (
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotFound = errors.New("not found")
	ErrConflict = errors.New("already exists")
	ErrInvalid  = errors.New("invalid input")
)

type Store struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Store { return &Store{pool: pool} }

type User struct {
	ID              int64     `json:"id"`
	FirstName       string    `json:"first_name"`
	LastName        string    `json:"last_name"`
	Username        string    `json:"username"`
	PhotoURL        string    `json:"photo_url"`
	Language        string    `json:"language"`
	Theme           string    `json:"theme"`
	Currency        string    `json:"currency"`
	SecondCurrency  string    `json:"second_currency"`
	Timezone        string    `json:"timezone"`
	MonthlyReport   bool      `json:"monthly_report"`
	LastReportMonth string    `json:"-"`
	CreatedAt       time.Time `json:"created_at"`

	Access     string     `json:"access"`     // pending | granted | blocked
	AccessVia  string     `json:"access_via"` // password | admin | open | owner | legacy
	AccessAt   *time.Time `json:"access_at"`
	LastSeenAt *time.Time `json:"-"`

	IsAdmin bool `json:"is_admin"` // filled by the API from config
	New     bool `json:"-"`        // set by UpsertUser on first contact
}

func (u *User) Granted() bool { return u.Access == "granted" }

// Location returns the user's time zone, falling back to UTC.
func (u *User) Location() *time.Location {
	if loc, err := time.LoadLocation(u.Timezone); err == nil {
		return loc
	}
	return time.UTC
}

type Category struct {
	ID       int64  `json:"id"`
	Kind     string `json:"kind"`
	Name     string `json:"name"`
	Emoji    string `json:"emoji"`
	Color    string `json:"color"`
	Position int    `json:"position"`
	Archived bool   `json:"archived"`
	Uses     int    `json:"uses"` // transactions in the last 90 days, for ordering
}

type Transaction struct {
	ID         int64     `json:"id"`
	Kind       string    `json:"kind"`
	Amount     int64     `json:"amount"`
	CategoryID *int64    `json:"category_id"`
	DebtID     *int64    `json:"debt_id"`
	Note       string    `json:"note"`
	OccurredAt time.Time `json:"occurred_at"`
	CreatedAt  time.Time `json:"created_at"`

	// Set when the amount was entered in another currency and converted.
	OrigAmount   *int64  `json:"orig_amount"`
	OrigCurrency *string `json:"orig_currency"`

	// Joined for display.
	CategoryName  string `json:"category_name,omitempty"`
	CategoryEmoji string `json:"category_emoji,omitempty"`
	CategoryColor string `json:"category_color,omitempty"`
	DebtName      string `json:"debt_name,omitempty"`
	DebtDirection string `json:"debt_direction,omitempty"`
}

type Debt struct {
	ID           int64      `json:"id"`
	Direction    string     `json:"direction"`
	Counterparty string     `json:"counterparty"`
	Amount       int64      `json:"amount"`
	Paid         int64      `json:"paid"`
	Remaining    int64      `json:"remaining"`
	Note         string     `json:"note"`
	DueDate      *string    `json:"due_date"` // YYYY-MM-DD
	ClosedAt     *time.Time `json:"closed_at"`
	CreatedAt    time.Time  `json:"created_at"`
}

func isUniqueViolation(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23505"
}

func notFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}
