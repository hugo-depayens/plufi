package fx

import "testing"

func TestConvert(t *testing.T) {
	s := &Service{snap: Snapshot{Rates: map[string]Rate{"USD": {Rate: 12101.96}, "EUR": {Rate: 13153.62}}}}

	// $25.00 → sum, rounded to whole sum
	got, err := s.Convert(2500, "USD", "UZS")
	if err != nil || got != 30254900 {
		t.Fatalf("USD→UZS: %d %v", got, err)
	}
	// 1 210 196 sum → $100.00
	got, _ = s.Convert(121019600, "UZS", "USD")
	if got != 10000 {
		t.Fatalf("UZS→USD: %d", got)
	}
	// cross rate through sum
	got, _ = s.Convert(10000, "EUR", "USD")
	if got != 10869 {
		t.Fatalf("EUR→USD: %d", got)
	}
	if _, err := s.Convert(100, "XYZ", "UZS"); err == nil {
		t.Fatal("unknown currency must fail")
	}
}
