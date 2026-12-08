// Package api serves the Mini App's JSON API and static files.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"plufi/internal/auth"
	"plufi/internal/bot"
	"plufi/internal/config"
	"plufi/internal/fx"
	"plufi/internal/store"
)

type Server struct {
	st          *store.Store
	cfg         *config.Config
	bot         *bot.Bot // nil when running without a bot token (dev mode)
	fx          *fx.Service
	static      fs.FS
	botUsername string

	seenMu sync.Mutex
	seen   map[int64]time.Time // last profile refresh per user
}

func New(st *store.Store, cfg *config.Config, b *bot.Bot, rates *fx.Service, static fs.FS, botUsername string) *Server {
	return &Server{st: st, cfg: cfg, bot: b, fx: rates, static: static, botUsername: botUsername, seen: map[int64]time.Time{}}
}

type ctxKey struct{}

func userFrom(r *http.Request) *store.User { return r.Context().Value(ctxKey{}).(*store.User) }

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	a := func(pattern string, h func(http.ResponseWriter, *http.Request) error) {
		mux.Handle(pattern, s.authed(h))
	}
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok")) })
	mux.HandleFunc("GET /api/config", s.config)

	a("GET /api/me", s.getMe)
	a("PATCH /api/me", s.patchMe)
	a("GET /api/overview", s.overview)
	a("GET /api/rates", s.rates)

	a("GET /api/categories", s.listCategories)
	a("POST /api/categories", s.createCategory)
	a("PATCH /api/categories/{id}", s.updateCategory)
	a("DELETE /api/categories/{id}", s.deleteCategory)

	a("GET /api/transactions", s.listTransactions)
	a("POST /api/transactions", s.createTransaction)
	a("PATCH /api/transactions/{id}", s.updateTransaction)
	a("DELETE /api/transactions/{id}", s.deleteTransaction)

	a("GET /api/summary", s.summary)

	a("GET /api/debts", s.listDebts)
	a("POST /api/debts", s.createDebt)
	a("PATCH /api/debts/{id}", s.updateDebt)
	a("DELETE /api/debts/{id}", s.deleteDebt)
	a("POST /api/debts/{id}/payments", s.addPayment)

	a("GET /api/export.csv", s.exportCSV)
	a("POST /api/export/send", s.exportSend)
	a("POST /api/report/send", s.reportSend)

	a("GET /api/admin/overview", s.admin(s.adminOverview))
	a("GET /api/admin/users", s.admin(s.adminUsers))
	a("GET /api/admin/users/{id}", s.admin(s.adminUser))
	a("POST /api/admin/users/{id}/access", s.admin(s.adminSetAccess))
	a("PATCH /api/admin/settings", s.admin(s.adminSettings))

	if s.bot != nil && s.cfg.BotMode != "polling" && s.cfg.WebhookURL != "" {
		mux.Handle("POST /tg/webhook", s.bot.WebhookHandler())
	}
	mux.Handle("/", s.spa())
	return logRequests(mux)
}

// --- auth ---

func (s *Server) authed(h func(http.ResponseWriter, *http.Request) error) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, err := s.authenticate(r)
		if err != nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized", "detail": err.Error()})
			return
		}
		if !u.Granted() {
			// The Mini App shows a "send the password to the bot" screen for this.
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "no_access", "access": u.Access})
			return
		}
		r = r.WithContext(context.WithValue(r.Context(), ctxKey{}, u))
		if err := h(w, r); err != nil {
			writeError(w, r, err)
		}
	})
}

