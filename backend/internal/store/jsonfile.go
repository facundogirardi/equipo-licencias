package store

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"sync"

	"equipo-licencias/internal/model"
)

// JSONStore guarda todo en un archivo JSON. Pensado para desarrollo local.
type JSONStore struct {
	mu   sync.Mutex
	path string
	data jsonData
}

type jsonData struct {
	People        []model.Person       `json:"people"`
	Leaves        []model.Leave        `json:"leaves"`
	ExtraHolidays []model.ExtraHoliday `json:"extraHolidays"`
	HOExceptions  []model.HOException  `json:"hoExceptions"`
	Users         []model.User         `json:"users"`
	Settings      model.Settings       `json:"settings"`
	AlertAcks     []model.AlertAck     `json:"alertAcks"`
}

func NewJSONStore(path string) (*JSONStore, error) {
	s := &JSONStore{path: path}
	b, err := os.ReadFile(path)
	switch {
	case errors.Is(err, os.ErrNotExist):
		// archivo nuevo
	case err != nil:
		return nil, err
	default:
		if err := json.Unmarshal(b, &s.data); err != nil {
			return nil, err
		}
	}
	return s, nil
}

// save escribe de forma atómica (archivo temporal + rename). Llamar con mu tomado.
func (s *JSONStore) save() error {
	b, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return err
	}
	if dir := filepath.Dir(s.path); dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func (s *JSONStore) Close() error { return nil }

// ---- personas ----

func (s *JSONStore) ListPeople(_ context.Context) ([]model.Person, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]model.Person{}, s.data.People...), nil
}

func (s *JSONStore) GetPerson(_ context.Context, id string) (model.Person, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, p := range s.data.People {
		if p.ID == id {
			return p, nil
		}
	}
	return model.Person{}, ErrNotFound
}

func (s *JSONStore) CreatePerson(_ context.Context, p model.Person) (model.Person, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p.ID = newID()
	s.data.People = append(s.data.People, p)
	return p, s.save()
}

func (s *JSONStore) UpdatePerson(_ context.Context, p model.Person) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.data.People {
		if s.data.People[i].ID == p.ID {
			s.data.People[i] = p
			return s.save()
		}
	}
	return ErrNotFound
}

func (s *JSONStore) DeletePerson(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := len(s.data.People)
	s.data.People = slices.DeleteFunc(s.data.People, func(p model.Person) bool { return p.ID == id })
	if len(s.data.People) == n {
		return ErrNotFound
	}
	s.data.Leaves = slices.DeleteFunc(s.data.Leaves, func(l model.Leave) bool { return l.PersonID == id })
	s.data.HOExceptions = slices.DeleteFunc(s.data.HOExceptions, func(e model.HOException) bool { return e.PersonID == id })
	return s.save()
}

// ---- licencias ----

func (s *JSONStore) ListLeaves(_ context.Context) ([]model.Leave, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]model.Leave{}, s.data.Leaves...), nil
}

func (s *JSONStore) CreateLeave(_ context.Context, l model.Leave) (model.Leave, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	l.ID = newID()
	s.data.Leaves = append(s.data.Leaves, l)
	return l, s.save()
}

func (s *JSONStore) UpdateLeave(_ context.Context, l model.Leave) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.data.Leaves {
		if s.data.Leaves[i].ID == l.ID {
			l.CreatedAt = s.data.Leaves[i].CreatedAt
			s.data.Leaves[i] = l
			return s.save()
		}
	}
	return ErrNotFound
}

func (s *JSONStore) DeleteLeave(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := len(s.data.Leaves)
	s.data.Leaves = slices.DeleteFunc(s.data.Leaves, func(l model.Leave) bool { return l.ID == id })
	if len(s.data.Leaves) == n {
		return ErrNotFound
	}
	return s.save()
}

// ---- feriados extra ----

func (s *JSONStore) ListExtraHolidays(_ context.Context) ([]model.ExtraHoliday, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]model.ExtraHoliday{}, s.data.ExtraHolidays...), nil
}

func (s *JSONStore) CreateExtraHoliday(_ context.Context, h model.ExtraHoliday) (model.ExtraHoliday, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	h.ID = newID()
	s.data.ExtraHolidays = append(s.data.ExtraHolidays, h)
	return h, s.save()
}

func (s *JSONStore) DeleteExtraHoliday(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := len(s.data.ExtraHolidays)
	s.data.ExtraHolidays = slices.DeleteFunc(s.data.ExtraHolidays, func(h model.ExtraHoliday) bool { return h.ID == id })
	if len(s.data.ExtraHolidays) == n {
		return ErrNotFound
	}
	return s.save()
}

// ---- cambios puntuales de home office ----

func (s *JSONStore) ListHOExceptions(_ context.Context) ([]model.HOException, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]model.HOException{}, s.data.HOExceptions...), nil
}

func (s *JSONStore) SaveHOException(_ context.Context, e model.HOException) (model.HOException, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e.ID = model.HOExceptionID(e.PersonID, e.Date)
	for i := range s.data.HOExceptions {
		if s.data.HOExceptions[i].ID == e.ID {
			s.data.HOExceptions[i] = e
			return e, s.save()
		}
	}
	s.data.HOExceptions = append(s.data.HOExceptions, e)
	return e, s.save()
}

func (s *JSONStore) DeleteHOException(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := len(s.data.HOExceptions)
	s.data.HOExceptions = slices.DeleteFunc(s.data.HOExceptions, func(e model.HOException) bool { return e.ID == id })
	if len(s.data.HOExceptions) == n {
		return ErrNotFound
	}
	return s.save()
}

// ---- ajustes ----

func (s *JSONStore) GetSettings(_ context.Context) (model.Settings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := s.data.Settings
	out.Normalize()
	return out, nil
}

func (s *JSONStore) SaveSettings(_ context.Context, st model.Settings) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings = st
	return s.save()
}

// ---- alertas aceptadas ----

func (s *JSONStore) ListAlertAcks(_ context.Context) ([]model.AlertAck, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]model.AlertAck{}, s.data.AlertAcks...), nil
}

func (s *JSONStore) SaveAlertAck(_ context.Context, a model.AlertAck) (model.AlertAck, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	a.ID = model.AlertAckID(a.Kind, a.PersonID, a.Date)
	for i := range s.data.AlertAcks {
		if s.data.AlertAcks[i].ID == a.ID {
			s.data.AlertAcks[i] = a
			return a, s.save()
		}
	}
	s.data.AlertAcks = append(s.data.AlertAcks, a)
	return a, s.save()
}

func (s *JSONStore) DeleteAlertAck(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := len(s.data.AlertAcks)
	s.data.AlertAcks = slices.DeleteFunc(s.data.AlertAcks, func(a model.AlertAck) bool { return a.ID == id })
	if len(s.data.AlertAcks) == n {
		return ErrNotFound
	}
	return s.save()
}
