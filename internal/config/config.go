// Package config reads Plufi settings from environment variables.
package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"sync"
)

type Config struct {
	// HTTP
	Addr string // listen address, e.g. ":8080"

	// Database
	DatabaseURL string

	// Telegram
	BotToken      string
	BotMode       string // "auto" (default), "polling" or "webhook"; auto long-polls until WebhookURL answers, then moves to the webhook
	WebhookURL    string // public https URL of the server, webhook goes to WebhookURL + "/tg/webhook"
	WebhookSecret string
	WebAppURL     string // public https URL of the Mini App (menu button); empty = no button

	// Access
	Admins         map[int64]bool  // Telegram ids with the admin panel; always have access
	AdminUsernames map[string]bool // @usernames (lowercase) that become admins; the id is remembered on first contact
	adminMu        sync.RWMutex    // Admins grows at runtime when an admin username is claimed
	AccessPassword string          // sent to the bot once per account to get access; empty = no password entry

	// Development: lets the Mini App work in a plain browser without Telegram.
	DevMode   bool
	DevUserID int64
}

func Load() (*Config, error) {
	c := &Config{
		Addr:           env("PLUFI_ADDR", ":8080"),
		DatabaseURL:    env("DATABASE_URL", "postgres://plufi:plufi@localhost:5544/plufi?sslmode=disable"),
		BotToken:       strings.TrimSpace(os.Getenv("BOT_TOKEN")),
		BotMode:        strings.ToLower(env("BOT_MODE", "auto")),
		WebhookURL:     strings.TrimRight(os.Getenv("WEBHOOK_URL"), "/"),
		WebhookSecret:  os.Getenv("WEBHOOK_SECRET"),
		WebAppURL:      strings.TrimSpace(os.Getenv("WEBAPP_URL")),
		Admins:         map[int64]bool{},
		AdminUsernames: map[string]bool{},
		AccessPassword: strings.TrimSpace(os.Getenv("ACCESS_PASSWORD")),
		DevMode:        isTrue(os.Getenv("DEV_MODE")),
		DevUserID:      1,
	}
	if v := os.Getenv("DEV_USER_ID"); v != "" {
		id, err := strconv.ParseInt(v, 10, 64)
		if err != nil {
			return nil, fmt.Errorf("DEV_USER_ID: %w", err)
		}
		c.DevUserID = id
	}
	for _, part := range strings.FieldsFunc(os.Getenv("ADMIN_USER_IDS"), func(r rune) bool { return r == ',' || r == ' ' }) {
		id, err := strconv.ParseInt(part, 10, 64)
		if err != nil {
			return nil, fmt.Errorf("ADMIN_USER_IDS: %q is not a number", part)
		}
		c.Admins[id] = true
	}
	for _, part := range strings.FieldsFunc(os.Getenv("ADMIN_USERNAMES"), func(r rune) bool { return r == ',' || r == ' ' }) {
		c.AdminUsernames[strings.ToLower(strings.TrimPrefix(part, "@"))] = true
	}
	if c.DevMode && len(c.Admins) == 0 && len(c.AdminUsernames) == 0 {
		c.Admins[c.DevUserID] = true // the browser test user can open the admin panel
	}
	if c.BotMode != "auto" && c.BotMode != "polling" && c.BotMode != "webhook" {
		return nil, fmt.Errorf("BOT_MODE must be auto, polling or webhook, got %q", c.BotMode)
	}
	if c.BotMode == "webhook" && c.BotToken != "" && c.WebhookURL == "" {
		return nil, fmt.Errorf("BOT_MODE=webhook needs WEBHOOK_URL")
	}
	if c.BotToken == "" && !c.DevMode {
		return nil, fmt.Errorf("BOT_TOKEN is required (or set DEV_MODE=true to try the app in a browser)")
	}
	return c, nil
}

// IsAdmin reports whether a Telegram user manages this instance.
func (c *Config) IsAdmin(id int64) bool {
	c.adminMu.RLock()
	defer c.adminMu.RUnlock()
	return c.Admins[id]
}

// AddAdmin makes an id an admin for the rest of the process.
func (c *Config) AddAdmin(id int64) {
	c.adminMu.Lock()
	c.Admins[id] = true
	c.adminMu.Unlock()
}

// AdminIDs lists the current admin ids.
func (c *Config) AdminIDs() []int64 {
	c.adminMu.RLock()
	defer c.adminMu.RUnlock()
	ids := make([]int64, 0, len(c.Admins))
	for id := range c.Admins {
		ids = append(ids, id)
	}
	return ids
}

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func isTrue(s string) bool {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "1", "true", "yes", "on":
		return true
	}
	return false
}
