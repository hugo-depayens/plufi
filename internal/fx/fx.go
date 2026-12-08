// Package fx keeps official exchange rates of the Central Bank of Uzbekistan
// (cbu.uz) and converts amounts between currencies through the sum.
package fx

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	Base      = "UZS"
	sourceURL = "https://cbu.uz/ru/arkhiv-kursov-valyut/json/"
)

// Rate is how many sum one unit of a currency costs.
type Rate struct {
	Rate float64 `json:"rate"`
	Diff float64 `json:"diff"` // change since the previous CBU quote
}

type Snapshot struct {
	Base   string          `json:"base"`
	Date   string          `json:"date"` // YYYY-MM-DD of the CBU quote
	Source string          `json:"source"`
	Rates  map[string]Rate `json:"rates"`
}

type Service struct {
	pool *pgxpool.Pool
	http *http.Client

	mu   sync.RWMutex
	snap Snapshot
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{
		pool: pool,
		http: &http.Client{Timeout: 20 * time.Second},
		snap: Snapshot{Base: Base, Source: "cbu.uz", Rates: map[string]Rate{}},
	}
}

// Run loads cached rates, then refreshes from cbu.uz every few hours.
func (s *Service) Run(ctx context.Context) {
	if err := s.loadLatest(ctx); err != nil {
		slog.Warn("fx: load cached rates", "err", err)
	}
	for {
		if err := s.refresh(ctx); err != nil {
			slog.Warn("fx: refresh from cbu.uz", "err", err)
		}
		wait := 3 * time.Hour
		if len(s.Snapshot().Rates) == 0 {
			wait = 5 * time.Minute // retry sooner while we have nothing
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

func (s *Service) Snapshot() Snapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.snap
}

// PerSum returns how many sum one unit of ccy costs.
func (s *Service) PerSum(ccy string) (float64, bool) {
	if ccy == Base {
		return 1, true
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	r, ok := s.snap.Rates[ccy]
	return r.Rate, ok && r.Rate > 0
}

// Convert turns minor units of `from` into minor units of `to`.
// Results in sum are rounded to whole sum: tiyin are not used in practice.
func (s *Service) Convert(minor int64, from, to string) (int64, error) {
	if from == to {
		return minor, nil
	}
	a, ok1 := s.PerSum(from)
	b, ok2 := s.PerSum(to)
	if !ok1 || !ok2 {
		return 0, fmt.Errorf("no exchange rate for %s→%s", from, to)
	}
	v := float64(minor) * a / b
	if to == Base {
		return int64(math.Round(v/100) * 100), nil
	}
	return int64(math.Round(v)), nil
}

type cbuItem struct {
	Ccy     string `json:"Ccy"`
	Nominal string `json:"Nominal"`
	Rate    string `json:"Rate"`
	Diff    string `json:"Diff"`
	Date    string `json:"Date"`
}

func (s *Service) refresh(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sourceURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "Plufi (open-source finance tracker)")
	resp, err := s.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("cbu.uz: %s", resp.Status)
	}
	var items []cbuItem
	if err := json.NewDecoder(resp.Body).Decode(&items); err != nil {
		return fmt.Errorf("cbu.uz: decode: %w", err)
	}
	snap := Snapshot{Base: Base, Source: "cbu.uz", Rates: map[string]Rate{}}
	batch := make([][]any, 0, len(items))
	for _, it := range items {
		rate, err1 := strconv.ParseFloat(strings.TrimSpace(it.Rate), 64)
		nominal, err2 := strconv.ParseFloat(strings.TrimSpace(it.Nominal), 64)
		diff, _ := strconv.ParseFloat(strings.TrimSpace(it.Diff), 64)
		date, err3 := time.Parse("02.01.2006", it.Date)
		if err1 != nil || err2 != nil || err3 != nil || nominal <= 0 || rate <= 0 {
			continue
		}
		r := Rate{Rate: rate / nominal, Diff: diff / nominal}
		snap.Rates[it.Ccy] = r
		snap.Date = date.Format("2006-01-02")
		batch = append(batch, []any{it.Ccy, date, r.Rate, r.Diff})
	}
	if len(snap.Rates) == 0 {
		return fmt.Errorf("cbu.uz: empty response")
	}
	for _, row := range batch {
		if _, err := s.pool.Exec(ctx, `
			INSERT INTO fx_rates (ccy, date, rate, diff) VALUES ($1, $2, $3, $4)
			ON CONFLICT (ccy, date) DO UPDATE SET rate = EXCLUDED.rate, diff = EXCLUDED.diff`, row...); err != nil {
			return err
		}
	}
	s.mu.Lock()
	s.snap = snap
	s.mu.Unlock()
	slog.Info("fx: rates updated", "date", snap.Date, "usd", snap.Rates["USD"].Rate)
	return nil
}

func (s *Service) loadLatest(ctx context.Context) error {
	rows, err := s.pool.Query(ctx, `
		SELECT DISTINCT ON (ccy) ccy, to_char(date, 'YYYY-MM-DD'), rate::float8, diff::float8
		FROM fx_rates ORDER BY ccy, date DESC`)
	if err != nil {
		return err
	}
	defer rows.Close()
	snap := Snapshot{Base: Base, Source: "cbu.uz", Rates: map[string]Rate{}}
	for rows.Next() {
		var ccy, date string
		var r Rate
		if err := rows.Scan(&ccy, &date, &r.Rate, &r.Diff); err != nil {
			return err
		}
		snap.Rates[ccy] = r
		if date > snap.Date {
			snap.Date = date
		}
	}
	if len(snap.Rates) > 0 {
		s.mu.Lock()
		s.snap = snap
		s.mu.Unlock()
	}
	return rows.Err()
}
