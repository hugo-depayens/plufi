package api

import (
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"plufi/internal/bot"
	"plufi/internal/store"
)

var Version = "dev"

func (s *Server) config(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"version":      Version,
		"has_bot":      s.bot != nil,
		"bot_username": s.botUsername,
		"dev":          s.cfg.DevMode,
		"currencies":   store.Currencies,
	})
}

// getMe is the Mini App's first call, so it also counts an app open.
func (s *Server) getMe(w http.ResponseWriter, r *http.Request) error {
	u := userFrom(r)
	if err := s.st.Touch(r.Context(), u.ID, 1, 0); err != nil {
		slog.Warn("touch", "user", u.ID, "err", err)
	}
	return ok(w, u)
}

func (s *Server) patchMe(w http.ResponseWriter, r *http.Request) error {
	var p store.UserPatch
	if err := decode(r, &p); err != nil {
		return err
	}
	u, err := s.st.UpdateUser(r.Context(), userFrom(r).ID, p)
	if err != nil {
		return err
	}
	u.IsAdmin = s.cfg.IsAdmin(u.ID)
	return ok(w, u)
}

func (s *Server) overview(w http.ResponseWriter, r *http.Request) error {
	o, err := s.st.Overview(r.Context(), userFrom(r))
	if err != nil {
		return err
	}
	return ok(w, o)
}

// --- categories ---

func (s *Server) listCategories(w http.ResponseWriter, r *http.Request) error {
	cs, err := s.st.ListCategories(r.Context(), userFrom(r).ID)
	if err != nil {
		return err
	}
	return ok(w, cs)
}

func (s *Server) createCategory(w http.ResponseWriter, r *http.Request) error {
	var in store.CategoryInput
	if err := decode(r, &in); err != nil {
		return err
	}
	c, err := s.st.CreateCategory(r.Context(), userFrom(r).ID, in)
	if err != nil {
		return err
	}
	return ok(w, c)
}

func (s *Server) updateCategory(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var p store.CategoryPatch
	if err := decode(r, &p); err != nil {
		return err
	}
	c, err := s.st.UpdateCategory(r.Context(), userFrom(r).ID, id, p)
	if err != nil {
		return err
	}
	return ok(w, c)
}

func (s *Server) deleteCategory(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	archived, err := s.st.DeleteCategory(r.Context(), userFrom(r).ID, id)
	if err != nil {
		return err
	}
	return ok(w, map[string]bool{"archived": archived})
}

// --- transactions ---

func (s *Server) listTransactions(w http.ResponseWriter, r *http.Request) error {
	u := userFrom(r)
	q := r.URL.Query()
	f := store.TxFilter{}
	if q.Get("month") != "" || q.Get("all") == "" {
		m, err := monthParam(r, u)
		if err != nil {
			return err
		}
		f.From, f.To = store.MonthBounds(m, u.Location())
	}
	f.CategoryID, _ = strconv.ParseInt(q.Get("category_id"), 10, 64)
	f.DebtID, _ = strconv.ParseInt(q.Get("debt_id"), 10, 64)
	f.Limit, _ = strconv.Atoi(q.Get("limit"))
	if f.DebtID != 0 {
		f.From, f.To = time.Time{}, time.Time{} // whole history of a debt
	}
	txs, err := s.st.ListTransactions(r.Context(), u.ID, f)
	if err != nil {
		return err
	}
	return ok(w, txs)
}

func (s *Server) rates(w http.ResponseWriter, r *http.Request) error {
	return ok(w, s.fx.Snapshot())
}

// convert fills amount from an amount entered in another currency (CBU rate).
// When the original currency is the user's own, the original fields are dropped.
func (s *Server) convert(u *store.User, amount **int64, origAmount *int64, origCurrency **string) error {
	if *origCurrency == nil || **origCurrency == "" {
		return nil
	}
	if **origCurrency == u.Currency {
		if origAmount != nil {
			v := *origAmount
			*amount = &v
		}
		empty := ""
		*origCurrency = &empty
		return nil
	}
	if origAmount == nil || *origAmount <= 0 || *origAmount > store.MaxAmount {
		return badRequest("orig_amount required")
	}
	v, err := s.fx.Convert(*origAmount, **origCurrency, u.Currency)
	if err != nil {
		return &httpError{http.StatusServiceUnavailable, "no_rate"}
	}
	*amount = &v
	return nil
}

