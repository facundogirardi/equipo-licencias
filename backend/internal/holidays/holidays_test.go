package holidays

import (
	"testing"
	"time"
)

func TestEasterSunday(t *testing.T) {
	cases := map[int]string{2024: "2024-03-31", 2025: "2025-04-20", 2026: "2026-04-05", 2027: "2027-03-28"}
	for y, want := range cases {
		if got := easterSunday(y).Format(time.DateOnly); got != want {
			t.Errorf("Pascua %d = %s, want %s", y, got, want)
		}
	}
}

func TestMoveable(t *testing.T) {
	cases := map[string]string{
		"2026-08-17": "2026-08-17", // lunes: queda
		"2025-10-12": "2025-10-12", // domingo: queda
		"2026-11-20": "2026-11-23", // viernes -> lunes siguiente
		"2025-06-17": "2025-06-16", // martes -> lunes anterior
		"2027-06-17": "2027-06-21", // jueves -> lunes siguiente
	}
	for in, want := range cases {
		d, _ := time.Parse(time.DateOnly, in)
		if got := moveable(d).Format(time.DateOnly); got != want {
			t.Errorf("moveable(%s) = %s, want %s", in, got, want)
		}
	}
}

func TestComputedHasCarnival(t *testing.T) {
	found := map[string]bool{}
	for _, h := range Computed(2026) {
		found[h.Date] = true
	}
	for _, d := range []string{"2026-02-16", "2026-02-17", "2026-04-03", "2026-12-08"} {
		if !found[d] {
			t.Errorf("falta feriado %s", d)
		}
	}
}
