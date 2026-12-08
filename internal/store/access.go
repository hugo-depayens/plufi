package store

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// How an account got access.
const (
	ViaPassword = "password" // sent the access password to the bot
	ViaAdmin    = "admin"    // let in by an admin from the panel or the bot
	ViaOpen     = "open"     // joined while open access was on
	ViaOwner    = "owner"    // listed in ADMIN_USER_IDS
)

// SetAccess grants, blocks or resets an account's access.
func (s *Store) SetAccess(ctx context.Context, id int64, access, via string) (*User, error) {
	if access != "pending" && access != "granted" && access != "blocked" {
		return nil, ErrInvalid
	}
	return scanUser(s.pool.QueryRow(ctx, `
		UPDATE users SET
			access     = $2,
			access_via = CASE WHEN $2 = 'granted' THEN $3 ELSE access_via END,
			access_at  = CASE WHEN $2 = 'granted' THEN now() ELSE access_at END,
			updated_at = now()
		WHERE id = $1
		RETURNING `+userCols, id, access, via))
}

// Admit lets an account in when it qualifies without a password:
// owners always, everyone else (not blocked) while open access is on.
func (s *Store) Admit(ctx context.Context, u *User, owner bool) (*User, error) {
	switch {
	case u.Granted():
		return u, nil
	case owner:
		return s.SetAccess(ctx, u.ID, "granted", ViaOwner)
	case u.Access == "blocked":
		return u, nil
	}
	open, err := s.OpenAccess(ctx)
	if err != nil || !open {
		return u, err
	}
	return s.SetAccess(ctx, u.ID, "granted", ViaOpen)
}

// OpenAccess reports whether anyone who writes to the bot gets in.
func (s *Store) OpenAccess(ctx context.Context) (bool, error) {
	var v bool
	err := s.pool.QueryRow(ctx, `SELECT value::boolean FROM settings WHERE key = 'open_access'`).Scan(&v)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return v, err
}

func (s *Store) SetOpenAccess(ctx context.Context, open bool) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO settings (key, value) VALUES ('open_access', to_jsonb($1::boolean))
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, open)
	return err
}

// Touch records usage for the admin stats: Mini App opens and bot messages
// are counted per user and day (in the user's zone). No amounts are kept.
func (s *Store) Touch(ctx context.Context, id int64, opens, botMsgs int) error {
	_, err := s.pool.Exec(ctx, `
		WITH u AS (UPDATE users SET last_seen_at = now() WHERE id = $1 RETURNING id, timezone)
		INSERT INTO activity (user_id, day, opens, bot_msgs)
		SELECT id, (now() AT TIME ZONE timezone)::date, $2, $3 FROM u
		ON CONFLICT (user_id, day) DO UPDATE SET
			opens    = activity.opens + EXCLUDED.opens,
			bot_msgs = activity.bot_msgs + EXCLUDED.bot_msgs`, id, opens, botMsgs)
	return err
}

// AdminUser is what the admin panel sees about an account: counters only,
// never amounts, notes or categories' contents.
type AdminUser struct {
	ID           int64      `json:"id"`
	FirstName    string     `json:"first_name"`
	LastName     string     `json:"last_name"`
	Username     string     `json:"username"`
	PhotoURL     string     `json:"photo_url"`
	Language     string     `json:"language"`
	Access       string     `json:"access"`
	AccessVia    string     `json:"access_via"`
	AccessAt     *time.Time `json:"access_at"`
	CreatedAt    time.Time  `json:"created_at"`
	LastSeenAt   *time.Time `json:"last_seen_at"`
	Records      int64      `json:"records"`
	Records30    int64      `json:"records_30d"`
	BotRecords   int64      `json:"bot_records"`
	LastRecordAt *time.Time `json:"last_record_at"`
	Categories   int64      `json:"categories"`
	Debts        int64      `json:"debts"`
	OpenDebts    int64      `json:"open_debts"`
	ActiveDays30 int64      `json:"active_days_30d"`
	Opens30      int64      `json:"opens_30d"`
	BotMsgs30    int64      `json:"bot_msgs_30d"`
	IsAdmin      bool       `json:"is_admin"` // filled by the API
}

const adminUserSelect = `
	SELECT u.id, u.first_name, u.last_name, u.username, u.photo_url, u.language,
		u.access, u.access_via, u.access_at, u.created_at, u.last_seen_at,
		COALESCE(t.records, 0), COALESCE(t.records_30, 0), COALESCE(t.bot, 0), t.last_at,
		(SELECT count(*) FROM categories c WHERE c.user_id = u.id AND NOT c.archived),
		(SELECT count(*) FROM debts d WHERE d.user_id = u.id),
		(SELECT count(*) FROM debts d WHERE d.user_id = u.id AND d.closed_at IS NULL),
		COALESCE(a.days, 0), COALESCE(a.opens, 0), COALESCE(a.msgs, 0)
	FROM users u
	LEFT JOIN (
		SELECT user_id, count(*) AS records,
			count(*) FILTER (WHERE created_at > now() - interval '30 days') AS records_30,
			count(*) FILTER (WHERE source = 'bot') AS bot,
			max(created_at) AS last_at
		FROM transactions GROUP BY user_id
	) t ON t.user_id = u.id
	LEFT JOIN (
		SELECT user_id, count(*) AS days, sum(opens) AS opens, sum(bot_msgs) AS msgs
		FROM activity WHERE day > current_date - 30 GROUP BY user_id
	) a ON a.user_id = u.id`

