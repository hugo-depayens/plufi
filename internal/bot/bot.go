// Package bot handles Telegram updates: commands, quick text entry and reports.
package bot

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"plufi/internal/config"
	"plufi/internal/fx"
	"plufi/internal/i18n"
	"plufi/internal/report"
	"plufi/internal/store"
	"plufi/internal/tg"
)

type Bot struct {
	api *tg.Client
	st  *store.Store
	cfg *config.Config
	fx  *fx.Service

	public atomic.Bool // the public URL answers, so Mini App buttons work

	mu       sync.Mutex
	pending  map[string]pendingEntry
	attempts map[int64]*attempts
}

// pendingEntry waits for the user to pick a category from the inline keyboard.
type pendingEntry struct {
	userID  int64
	entry   Entry
	newName string // category name offered for creation
	note    string // note to store if the new category is created
	created time.Time
}

func New(api *tg.Client, st *store.Store, cfg *config.Config, rates *fx.Service) *Bot {
	return &Bot{api: api, st: st, cfg: cfg, fx: rates, pending: map[string]pendingEntry{}, attempts: map[int64]*attempts{}}
}

func (b *Bot) API() *tg.Client { return b.api }

// Setup registers commands and the menu button, and switches between webhook and polling.
func (b *Bot) Setup(ctx context.Context) error {
	me, err := b.api.GetMe(ctx)
	if err != nil {
		return fmt.Errorf("getMe (check BOT_TOKEN): %w", err)
	}
	slog.Info("bot authorized", "username", me.Username)
	for _, lang := range []string{"ru", "en"} {
		cmds := []tg.BotCommand{
			{Command: "start", Description: i18n.T(lang, "cmd_start")},
			{Command: "report", Description: i18n.T(lang, "cmd_report")},
			{Command: "today", Description: i18n.T(lang, "cmd_today")},
			{Command: "help", Description: i18n.T(lang, "cmd_help")},
		}
		code := lang
		if lang == "en" {
			code = "" // default for everyone else
		}
		if err := b.api.SetMyCommands(ctx, cmds, code); err != nil {
			slog.Warn("setMyCommands", "err", err)
		}
	}
	// In auto mode the domain may not work yet: the app buttons wait until it answers.
	b.public.Store(b.cfg.BotMode != "auto" || b.cfg.WebhookURL == "")
	if b.public.Load() {
		b.setMenuButton(ctx)
	}
	if b.cfg.BotMode == "webhook" {
		return b.api.SetWebhook(ctx, b.webhookURL(), b.cfg.WebhookSecret)
	}
	return b.api.DeleteWebhook(ctx)
}

// WebhookHandler receives updates from Telegram in webhook mode.
func (b *Bot) WebhookHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if b.cfg.WebhookSecret != "" &&
			subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Telegram-Bot-Api-Secret-Token")), []byte(b.cfg.WebhookSecret)) != 1 {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		var u tg.Update
		if err := json.NewDecoder(r.Body).Decode(&u); err != nil {
			http.Error(w, "bad update", http.StatusBadRequest)
			return
		}
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 30*time.Second)
		defer cancel()
		b.handle(ctx, u)
		w.WriteHeader(http.StatusOK)
	})
}

func (b *Bot) handle(ctx context.Context, u tg.Update) {
	defer func() {
		if r := recover(); r != nil {
			slog.Error("panic in update handler", "panic", r)
		}
	}()
	var err error
	switch {
	case u.Message != nil && u.Message.From != nil && u.Message.Chat.Type == "private":
		err = b.onMessage(ctx, u.Message)
	case u.CallbackQuery != nil:
		err = b.onCallback(ctx, u.CallbackQuery)
	}
	if err != nil {
		slog.Error("handle update", "update", u.UpdateID, "err", err)
	}
}

func (b *Bot) user(ctx context.Context, from *tg.User) (*store.User, error) {
	u, err := b.st.UpsertUser(ctx, store.TgUser{
		ID: from.ID, FirstName: from.FirstName, LastName: from.LastName,
		Username: from.Username, LanguageCode: from.LanguageCode,
	})
	if err != nil {
		return nil, err
	}
	return u, b.st.ClaimAdmin(ctx, b.cfg, u)
}

func (b *Bot) send(ctx context.Context, chatID int64, text string, kb *tg.InlineKeyboard) error {
	_, err := b.api.Send(ctx, tg.SendMessage{ChatID: chatID, Text: text, ParseMode: "HTML", ReplyMarkup: kb})
	return err
}

