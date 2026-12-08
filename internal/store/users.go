package store

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// TgUser is the part of a Telegram user we keep.
type TgUser struct {
	ID           int64
	FirstName    string
	LastName     string
	Username     string
	PhotoURL     string
	LanguageCode string
}

type defaultCategory struct {
	kind, emoji, color, ru, en string
}

var defaultCategories = []defaultCategory{
	{"expense", "🛒", "#34C759", "Продукты", "Groceries"},
	{"expense", "☕️", "#FF9500", "Кафе", "Cafes"},
	{"expense", "🚕", "#FFCC00", "Транспорт", "Transport"},
	{"expense", "🏠", "#007AFF", "Жильё", "Housing"},
	{"expense", "📱", "#5856D6", "Связь", "Phone & Internet"},
	{"expense", "💊", "#FF2D55", "Здоровье", "Health"},
	{"expense", "👕", "#AF52DE", "Одежда", "Clothes"},
	{"expense", "🎮", "#32ADE6", "Развлечения", "Fun"},
	{"expense", "🎁", "#FF3B30", "Подарки", "Gifts"},
	{"expense", "📦", "#8E8E93", "Другое", "Other"},
	{"income", "💼", "#34C759", "Зарплата", "Salary"},
	{"income", "🏆", "#FF9500", "Премия", "Bonus"},
	{"income", "💻", "#007AFF", "Подработка", "Side job"},
	{"income", "🎁", "#FF2D55", "Подарок", "Gift"},
	{"income", "📈", "#5856D6", "Проценты", "Interest"},
}

// LanguageFor maps a Telegram language_code to one of the supported languages.
func LanguageFor(code string) string {
	code = strings.ToLower(code)
	for _, p := range []string{"ru", "uk", "be", "kk", "uz", "ky", "tg", "hy", "az", "ka"} {
		if strings.HasPrefix(code, p) {
			return "ru"
		}
	}
	if code == "" {
		return "ru"
	}
	return "en"
}

const userCols = `id, first_name, last_name, username, photo_url, language, theme, currency, second_currency, timezone,
	monthly_report, last_report_month, created_at, access, access_via, access_at, last_seen_at`

func scanUser(row pgx.Row) (*User, error) {
	u := &User{}
	err := row.Scan(&u.ID, &u.FirstName, &u.LastName, &u.Username, &u.PhotoURL, &u.Language, &u.Theme,
		&u.Currency, &u.SecondCurrency, &u.Timezone, &u.MonthlyReport, &u.LastReportMonth, &u.CreatedAt,
		&u.Access, &u.AccessVia, &u.AccessAt, &u.LastSeenAt)
	return u, notFound(err)
}

// UpsertUser creates the user on first contact (with starter categories)
// or refreshes their Telegram profile fields.
func (s *Store) UpsertUser(ctx context.Context, tg TgUser) (*User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	lang := LanguageFor(tg.LanguageCode)
	// Skip the first monthly report: there is nothing to report for the month before joining.
	prevMonth := time.Now().AddDate(0, -1, 0).Format("2006-01")
	var inserted bool
	err = tx.QueryRow(ctx, `
		INSERT INTO users (id, first_name, last_name, username, photo_url, language, last_report_month)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (id) DO UPDATE SET
			first_name = EXCLUDED.first_name,
			last_name  = EXCLUDED.last_name,
			username   = EXCLUDED.username,
			photo_url  = CASE WHEN EXCLUDED.photo_url <> '' THEN EXCLUDED.photo_url ELSE users.photo_url END,
			updated_at = now()
		RETURNING (xmax = 0)`,
		tg.ID, tg.FirstName, tg.LastName, tg.Username, tg.PhotoURL, lang, prevMonth).Scan(&inserted)
	if err != nil {
		return nil, err
	}
	if inserted {
		for i, c := range defaultCategories {
			name := c.ru
			if lang == "en" {
				name = c.en
			}
			if _, err := tx.Exec(ctx, `INSERT INTO categories (user_id, kind, name, emoji, color, position)
				VALUES ($1, $2, $3, $4, $5, $6)`, tg.ID, c.kind, name, c.emoji, c.color, i); err != nil {
				return nil, err
			}
		}
	}
	u, err := scanUser(tx.QueryRow(ctx, `SELECT `+userCols+` FROM users WHERE id=$1`, tg.ID))
	if err != nil {
		return nil, err
	}
	u.New = inserted
	return u, tx.Commit(ctx)
}

func (s *Store) GetUser(ctx context.Context, id int64) (*User, error) {
	return scanUser(s.pool.QueryRow(ctx, `SELECT `+userCols+` FROM users WHERE id=$1`, id))
}

type UserPatch struct {
	Language       *string `json:"language"`
	Theme          *string `json:"theme"`
	Currency       *string `json:"currency"`
	SecondCurrency *string `json:"second_currency"`
	Timezone       *string `json:"timezone"`
	MonthlyReport  *bool   `json:"monthly_report"`
}

func (s *Store) UpdateUser(ctx context.Context, id int64, p UserPatch) (*User, error) {
	if p.Language != nil && *p.Language != "ru" && *p.Language != "en" {
		return nil, ErrInvalid
	}
	if p.Theme != nil && *p.Theme != "system" && *p.Theme != "light" && *p.Theme != "dark" {
		return nil, ErrInvalid
	}
	if p.Currency != nil && !ValidCurrency(*p.Currency) {
		return nil, ErrInvalid
	}
	if p.SecondCurrency != nil && !ValidCurrency(*p.SecondCurrency) {
		return nil, ErrInvalid
	}
	if p.Timezone != nil {
		if _, err := time.LoadLocation(*p.Timezone); err != nil || *p.Timezone == "" || *p.Timezone == "Local" {
			return nil, ErrInvalid
		}
	}
	return scanUser(s.pool.QueryRow(ctx, `
		UPDATE users SET
			language       = COALESCE($2, language),
			theme          = COALESCE($3, theme),
			currency       = COALESCE($4, currency),
			timezone       = COALESCE($5, timezone),
			monthly_report = COALESCE($6, monthly_report),
			second_currency = COALESCE($7, second_currency),
			updated_at     = now()
		WHERE id = $1
		RETURNING `+userCols, id, p.Language, p.Theme, p.Currency, p.Timezone, p.MonthlyReport, p.SecondCurrency))
}

// UsersWithReports lists users that want the monthly report.
func (s *Store) UsersWithReports(ctx context.Context) ([]*User, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+userCols+` FROM users WHERE monthly_report AND access = 'granted' ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*User
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

func (s *Store) SetLastReportMonth(ctx context.Context, id int64, month string) error {
	_, err := s.pool.Exec(ctx, `UPDATE users SET last_report_month=$2 WHERE id=$1`, id, month)
	return err
}

// Currencies supported by the app (all quoted by the Central Bank of Uzbekistan).
// Amounts are stored in hundredths; sum amounts are kept whole.
var Currencies = []string{"UZS", "USD", "EUR", "RUB", "KZT", "KGS", "TJS", "GBP", "CNY", "TRY", "AED", "KRW", "JPY", "GEL", "BYN", "UAH"}

func ValidCurrency(c string) bool {
	for _, x := range Currencies {
		if x == c {
			return true
		}
	}
	return false
}
