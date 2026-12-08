package store

import (
	"context"
	"regexp"
	"strings"
	"unicode/utf8"
)

var colorRe = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)

// Palette used for new categories when no color is given.
var palette = []string{"#FF3B30", "#FF9500", "#FFCC00", "#34C759", "#00C7BE", "#30B0C7",
	"#32ADE6", "#007AFF", "#5856D6", "#AF52DE", "#FF2D55", "#A2845E"}

func validKind(k string) bool { return k == "expense" || k == "income" }

func cleanName(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if utf8.RuneCountInString(s) > 64 {
		s = string([]rune(s)[:64])
	}
	return s
}

const categoryCols = `c.id, c.kind, c.name, c.emoji, c.color, c.position, c.archived`

// ListCategories returns all categories (archived too) ordered by recent usage.
func (s *Store) ListCategories(ctx context.Context, userID int64) ([]Category, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT `+categoryCols+`, COALESCE(u.n, 0)
		FROM categories c
		LEFT JOIN (
			SELECT category_id, COUNT(*) AS n FROM transactions
			WHERE user_id = $1 AND occurred_at > now() - interval '90 days' AND category_id IS NOT NULL
			GROUP BY category_id
		) u ON u.category_id = c.id
		WHERE c.user_id = $1
		ORDER BY c.archived, COALESCE(u.n, 0) DESC, c.position, c.id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Category{}
	for rows.Next() {
		var c Category
		if err := rows.Scan(&c.ID, &c.Kind, &c.Name, &c.Emoji, &c.Color, &c.Position, &c.Archived, &c.Uses); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) GetCategory(ctx context.Context, userID, id int64) (*Category, error) {
	c := &Category{}
	err := s.pool.QueryRow(ctx, `SELECT `+categoryCols+` FROM categories c WHERE c.user_id=$1 AND c.id=$2`, userID, id).
		Scan(&c.ID, &c.Kind, &c.Name, &c.Emoji, &c.Color, &c.Position, &c.Archived)
	return c, notFound(err)
}

type CategoryInput struct {
	Kind  string `json:"kind"`
	Name  string `json:"name"`
	Emoji string `json:"emoji"`
	Color string `json:"color"`
}

// CreateCategory adds a category. If one with the same name exists (even archived),
// it is returned (and unarchived) instead, so "type a name, get a category" always works.
func (s *Store) CreateCategory(ctx context.Context, userID int64, in CategoryInput) (*Category, error) {
	in.Name = cleanName(in.Name)
	if !validKind(in.Kind) || in.Name == "" {
		return nil, ErrInvalid
	}
	if utf8.RuneCountInString(in.Emoji) > 8 {
		return nil, ErrInvalid
	}
	if in.Color == "" || !colorRe.MatchString(in.Color) {
		var n int
		s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM categories WHERE user_id=$1`, userID).Scan(&n)
		in.Color = palette[n%len(palette)]
	}
	c := &Category{}
	err := s.pool.QueryRow(ctx, `
		INSERT INTO categories (user_id, kind, name, emoji, color, position)
		VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(MAX(position), 0) + 1 FROM categories WHERE user_id = $1))
		ON CONFLICT (user_id, kind, lower(name)) DO UPDATE SET archived = FALSE
		RETURNING id, kind, name, emoji, color, position, archived`,
		userID, in.Kind, in.Name, in.Emoji, in.Color).
		Scan(&c.ID, &c.Kind, &c.Name, &c.Emoji, &c.Color, &c.Position, &c.Archived)
	return c, err
}

type CategoryPatch struct {
	Name     *string `json:"name"`
	Emoji    *string `json:"emoji"`
	Color    *string `json:"color"`
	Archived *bool   `json:"archived"`
}

func (s *Store) UpdateCategory(ctx context.Context, userID, id int64, p CategoryPatch) (*Category, error) {
	if p.Name != nil {
		n := cleanName(*p.Name)
		if n == "" {
			return nil, ErrInvalid
		}
		p.Name = &n
	}
	if p.Color != nil && !colorRe.MatchString(*p.Color) {
		return nil, ErrInvalid
	}
	if p.Emoji != nil && utf8.RuneCountInString(*p.Emoji) > 8 {
		return nil, ErrInvalid
	}
	c := &Category{}
	err := s.pool.QueryRow(ctx, `
		UPDATE categories SET
			name     = COALESCE($3, name),
			emoji    = COALESCE($4, emoji),
			color    = COALESCE($5, color),
			archived = COALESCE($6, archived)
		WHERE user_id = $1 AND id = $2
		RETURNING id, kind, name, emoji, color, position, archived`,
		userID, id, p.Name, p.Emoji, p.Color, p.Archived).
		Scan(&c.ID, &c.Kind, &c.Name, &c.Emoji, &c.Color, &c.Position, &c.Archived)
	if isUniqueViolation(err) {
		return nil, ErrConflict
	}
	return c, notFound(err)
}

// DeleteCategory removes an unused category, or archives it when transactions
// still point at it, so history keeps its labels.
func (s *Store) DeleteCategory(ctx context.Context, userID, id int64) (archived bool, err error) {
	var used bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM transactions WHERE user_id=$1 AND category_id=$2)`,
		userID, id).Scan(&used); err != nil {
		return false, err
	}
	if used {
		tag, err := s.pool.Exec(ctx, `UPDATE categories SET archived=TRUE WHERE user_id=$1 AND id=$2`, userID, id)
		if err == nil && tag.RowsAffected() == 0 {
			err = ErrNotFound
		}
		return true, err
	}
	tag, err := s.pool.Exec(ctx, `DELETE FROM categories WHERE user_id=$1 AND id=$2`, userID, id)
	if err == nil && tag.RowsAffected() == 0 {
		err = ErrNotFound
	}
	return false, err
}

// MatchCategory finds an active category whose name equals or starts with q
// (case-insensitive). Used by the bot's "500 coffee" quick entry.
func (s *Store) MatchCategory(ctx context.Context, userID int64, kind, q string) (*Category, error) {
	q = strings.ToLower(cleanName(q))
	if q == "" {
		return nil, ErrNotFound
	}
	c := &Category{}
	err := s.pool.QueryRow(ctx, `
		SELECT `+categoryCols+` FROM categories c
		WHERE c.user_id = $1 AND c.kind = $2 AND NOT c.archived
		  AND (lower(c.name) = $3 OR lower(c.name) LIKE $4 || '%')
		ORDER BY (lower(c.name) = $3) DESC, length(c.name)
		LIMIT 1`, userID, kind, q, escapeLike(q)).
		Scan(&c.ID, &c.Kind, &c.Name, &c.Emoji, &c.Color, &c.Position, &c.Archived)
	return c, notFound(err)
}

func escapeLike(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}