func (b *Bot) appButton(lang string) []tg.InlineButton {
	if b.cfg.WebAppURL == "" || !b.public.Load() {
		return nil
	}
	return []tg.InlineButton{{Text: "📱 " + i18n.T(lang, "open_app"), WebApp: &tg.WebAppInfo{URL: b.cfg.WebAppURL}}}
}

// welcome is the /start text; it points at the app only when the app button is there.
func (b *Bot) welcome(lang, name string) (string, *tg.InlineKeyboard) {
	text := i18n.T(lang, "welcome", html.EscapeString(name))
	btn := b.appButton(lang)
	if btn == nil {
		return text, nil
	}
	return text + i18n.T(lang, "welcome_app"), &tg.InlineKeyboard{InlineKeyboard: [][]tg.InlineButton{btn}}
}

func (b *Bot) onMessage(ctx context.Context, m *tg.Message) error {
	u, err := b.user(ctx, m.From)
	if err != nil {
		return err
	}
	if u, err = b.admit(ctx, u); err != nil {
		return err
	}
	if !u.Granted() {
		return b.locked(ctx, u, m)
	}
	if err := b.st.Touch(ctx, u.ID, 0, 1); err != nil {
		slog.Warn("touch", "user", u.ID, "err", err)
	}
	lang := u.Language
	text := strings.TrimSpace(m.Text)

	if strings.HasPrefix(text, "/") {
		cmd, arg, _ := strings.Cut(text, " ")
		cmd, _, _ = strings.Cut(cmd, "@")
		switch cmd {
		case "/start":
			text, kb := b.welcome(lang, u.FirstName)
			return b.send(ctx, m.Chat.ID, text, kb)
		case "/help":
			return b.send(ctx, m.Chat.ID, i18n.T(lang, "help"), nil)
		case "/report":
			month := time.Now().In(u.Location())
			if t, err := time.ParseInLocation("2006-01", strings.TrimSpace(arg), u.Location()); err == nil {
				month = t
			}
			return b.SendReport(ctx, u, month)
		case "/today":
			return b.today(ctx, u)
		}
		return b.send(ctx, m.Chat.ID, i18n.T(lang, "help"), nil)
	}

	e, ok := ParseEntry(text)
	if !ok {
		return b.send(ctx, m.Chat.ID, i18n.T(lang, "not_understood"), nil)
	}
	return b.quickEntry(ctx, u, m.Chat.ID, e)
}

// quickEntry saves "350 кофе" right away when the category is recognised,
// otherwise asks which category to use (offering to create a new one).
func (b *Bot) quickEntry(ctx context.Context, u *store.User, chatID int64, e Entry) error {
	words := strings.Fields(e.Rest)
	if len(words) > 0 {
		candidates := []struct{ name, note string }{
			{e.Rest, ""},
			{words[0], strings.Join(words[1:], " ")},
		}
		if len(words) > 2 {
			candidates = append(candidates, struct{ name, note string }{strings.Join(words[:2], " "), strings.Join(words[2:], " ")})
		}
		for _, c := range candidates {
			cat, err := b.st.MatchCategory(ctx, u.ID, e.Kind, c.name)
			if err == nil {
				return b.save(ctx, u, chatID, 0, e, cat.ID, c.note)
			}
			if !errors.Is(err, store.ErrNotFound) {
				return err
			}
		}
	}

	key := randomKey()
	p := pendingEntry{userID: u.ID, entry: e, created: time.Now()}
	if len(words) > 0 {
		p.newName = words[0]
		p.note = strings.Join(words[1:], " ")
	}
	b.mu.Lock()
	for k, v := range b.pending {
		if time.Since(v.created) > time.Hour {
			delete(b.pending, k)
		}
	}
	b.pending[key] = p
	b.mu.Unlock()

	cats, err := b.st.ListCategories(ctx, u.ID)
	if err != nil {
		return err
	}
	var rows [][]tg.InlineButton
	if p.newName != "" {
		rows = append(rows, []tg.InlineButton{{Text: i18n.T(u.Language, "create_cat", p.newName), CallbackData: "p:" + key + ":n"}})
	}
	var row []tg.InlineButton
	n := 0
	for _, c := range cats {
		if c.Kind != e.Kind || c.Archived {
			continue
		}
		row = append(row, tg.InlineButton{Text: strings.TrimSpace(c.Emoji + " " + c.Name), CallbackData: fmt.Sprintf("p:%s:%d", key, c.ID)})
		if len(row) == 3 {
			rows = append(rows, row)
			row = nil
		}
		if n++; n == 12 {
			break
		}
	}
	if len(row) > 0 {
		rows = append(rows, row)
	}
	return b.send(ctx, chatID, i18n.T(u.Language, "pick_category", signed(e, u)), &tg.InlineKeyboard{InlineKeyboard: rows})
}