func (s *Server) createTransaction(w http.ResponseWriter, r *http.Request) error {
	var in store.TxInput
	if err := decode(r, &in); err != nil {
		return err
	}
	u := userFrom(r)
	amount := &in.Amount
	if err := s.convert(u, &amount, in.OrigAmount, &in.OrigCurrency); err != nil {
		return err
	}
	in.Amount = *amount
	if in.OrigCurrency != nil && *in.OrigCurrency == "" {
		in.OrigCurrency, in.OrigAmount = nil, nil
	}
	t, err := s.st.CreateTransaction(r.Context(), u.ID, in)
	if err != nil {
		return err
	}
	return ok(w, t)
}

func (s *Server) updateTransaction(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var p store.TxPatch
	if err := decode(r, &p); err != nil {
		return err
	}
	u := userFrom(r)
	if err := s.convert(u, &p.Amount, p.OrigAmount, &p.OrigCurrency); err != nil {
		return err
	}
	t, err := s.st.UpdateTransaction(r.Context(), u.ID, id, p)
	if err != nil {
		return err
	}
	return ok(w, t)
}

func (s *Server) deleteTransaction(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	t, err := s.st.DeleteTransaction(r.Context(), userFrom(r).ID, id)
	if err != nil {
		return err
	}
	return ok(w, t)
}

func (s *Server) summary(w http.ResponseWriter, r *http.Request) error {
	u := userFrom(r)
	m, err := monthParam(r, u)
	if err != nil {
		return err
	}
	sum, err := s.st.MonthSummary(r.Context(), u, m)
	if err != nil {
		return err
	}
	return ok(w, sum)
}

// --- debts ---

func (s *Server) listDebts(w http.ResponseWriter, r *http.Request) error {
	ds, err := s.st.ListDebts(r.Context(), userFrom(r).ID)
	if err != nil {
		return err
	}
	return ok(w, ds)
}

func (s *Server) createDebt(w http.ResponseWriter, r *http.Request) error {
	var in store.DebtInput
	if err := decode(r, &in); err != nil {
		return err
	}
	d, err := s.st.CreateDebt(r.Context(), userFrom(r).ID, in)
	if err != nil {
		return err
	}
	return ok(w, d)
}

func (s *Server) updateDebt(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var p store.DebtPatch
	if err := decode(r, &p); err != nil {
		return err
	}
	d, err := s.st.UpdateDebt(r.Context(), userFrom(r).ID, id, p)
	if err != nil {
		return err
	}
	return ok(w, d)
}

func (s *Server) deleteDebt(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	if err := s.st.DeleteDebt(r.Context(), userFrom(r).ID, id); err != nil {
		return err
	}
	return ok(w, map[string]bool{"ok": true})
}

func (s *Server) addPayment(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	var in store.PaymentInput
	if err := decode(r, &in); err != nil {
		return err
	}
	t, err := s.st.AddDebtPayment(r.Context(), userFrom(r).ID, id, in)
	if err != nil {
		return err
	}
	return ok(w, t)
}

// --- export & reports ---

func (s *Server) exportCSV(w http.ResponseWriter, r *http.Request) error {
	u := userFrom(r)
	data, err := bot.ExportCSV(r.Context(), s.st, u)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="plufi-`+time.Now().Format("2006-01-02")+`.csv"`)
	w.Write(data)
	return nil
}

func (s *Server) exportSend(w http.ResponseWriter, r *http.Request) error {
	if s.bot == nil {
		return &httpError{http.StatusServiceUnavailable, "no_bot"}
	}
	if err := s.bot.SendExport(r.Context(), userFrom(r)); err != nil {
		return err
	}
	return ok(w, map[string]bool{"ok": true})
}

func (s *Server) reportSend(w http.ResponseWriter, r *http.Request) error {
	if s.bot == nil {
		return &httpError{http.StatusServiceUnavailable, "no_bot"}
	}
	u := userFrom(r)
	var in struct {
		Month string `json:"month"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	month := time.Now().In(u.Location())
	if in.Month != "" {
		t, err := time.ParseInLocation("2006-01", in.Month, u.Location())
		if err != nil {
			return badRequest("month must be YYYY-MM")
		}
		month = t
	}
	if err := s.bot.SendReport(r.Context(), u, month); err != nil {
		return err
	}
	return ok(w, map[string]bool{"ok": true})
}
