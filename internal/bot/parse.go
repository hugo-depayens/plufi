package bot

import (
	"math"
	"regexp"
	"strconv"
	"strings"
)

// Entry is a parsed quick-entry message like "350 кофе" or "+80000 зарплата".
type Entry struct {
	Kind     string // expense | income
	Amount   int64  // minor units of Currency
	Currency string // "" = the user's own currency
	Rest     string // text after the amount
}

// Currency markers people actually type: "$25", "25 usd", "10 евро", "500 руб".
var currencyRe = regexp.MustCompile(`(?i)(^|[\s\d+\-−])(\$|€|₽|usd|eur|rub|uzs|долл\p{L}*|бакс\p{L}*|евро|руб\p{L}*|сум\p{L}{0,2}|so'?m)($|[\s\d])`)

func currencyCode(tok string) string {
	t := strings.ToLower(tok)
	switch {
	case t == "$" || t == "usd" || strings.HasPrefix(t, "долл") || strings.HasPrefix(t, "бакс"):
		return "USD"
	case t == "€" || t == "eur" || t == "евро":
		return "EUR"
	case t == "₽" || t == "rub" || strings.HasPrefix(t, "руб"):
		return "RUB"
	}
	return "UZS"
}

// number: "1200", "1 200", "1200.50", "1,5", optionally followed by k/к/тыс (×1000)
const numberPattern = `(\d{1,3}(?:[ \x{00a0}\x{202f}]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(k|к|тыс\.?|т\.?)?`

var (
	amountFirst = regexp.MustCompile(`(?i)^` + numberPattern + `(?:\s+(.*))?$`)
	amountLast  = regexp.MustCompile(`(?i)^(.*?)\s+` + numberPattern + `$`)
)

func ParseEntry(text string) (Entry, bool) {
	s := strings.TrimSpace(text)
	e := Entry{Kind: "expense"}
	if m := currencyRe.FindStringSubmatchIndex(s); m != nil {
		e.Currency = currencyCode(s[m[4]:m[5]])
		s = strings.TrimSpace(s[:m[3]] + " " + s[m[6]:])
	}
	switch {
	case strings.HasPrefix(s, "+"):
		e.Kind = "income"
		s = strings.TrimSpace(s[1:])
	case strings.HasPrefix(s, "-"), strings.HasPrefix(s, "−"):
		_, size := firstRune(s)
		s = strings.TrimSpace(s[size:])
	}
	var whole, frac, mult string
	if m := amountFirst.FindStringSubmatch(s); m != nil {
		whole, frac, mult, e.Rest = m[1], m[2], m[3], m[4]
	} else if m := amountLast.FindStringSubmatch(s); m != nil {
		e.Rest, whole, frac, mult = m[1], m[2], m[3], m[4]
		if strings.HasPrefix(e.Rest, "+") {
			e.Kind = "income"
			e.Rest = strings.TrimSpace(e.Rest[1:])
		}
	} else {
		return e, false
	}
	whole = strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, whole)
	if len(frac) == 1 {
		frac += "0"
	}
	w, err := strconv.ParseFloat(whole+"."+orZero(frac), 64)
	if err != nil {
		return e, false
	}
	if mult != "" {
		w *= 1000
	}
	minor := math.Round(w * 100)
	if minor <= 0 || minor > 1e14 {
		return e, false
	}
	e.Amount = int64(minor)
	e.Rest = strings.Join(strings.Fields(e.Rest), " ")
	return e, true
}

func orZero(s string) string {
	if s == "" {
		return "0"
	}
	return s
}

func firstRune(s string) (rune, int) {
	for _, r := range s {
		return r, len(string(r))
	}
	return 0, 0
}
