package bot

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"fmt"
	"html"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"plufi/internal/i18n"
	"plufi/internal/store"
	"plufi/internal/tg"
)

const (
	maxAttempts = 5
	lockout     = time.Hour
)

// attempts counts wrong passwords per account to stop guessing.
type attempts struct {
	n    int
	last time.Time
}

// admit lets the account in if it qualifies without a password (owner or open mode)
// and tells the admins when someone joins in open mode.
func (b *Bot) admit(ctx context.Context, u *store.User) (*store.User, error) {
	was := u.Access
	u, err := b.st.Admit(ctx, u, b.cfg.IsAdmin(u.ID))
	if err != nil {
		return nil, err
	}
	if was != "granted" && u.Granted() && u.AccessVia == store.ViaOpen {
		b.notifyAdmins(ctx, "admin_joined_open", u, nil)
	}
	return u, nil
}

// locked answers an account without access: asks for the password and checks it.
func (b *Bot) locked(ctx context.Context, u *store.User, m *tg.Message) error {
	lang := u.Language
	if u.Access == "blocked" {
		return b.send(ctx, m.Chat.ID, i18n.T(lang, "access_blocked"), nil)
	}
	if u.New {
		// One request per account, with buttons so an admin can let them in from the chat.
		b.notifyAdmins(ctx, "admin_new", u, &tg.InlineKeyboard{InlineKeyboard: [][]tg.InlineButton{{
			{Text: i18n.T("ru", "admin_let_in"), CallbackData: fmt.Sprintf("ag:%d", u.ID)},
			{Text: i18n.T("ru", "admin_decline"), CallbackData: fmt.Sprintf("ab:%d", u.ID)},
		}}})
	}
	text := strings.TrimSpace(m.Text)
	if b.cfg.AccessPassword == "" {
		return b.send(ctx, m.Chat.ID, i18n.T(lang, "wait_admin"), nil)
	}
	if text == "" || strings.HasPrefix(text, "/") {
		return b.send(ctx, m.Chat.ID, i18n.T(lang, "ask_password", html.EscapeString(u.FirstName)), nil)
	}

	b.mu.Lock()
	a := b.attempts[u.ID]
	if a != nil && time.Since(a.last) > lockout {
		a = nil
		delete(b.attempts, u.ID)
	}
	if a != nil && a.n >= maxAttempts {
		b.mu.Unlock()
		return b.send(ctx, m.Chat.ID, i18n.T(lang, "too_many"), nil)
	}
	b.mu.Unlock()

	if !passwordMatches(text, b.cfg.AccessPassword) {
		b.mu.Lock()
		if a == nil {
			a = &attempts{}
			b.attempts[u.ID] = a
		}
		a.n++
		a.last = time.Now()
		left := maxAttempts - a.n
		b.mu.Unlock()
		if left <= 0 {
			return b.send(ctx, m.Chat.ID, i18n.T(lang, "too_many"), nil)
		}
		return b.send(ctx, m.Chat.ID, i18n.T(lang, "wrong_password", left), nil)
	}

	b.mu.Lock()
	delete(b.attempts, u.ID)
	b.mu.Unlock()
	// Don't leave the password sitting in the chat history.
	if err := b.api.DeleteMessage(ctx, m.Chat.ID, m.MessageID); err != nil {
		slog.Debug("delete password message", "err", err)
	}
	u, err := b.st.SetAccess(ctx, u.ID, "granted", store.ViaPassword)
	if err != nil {
		return err
	}
	b.notifyAdmins(ctx, "admin_joined_pw", u, nil)
	return b.NotifyGranted(ctx, u)
}

// passwordMatches compares in constant time (hashing first evens out the lengths).
func passwordMatches(got, want string) bool {
	g, w := sha256.Sum256([]byte(got)), sha256.Sum256([]byte(want))
	return subtle.ConstantTimeCompare(g[:], w[:]) == 1
}

// NotifyGranted welcomes an account that has just got access.
func (b *Bot) NotifyGranted(ctx context.Context, u *store.User) error {
	var kb *tg.InlineKeyboard
	if btn := b.appButton(u.Language); btn != nil {
		kb = &tg.InlineKeyboard{InlineKeyboard: [][]tg.InlineButton{btn}}
	}
	text := i18n.T(u.Language, "access_granted") + i18n.T(u.Language, "welcome", html.EscapeString(u.FirstName))
	return b.send(ctx, u.ID, text, kb)
}

// who renders an account for admin messages: name, @username and id.
func who(u *store.User) string {
	name := strings.TrimSpace(u.FirstName + " " + u.LastName)
	if name == "" {
		name = "—"
	}
	s := "<b>" + html.EscapeString(name) + "</b>"
	if u.Username != "" {
		s += " @" + html.EscapeString(u.Username)
	}
	return s + " (<code>" + strconv.FormatInt(u.ID, 10) + "</code>)"
}

func (b *Bot) notifyAdmins(ctx context.Context, key string, u *store.User, kb *tg.InlineKeyboard) {
	for _, id := range b.cfg.AdminIDs() {
		if id == u.ID {
			continue
		}
		lang := "ru"
		if a, err := b.st.GetUser(ctx, id); err == nil {
			lang = a.Language
		}
		if err := b.send(ctx, id, i18n.T(lang, key, who(u)), kb); err != nil {
			slog.Warn("notify admin", "admin", id, "err", err)
		}
	}
}

// onAdminCallback handles the Let in / Decline buttons under a join request.
func (b *Bot) onAdminCallback(ctx context.Context, q *tg.CallbackQuery, action string, id int64) error {
	if !b.cfg.IsAdmin(q.From.ID) || b.cfg.IsAdmin(id) {
		return b.api.AnswerCallback(ctx, q.ID, "")
	}
	access, key := "granted", "admin_granted"
	if action == "ab" {
		access, key = "blocked", "admin_blocked"
	}
	before, err := b.st.GetUser(ctx, id)
	if err != nil {
		return err
	}
	u, err := b.st.SetAccess(ctx, id, access, store.ViaAdmin)
	if err != nil {
		return err
	}
	b.api.AnswerCallback(ctx, q.ID, "")
	if access == "granted" && !before.Granted() {
		if err := b.NotifyGranted(ctx, u); err != nil {
			slog.Warn("notify granted", "user", id, "err", err)
		}
	}
	lang := "ru"
	if a, err := b.st.GetUser(ctx, q.From.ID); err == nil {
		lang = a.Language
	}
	return b.api.Edit(ctx, tg.EditMessageText{ChatID: q.Message.Chat.ID, MessageID: q.Message.MessageID,
		Text: i18n.T(lang, key, who(u)), ParseMode: "HTML"})
}
