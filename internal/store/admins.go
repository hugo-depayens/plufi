package store

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"

	"github.com/jackc/pgx/v5"

	"plufi/internal/config"
)

// Admins can be named by @username (ADMIN_USERNAMES). The first account that
// shows up with that username is remembered by its Telegram id, and from then
// on only that id counts: renaming or someone taking the username later
// changes nothing.

// ClaimAdmin binds an admin username to u's id on first contact.
func (s *Store) ClaimAdmin(ctx context.Context, cfg *config.Config, u *User) error {
	name := strings.ToLower(u.Username)
	if name == "" || !cfg.AdminUsernames[name] || cfg.IsAdmin(u.ID) {
		return nil
	}
	var bound int64
	err := s.pool.QueryRow(ctx, `
		INSERT INTO settings (key, value) VALUES ('admin_usernames', jsonb_build_object($1::text, $2::bigint))
		ON CONFLICT (key) DO UPDATE SET value = settings.value || EXCLUDED.value, updated_at = now()
			WHERE NOT settings.value ? $1::text
		RETURNING (value ->> $1::text)::bigint`, name, u.ID).Scan(&bound)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // this username was claimed earlier by its first owner
	}
	if err != nil {
		return err
	}
	if bound == u.ID {
		cfg.AddAdmin(u.ID)
		slog.Info("admin bound", "username", name, "id", u.ID)
	}
	return nil
}

// LoadAdmins restores admin ids bound in earlier runs.
func (s *Store) LoadAdmins(ctx context.Context, cfg *config.Config) error {
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT value FROM settings WHERE key = 'admin_usernames'`).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var bound map[string]int64
	if err := json.Unmarshal(raw, &bound); err != nil {
		return err
	}
	for name, id := range bound {
		if cfg.AdminUsernames[name] {
			cfg.AddAdmin(id)
		}
	}
	return nil
}