func signed(e Entry, u *store.User) string {
	cur := u.Currency
	if e.Currency != "" {
		cur = e.Currency
	}
	s := i18n.Money(e.Amount, cur, u.Language)
	if e.Kind == "income" {
		return "+" + s
	}
	return "−" + s
}

// save stores the transaction and shows (or edits into) a confirmation with Undo.
func (b *Bot) save(ctx context.Context, u *store.User, chatID, editMsgID int64, e Entry, catID int64, note string) error {
	in := store.TxInput{Kind: e.Kind, Amount: e.Amount, CategoryID: &catID, Note: note, Source: "bot"}
	shown := signed(e, u)
	if e.Currency != "" && e.Currency != u.Currency {
		v, err := b.fx.Convert(e.Amount, e.Currency, u.Currency)
		if err != nil {
			return b.send(ctx, chatID, i18n.T(u.Language, "no_rate"), nil)
		}
		orig, cur := e.Amount, e.Currency
		in.Amount, in.OrigAmount, in.OrigCurrency = v, &orig, &cur
		shown += " (" + signed(Entry{Kind: e.Kind, Amount: v}, u) + ")"
	}
	t, err := b.st.CreateTransaction(ctx, u.ID, in)
	if err != nil {
		return err
	}
	label := strings.TrimSpace(t.CategoryEmoji + " " + html.EscapeString(t.CategoryName))
	if t.Note != "" {
		label += " · " + html.EscapeString(t.Note)
	}
	text := i18n.T(u.Language, "saved", shown, label)
	kb := &tg.InlineKeyboard{InlineKeyboard: [][]tg.InlineButton{{{Text: i18n.T(u.Language, "undo"), CallbackData: fmt.Sprintf("u:%d", t.ID)}}}}
	if editMsgID != 0 {
		return b.api.Edit(ctx, tg.EditMessageText{ChatID: chatID, MessageID: editMsgID, Text: text, ParseMode: "HTML", ReplyMarkup: kb})
	}
	return b.send(ctx, chatID, text, kb)
}

func (b *Bot) onCallback(ctx context.Context, q *tg.CallbackQuery) error {
	if q.Message == nil {
		return b.api.AnswerCallback(ctx, q.ID, "")
	}
	parts := strings.Split(q.Data, ":")
	if len(parts) == 2 && (parts[0] == "ag" || parts[0] == "ab") {
		id, err := strconv.ParseInt(parts[1], 10, 64)
		if err != nil {
			return err
		}
		return b.onAdminCallback(ctx, q, parts[0], id)
	}
	u, err := b.user(ctx, &q.From)
	if err != nil {
		return err
	}
	if !u.Granted() {
		return b.api.AnswerCallback(ctx, q.ID, i18n.T(u.Language, "no_access"))
	}
	chatID, msgID := q.Message.Chat.ID, q.Message.MessageID
	switch {
	case len(parts) == 3 && parts[0] == "p":
		b.mu.Lock()
		p, ok := b.pending[parts[1]]
		if ok {
			delete(b.pending, parts[1])
		}
		b.mu.Unlock()
		if !ok || p.userID != u.ID {
			b.api.AnswerCallback(ctx, q.ID, i18n.T(u.Language, "expired"))
			return b.api.Edit(ctx, tg.EditMessageText{ChatID: chatID, MessageID: msgID, Text: i18n.T(u.Language, "expired")})
		}
		b.api.AnswerCallback(ctx, q.ID, "")
		if parts[2] == "n" {
			cat, err := b.st.CreateCategory(ctx, u.ID, store.CategoryInput{Kind: p.entry.Kind, Name: p.newName})
			if err != nil {
				return err
			}
			return b.save(ctx, u, chatID, msgID, p.entry, cat.ID, p.note)
		}
		catID, err := strconv.ParseInt(parts[2], 10, 64)
		if err != nil {
			return err
		}
		return b.save(ctx, u, chatID, msgID, p.entry, catID, p.entry.Rest)

	case len(parts) == 2 && parts[0] == "u":
		id, err := strconv.ParseInt(parts[1], 10, 64)
		if err != nil {
			return err
		}
		if _, err := b.st.DeleteTransaction(ctx, u.ID, id); err != nil && !errors.Is(err, store.ErrNotFound) {
			return err
		}
		b.api.AnswerCallback(ctx, q.ID, i18n.T(u.Language, "undone"))
		return b.api.Edit(ctx, tg.EditMessageText{ChatID: chatID, MessageID: msgID,
			Text: "<s>" + html.EscapeString(q.Message.Text) + "</s>  " + i18n.T(u.Language, "undone"), ParseMode: "HTML"})
	}
	return b.api.AnswerCallback(ctx, q.ID, "")
}