func (s *Server) authenticate(r *http.Request) (*store.User, error) {
	scheme, data, _ := strings.Cut(r.Header.Get("Authorization"), " ")
	var tgUser store.TgUser
	switch {
	case scheme == "tma" && data != "" && s.cfg.BotToken != "":
		wu, err := auth.Validate(data, s.cfg.BotToken, 7*24*time.Hour)
		if err != nil {
			return nil, err
		}
		tgUser = store.TgUser{ID: wu.ID, FirstName: wu.FirstName, LastName: wu.LastName,
			Username: wu.Username, PhotoURL: wu.PhotoURL, LanguageCode: wu.LanguageCode}
	case s.cfg.DevMode:
		tgUser = store.TgUser{ID: s.cfg.DevUserID, FirstName: "Dev", LanguageCode: "ru"}
	default:
		return nil, errors.New("missing Telegram init data")
	}
	u, err := s.loadUser(r.Context(), tgUser)
	if err != nil {
		return nil, err
	}
	u.IsAdmin = s.cfg.IsAdmin(u.ID)
	return s.st.Admit(r.Context(), u, u.IsAdmin)
}

// loadUser refreshes the profile at most every 10 minutes; otherwise it just reads the user.
func (s *Server) loadUser(ctx context.Context, tgUser store.TgUser) (*store.User, error) {
	s.seenMu.Lock()
	fresh := time.Since(s.seen[tgUser.ID]) < 10*time.Minute
	s.seenMu.Unlock()
	if fresh {
		if u, err := s.st.GetUser(ctx, tgUser.ID); err == nil {
			return u, nil
		}
	}
	u, err := s.st.UpsertUser(ctx, tgUser)
	if err != nil {
		return nil, err
	}
	if err := s.st.ClaimAdmin(ctx, s.cfg, u); err != nil {
		return nil, err
	}
	s.seenMu.Lock()
	s.seen[tgUser.ID] = time.Now()
	s.seenMu.Unlock()
	return u, nil
}

// --- helpers ---

type httpError struct {
	status int
	msg    string
}

func (e *httpError) Error() string { return e.msg }

func badRequest(msg string) error { return &httpError{http.StatusBadRequest, msg} }

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func ok(w http.ResponseWriter, v any) error {
	writeJSON(w, http.StatusOK, v)
	return nil
}

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	var he *httpError
	switch {
	case errors.As(err, &he):
		writeJSON(w, he.status, map[string]string{"error": he.msg})
	case errors.Is(err, store.ErrNotFound):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not_found"})
	case errors.Is(err, store.ErrInvalid):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid"})
	case errors.Is(err, store.ErrConflict):
		writeJSON(w, http.StatusConflict, map[string]string{"error": "conflict"})
	default:
		slog.Error("api error", "method", r.Method, "path", r.URL.Path, "err", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal"})
	}
}

func decode(r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(nil, r.Body, 1<<20)
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		return badRequest("bad json: " + err.Error())
	}
	return nil
}

func pathID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, badRequest("bad id")
	}
	return id, nil
}

// monthParam parses ?month=YYYY-MM in the user's zone; default is the current month.
func monthParam(r *http.Request, u *store.User) (time.Time, error) {
	loc := u.Location()
	m := r.URL.Query().Get("month")
	if m == "" {
		return time.Now().In(loc), nil
	}
	t, err := time.ParseInLocation("2006-01", m, loc)
	if err != nil {
		return time.Time{}, badRequest("month must be YYYY-MM")
	}
	return t, nil
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: 200}
		next.ServeHTTP(rec, r)
		if strings.HasPrefix(r.URL.Path, "/api/") || rec.status >= 500 {
			slog.Debug("http", "method", r.Method, "path", r.URL.Path, "status", rec.status, "dur", time.Since(start))
		}
	})
}

// spa serves the built Mini App; unknown paths fall back to index.html.
func (s *Server) spa() http.Handler {
	files := http.FileServerFS(s.static)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, "/")
		if p != "" {
			if _, err := fs.Stat(s.static, p); err == nil {
				if strings.HasPrefix(p, "assets/") {
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				}
				files.ServeHTTP(w, r)
				return
			}
			if strings.HasPrefix(p, "api/") || strings.Contains(p, ".") {
				http.NotFound(w, r)
				return
			}
		}
		index, err := fs.ReadFile(s.static, "index.html")
		if err != nil {
			http.Error(w, "frontend is not built: run `npm run build` in web/", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.Write(index)
	})
}