func scanAdminUser(row pgx.Row) (*AdminUser, error) {
	a := &AdminUser{}
	err := row.Scan(&a.ID, &a.FirstName, &a.LastName, &a.Username, &a.PhotoURL, &a.Language,
		&a.Access, &a.AccessVia, &a.AccessAt, &a.CreatedAt, &a.LastSeenAt,
		&a.Records, &a.Records30, &a.BotRecords, &a.LastRecordAt,
		&a.Categories, &a.Debts, &a.OpenDebts, &a.ActiveDays30, &a.Opens30, &a.BotMsgs30)
	return a, notFound(err)
}

func (s *Store) AdminUsers(ctx context.Context) ([]*AdminUser, error) {
	rows, err := s.pool.Query(ctx, adminUserSelect+` ORDER BY COALESCE(u.last_seen_at, u.created_at) DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*AdminUser{}
	for rows.Next() {
		a, err := scanAdminUser(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) AdminUser(ctx context.Context, id int64) (*AdminUser, error) {
	return scanAdminUser(s.pool.QueryRow(ctx, adminUserSelect+` WHERE u.id = $1`, id))
}

type AdminDay struct {
	Day     string `json:"day"`
	Records int64  `json:"records"`
	Active  int64  `json:"active"`
}

type AdminOverview struct {
	OpenAccess   bool       `json:"open_access"`
	PasswordSet  bool       `json:"password_set"`
	Users        int64      `json:"users"`
	Granted      int64      `json:"granted"`
	Pending      int64      `json:"pending"`
	Blocked      int64      `json:"blocked"`
	ActiveToday  int64      `json:"active_today"`
	Active7      int64      `json:"active_7d"`
	Active30     int64      `json:"active_30d"`
	Records      int64      `json:"records"`
	Records30    int64      `json:"records_30d"`
	RecordsToday int64      `json:"records_today"`
	BotRecords30 int64      `json:"bot_records_30d"`
	Days         []AdminDay `json:"days"`
}

// AdminOverview sums up usage across all accounts. Days are counted in tz.
func (s *Store) AdminOverview(ctx context.Context, tz string) (*AdminOverview, error) {
	o := &AdminOverview{Days: []AdminDay{}}
	var err error
	if o.OpenAccess, err = s.OpenAccess(ctx); err != nil {
		return nil, err
	}
	err = s.pool.QueryRow(ctx, `
		SELECT count(*),
			count(*) FILTER (WHERE access = 'granted'),
			count(*) FILTER (WHERE access = 'pending'),
			count(*) FILTER (WHERE access = 'blocked')
		FROM users`).Scan(&o.Users, &o.Granted, &o.Pending, &o.Blocked)
	if err != nil {
		return nil, err
	}
	err = s.pool.QueryRow(ctx, `
		WITH today AS (SELECT (now() AT TIME ZONE $1)::date AS d)
		SELECT
			count(DISTINCT user_id) FILTER (WHERE day = (SELECT d FROM today)),
			count(DISTINCT user_id) FILTER (WHERE day > (SELECT d FROM today) - 7),
			count(DISTINCT user_id)
		FROM activity WHERE day > (SELECT d FROM today) - 30`, tz).Scan(&o.ActiveToday, &o.Active7, &o.Active30)
	if err != nil {
		return nil, err
	}
	err = s.pool.QueryRow(ctx, `
		SELECT count(*),
			count(*) FILTER (WHERE created_at > now() - interval '30 days'),
			count(*) FILTER (WHERE created_at >= ((now() AT TIME ZONE $1)::date)::timestamp AT TIME ZONE $1),
			count(*) FILTER (WHERE source = 'bot' AND created_at > now() - interval '30 days')
		FROM transactions`, tz).Scan(&o.Records, &o.Records30, &o.RecordsToday, &o.BotRecords30)
	if err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		WITH days AS (
			SELECT generate_series((now() AT TIME ZONE $1)::date - 29, (now() AT TIME ZONE $1)::date, interval '1 day')::date AS day
		)
		SELECT to_char(d.day, 'YYYY-MM-DD'),
			(SELECT count(*) FROM transactions t
			  WHERE t.created_at >= d.day::timestamp AT TIME ZONE $1
			    AND t.created_at < (d.day + 1)::timestamp AT TIME ZONE $1),
			(SELECT count(DISTINCT a.user_id) FROM activity a WHERE a.day = d.day)
		FROM days d ORDER BY d.day`, tz)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var d AdminDay
		if err := rows.Scan(&d.Day, &d.Records, &d.Active); err != nil {
			return nil, err
		}
		o.Days = append(o.Days, d)
	}
	return o, rows.Err()
}
