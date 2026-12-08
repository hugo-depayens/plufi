package api

import (
	"log/slog"
	"net/http"

	"plufi/internal/store"
)

// admin wraps a handler so only ADMIN_USER_IDS reach it.
func (s *Server) admin(h func(http.ResponseWriter, *http.Request) error) func(http.ResponseWriter, *http.Request) error {
	return func(w http.ResponseWriter, r *http.Request) error {
		if !userFrom(r).IsAdmin {
			return &httpError{http.StatusForbidden, "admin_only"}
		}
		return h(w, r)
	}
}

func (s *Server) adminOverview(w http.ResponseWriter, r *http.Request) error {
	o, err := s.st.AdminOverview(r.Context(), userFrom(r).Timezone)
	if err != nil {
		return err
	}
	o.PasswordSet = s.cfg.AccessPassword != ""
	return ok(w, o)
}

func (s *Server) adminUsers(w http.ResponseWriter, r *http.Request) error {
	users, err := s.st.AdminUsers(r.Context())
	if err != nil {
		return err
	}
	for _, a := range users {
		a.IsAdmin = s.cfg.IsAdmin(a.ID)
	}
	return ok(w, users)
}

func (s *Server) adminUser(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	a, err := s.st.AdminUser(r.Context(), id)
	if err != nil {
		return err
	}
	a.IsAdmin = s.cfg.IsAdmin(a.ID)
	return ok(w, a)
}

func (s *Server) adminSetAccess(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var body struct {
		Access string `json:"access"` // granted | blocked
	}
	if err := decode(r, &body); err != nil {
		return err
	}
	if body.Access != "granted" && body.Access != "blocked" {
		return badRequest("access must be granted or blocked")
	}
	if id == userFrom(r).ID || s.cfg.IsAdmin(id) {
		return badRequest("admins always have access")
	}
	before, err := s.st.GetUser(r.Context(), id)
	if err != nil {
		return err
	}
	u, err := s.st.SetAccess(r.Context(), id, body.Access, store.ViaAdmin)
	if err != nil {
		return err
	}
	if s.bot != nil && body.Access == "granted" && !before.Granted() {
		if err := s.bot.NotifyGranted(r.Context(), u); err != nil {
			slog.Warn("notify granted", "user", id, "err", err)
		}
	}
	a, err := s.st.AdminUser(r.Context(), id)
	if err != nil {
		return err
	}
	return ok(w, a)
}

func (s *Server) adminSettings(w http.ResponseWriter, r *http.Request) error {
	var body struct {
		OpenAccess *bool `json:"open_access"`
	}
	if err := decode(r, &body); err != nil {
		return err
	}
	if body.OpenAccess != nil {
		if err := s.st.SetOpenAccess(r.Context(), *body.OpenAccess); err != nil {
			return err
		}
	}
	return s.adminOverview(w, r)
}