func (b *Bot) today(ctx context.Context, u *store.User) error {
	loc := u.Location()
	now := time.Now().In(loc)
	from := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	txs, err := b.st.ListTransactions(ctx, u.ID, store.TxFilter{From: from, To: from.AddDate(0, 0, 1)})
	if err != nil {
		return err
	}
	var total int64
	var lines []string
	for _, t := range txs {
		if t.Kind != "expense" || t.DebtID != nil {
			continue
		}
		total += t.Amount
		name := t.CategoryName
		if name == "" {
			name = i18n.T(u.Language, "no_category")
		}
		line := fmt.Sprintf("%s %s — %s", t.CategoryEmoji, html.EscapeString(name), i18n.Money(t.Amount, u.Currency, u.Language))
		if t.Note != "" {
			line += " · <i>" + html.EscapeString(t.Note) + "</i>"
		}
		lines = append(lines, strings.TrimSpace(line))
	}
	if len(lines) == 0 {
		return b.send(ctx, u.ID, i18n.T(u.Language, "today_none"), nil)
	}
	return b.send(ctx, u.ID, i18n.T(u.Language, "today_title", i18n.Money(total, u.Currency, u.Language))+"\n\n"+strings.Join(lines, "\n"), nil)
}

// SendReport sends the month report to the user's chat.
func (b *Bot) SendReport(ctx context.Context, u *store.User, month time.Time) error {
	text, _, err := report.Build(ctx, b.st, b.fx, u, month)
	if err != nil {
		return err
	}
	var kb *tg.InlineKeyboard
	if btn := b.appButton(u.Language); btn != nil {
		kb = &tg.InlineKeyboard{InlineKeyboard: [][]tg.InlineButton{btn}}
	}
	return b.send(ctx, u.ID, text, kb)
}

// SendExport sends all transactions as a CSV file to the user's chat.
func (b *Bot) SendExport(ctx context.Context, u *store.User) error {
	data, err := ExportCSV(ctx, b.st, u)
	if err != nil {
		return err
	}
	name := "plufi-" + time.Now().In(u.Location()).Format("2006-01-02") + ".csv"
	return b.api.SendDocument(ctx, u.ID, name, data, i18n.T(u.Language, "export_caption"))
}

// ExportCSV renders every transaction of the user (Excel-friendly: BOM + semicolons).
func ExportCSV(ctx context.Context, st *store.Store, u *store.User) ([]byte, error) {
	txs, err := st.ListTransactions(ctx, u.ID, store.TxFilter{Limit: 100000})
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	buf.WriteString("\xEF\xBB\xBF") // UTF-8 BOM so Excel detects the encoding
	w := csv.NewWriter(&buf)
	w.Comma = ';'
	head := []string{"date", "type", "amount", "currency", "category", "debt", "note", "original amount", "original currency"}
	if u.Language == "ru" {
		head = []string{"дата", "тип", "сумма", "валюта", "категория", "долг", "заметка", "исходная сумма", "исходная валюта"}
	}
	w.Write(head)
	loc := u.Location()
	for _, t := range txs {
		amount := strconv.FormatFloat(float64(t.Amount)/100, 'f', 2, 64)
		if t.Kind == "expense" {
			amount = "-" + amount
		}
		if u.Language == "ru" {
			amount = strings.Replace(amount, ".", ",", 1)
		}
		var origAmount, origCur string
		if t.OrigAmount != nil && t.OrigCurrency != nil {
			origAmount = strconv.FormatFloat(float64(*t.OrigAmount)/100, 'f', 2, 64)
			if u.Language == "ru" {
				origAmount = strings.Replace(origAmount, ".", ",", 1)
			}
			origCur = *t.OrigCurrency
		}
		w.Write([]string{t.OccurredAt.In(loc).Format("2006-01-02 15:04"), t.Kind, amount, u.Currency,
			t.CategoryName, t.DebtName, t.Note, origAmount, origCur})
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

func randomKey() string {
	b := make([]byte, 5)
	rand.Read(b)
	return hex.EncodeToString(b)
}
