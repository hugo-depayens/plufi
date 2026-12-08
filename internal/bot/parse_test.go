package bot

import "testing"

func TestParseEntry(t *testing.T) {
	cases := []struct {
		in     string
		kind   string
		amount int64
		rest   string
		ok     bool
	}{
		{"350 кофе", "expense", 35000, "кофе", true},
		{"1 200 такси до дома", "expense", 120000, "такси до дома", true},
		{"12.5 coffee", "expense", 1250, "coffee", true},
		{"12,05", "expense", 1205, "", true},
		{"+80000 зарплата", "income", 8000000, "зарплата", true},
		{"1.5к продукты", "expense", 150000, "продукты", true},
		{"2k food", "expense", 200000, "food", true},
		{"кофе 350", "expense", 35000, "кофе", true},
		{"+зарплата 80000", "income", 8000000, "зарплата", true},
		{"привет", "", 0, "", false},
		{"0 кофе", "", 0, "", false},
		{"$25 кофе", "expense", 2500, "кофе", true},
		{"25$ такси", "expense", 2500, "такси", true},
		{"10 евро подарок", "expense", 1000, "подарок", true},
		{"+500 usd премия", "income", 50000, "премия", true},
		{"45000 сум сумка", "expense", 4500000, "сумка", true},
	}
	for _, c := range cases {
		e, ok := ParseEntry(c.in)
		if ok != c.ok {
			t.Errorf("%q: ok=%v, want %v", c.in, ok, c.ok)
			continue
		}
		if !ok {
			continue
		}
		if e.Kind != c.kind || e.Amount != c.amount || e.Rest != c.rest {
			t.Errorf("%q: got %+v, want %s %d %q", c.in, e, c.kind, c.amount, c.rest)
		}
	}
}
