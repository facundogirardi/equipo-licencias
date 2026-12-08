// Package holidays obtiene los feriados nacionales de Argentina.
//
// Fuente principal: API pública de ArgentinaDatos (https://argentinadatos.com),
// que publica los feriados oficiales incluyendo traslados y días puente.
// Si la API no responde, se calcula una lista aproximada localmente
// (fijos + Carnaval/Semana Santa + regla de traslado de la Ley 27.399, sin puentes).
package holidays

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"sort"
	"sync"
	"time"

	"equipo-licencias/internal/model"
)

const (
	defaultBaseURL = "https://api.argentinadatos.com/v1/feriados"
	okTTL          = 24 * time.Hour
	fallbackTTL    = 30 * time.Minute
)

type cacheEntry struct {
	items   []model.Holiday
	expires time.Time
}

type Service struct {
	BaseURL string
	client  *http.Client
	mu      sync.Mutex
	cache   map[int]cacheEntry
}

func NewService() *Service {
	return &Service{
		BaseURL: defaultBaseURL,
		client:  &http.Client{Timeout: 8 * time.Second},
		cache:   map[int]cacheEntry{},
	}
}

// National devuelve los feriados nacionales del año, ordenados por fecha.
func (s *Service) National(ctx context.Context, year int) []model.Holiday {
	s.mu.Lock()
	if e, ok := s.cache[year]; ok && time.Now().Before(e.expires) {
		s.mu.Unlock()
		return e.items
	}
	s.mu.Unlock()

	items, err := s.fetch(ctx, year)
	ttl := okTTL
	if err != nil || len(items) == 0 {
		slog.Warn("no se pudieron obtener feriados de la API, usando cálculo local", "year", year, "err", err)
		items = Computed(year)
		ttl = fallbackTTL
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Date < items[j].Date })

	s.mu.Lock()
	s.cache[year] = cacheEntry{items: items, expires: time.Now().Add(ttl)}
	s.mu.Unlock()
	return items
}

func (s *Service) fetch(ctx context.Context, year int) ([]model.Holiday, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/%d", s.BaseURL, year), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("status %d", resp.StatusCode)
	}
	var raw []struct {
		Fecha  string `json:"fecha"`
		Tipo   string `json:"tipo"`
		Nombre string `json:"nombre"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&raw); err != nil {
		return nil, err
	}
	out := make([]model.Holiday, 0, len(raw))
	for _, r := range raw {
		out = append(out, model.Holiday{Date: r.Fecha, Name: r.Nombre, Type: r.Tipo, Source: "nacional"})
	}
	return out, nil
}

// Computed calcula los feriados nacionales de forma aproximada (sin días puente).
func Computed(year int) []model.Holiday {
	d := func(m time.Month, day int) time.Time { return time.Date(year, m, day, 12, 0, 0, 0, time.UTC) }
	easter := easterSunday(year)

	var out []model.Holiday
	add := func(t time.Time, name, typ string) {
		out = append(out, model.Holiday{Date: t.Format("2006-01-02"), Name: name, Type: typ, Source: "nacional"})
	}

	add(d(time.January, 1), "Año nuevo", "inamovible")
	add(easter.AddDate(0, 0, -48), "Carnaval", "inamovible")
	add(easter.AddDate(0, 0, -47), "Carnaval", "inamovible")
	add(d(time.March, 24), "Día Nacional de la Memoria por la Verdad y la Justicia", "inamovible")
	add(d(time.April, 2), "Día del Veterano y de los Caídos en la Guerra de Malvinas", "inamovible")
	add(easter.AddDate(0, 0, -2), "Viernes Santo", "inamovible")
	add(d(time.May, 1), "Día del Trabajador", "inamovible")
	add(d(time.May, 25), "Día de la Revolución de Mayo", "inamovible")
	add(moveable(d(time.June, 17)), "Paso a la Inmortalidad del General Martín Miguel de Güemes", "trasladable")
	add(d(time.June, 20), "Paso a la Inmortalidad del General Manuel Belgrano", "inamovible")
	add(d(time.July, 9), "Día de la Independencia", "inamovible")
	add(moveable(d(time.August, 17)), "Paso a la Inmortalidad del General José de San Martín", "trasladable")
	add(moveable(d(time.October, 12)), "Día del Respeto a la Diversidad Cultural", "trasladable")
	add(moveable(d(time.November, 20)), "Día de la Soberanía Nacional", "trasladable")
	add(d(time.December, 8), "Inmaculada Concepción de María", "inamovible")
	add(d(time.December, 25), "Navidad", "inamovible")
	return out
}

// moveable aplica la regla general de la Ley 27.399:
// martes/miércoles -> lunes anterior; jueves/viernes -> lunes siguiente.
func moveable(t time.Time) time.Time {
	switch t.Weekday() {
	case time.Tuesday:
		return t.AddDate(0, 0, -1)
	case time.Wednesday:
		return t.AddDate(0, 0, -2)
	case time.Thursday:
		return t.AddDate(0, 0, 4)
	case time.Friday:
		return t.AddDate(0, 0, 3)
	}
	return t
}

// easterSunday usa el algoritmo de Meeus/Jones/Butcher (calendario gregoriano).
func easterSunday(year int) time.Time {
	a := year % 19
	b := year / 100
	c := year % 100
	d := b / 4
	e := b % 4
	f := (b + 8) / 25
	g := (b - f + 1) / 3
	h := (19*a + b - d - g + 15) % 30
	i := c / 4
	k := c % 4
	l := (32 + 2*e + 2*i - h - k) % 7
	m := (a + 11*h + 22*l) / 451
	month := (h + l - 7*m + 114) / 31
	day := (h+l-7*m+114)%31 + 1
	return time.Date(year, time.Month(month), day, 12, 0, 0, 0, time.UTC)
}
