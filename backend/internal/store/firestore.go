package store

import (
	"context"

	"cloud.google.com/go/firestore"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"equipo-licencias/internal/model"
)

const (
	colPeople   = "people"
	colLeaves   = "leaves"
	colHolidays = "extra_holidays"

	colHOExceptions = "ho_exceptions"
)

// FirestoreStore persiste en Firestore (modo nativo). Pensado para Cloud Run.
type FirestoreStore struct {
	c *firestore.Client
}

func NewFirestoreStore(ctx context.Context, projectID, databaseID string) (*FirestoreStore, error) {
	if databaseID == "" {
		databaseID = firestore.DefaultDatabaseID
	}
	c, err := firestore.NewClientWithDatabase(ctx, projectID, databaseID)
	if err != nil {
		return nil, err
	}
	return &FirestoreStore{c: c}, nil
}

func (s *FirestoreStore) Close() error { return s.c.Close() }

func isNotFound(err error) bool { return status.Code(err) == codes.NotFound }

// listAll lee toda una colección y le asigna el ID de documento a cada elemento.
func listAll[T any](ctx context.Context, c *firestore.Client, col string, setID func(*T, string)) ([]T, error) {
	docs, err := c.Collection(col).Documents(ctx).GetAll()
	if err != nil {
		return nil, err
	}
	out := make([]T, 0, len(docs))
	for _, d := range docs {
		var v T
		if err := d.DataTo(&v); err != nil {
			return nil, err
		}
		setID(&v, d.Ref.ID)
		out = append(out, v)
	}
	return out, nil
}

// ---- personas ----

func (s *FirestoreStore) ListPeople(ctx context.Context) ([]model.Person, error) {
	return listAll(ctx, s.c, colPeople, func(p *model.Person, id string) { p.ID = id })
}

func (s *FirestoreStore) GetPerson(ctx context.Context, id string) (model.Person, error) {
	d, err := s.c.Collection(colPeople).Doc(id).Get(ctx)
	if isNotFound(err) {
		return model.Person{}, ErrNotFound
	}
	if err != nil {
		return model.Person{}, err
	}
	var p model.Person
	if err := d.DataTo(&p); err != nil {
		return model.Person{}, err
	}
	p.ID = id
	return p, nil
}

func (s *FirestoreStore) CreatePerson(ctx context.Context, p model.Person) (model.Person, error) {
	ref := s.c.Collection(colPeople).NewDoc()
	p.ID = ref.ID
	_, err := ref.Create(ctx, p)
	return p, err
}

func (s *FirestoreStore) UpdatePerson(ctx context.Context, p model.Person) error {
	ref := s.c.Collection(colPeople).Doc(p.ID)
	return s.c.RunTransaction(ctx, func(ctx context.Context, tx *firestore.Transaction) error {
		if _, err := tx.Get(ref); err != nil {
			if isNotFound(err) {
				return ErrNotFound
			}
			return err
		}
		return tx.Set(ref, p)
	})
}

func (s *FirestoreStore) DeletePerson(ctx context.Context, id string) error {
	ref := s.c.Collection(colPeople).Doc(id)
	return s.c.RunTransaction(ctx, func(ctx context.Context, tx *firestore.Transaction) error {
		if _, err := tx.Get(ref); err != nil {
			if isNotFound(err) {
				return ErrNotFound
			}
			return err
		}
		// en una transacción de Firestore todas las lecturas van antes que las escrituras
		leaves, err := tx.Documents(s.c.Collection(colLeaves).Where("personId", "==", id)).GetAll()
		if err != nil {
			return err
		}
		exceptions, err := tx.Documents(s.c.Collection(colHOExceptions).Where("personId", "==", id)).GetAll()
		if err != nil {
			return err
		}
		for _, l := range append(leaves, exceptions...) {
			if err := tx.Delete(l.Ref); err != nil {
				return err
			}
		}
		return tx.Delete(ref)
	})
}

// ---- licencias ----

func (s *FirestoreStore) ListLeaves(ctx context.Context) ([]model.Leave, error) {
	return listAll(ctx, s.c, colLeaves, func(l *model.Leave, id string) { l.ID = id })
}

func (s *FirestoreStore) CreateLeave(ctx context.Context, l model.Leave) (model.Leave, error) {
	ref := s.c.Collection(colLeaves).NewDoc()
	l.ID = ref.ID
	_, err := ref.Create(ctx, l)
	return l, err
}

func (s *FirestoreStore) UpdateLeave(ctx context.Context, l model.Leave) error {
	ref := s.c.Collection(colLeaves).Doc(l.ID)
	return s.c.RunTransaction(ctx, func(ctx context.Context, tx *firestore.Transaction) error {
		d, err := tx.Get(ref)
		if err != nil {
			if isNotFound(err) {
				return ErrNotFound
			}
			return err
		}
		var prev model.Leave
		if err := d.DataTo(&prev); err != nil {
			return err
		}
		l.CreatedAt = prev.CreatedAt
		return tx.Set(ref, l)
	})
}

func (s *FirestoreStore) DeleteLeave(ctx context.Context, id string) error {
	return s.deleteExisting(ctx, colLeaves, id)
}

// ---- feriados extra ----

func (s *FirestoreStore) ListExtraHolidays(ctx context.Context) ([]model.ExtraHoliday, error) {
	return listAll(ctx, s.c, colHolidays, func(h *model.ExtraHoliday, id string) { h.ID = id })
}

func (s *FirestoreStore) CreateExtraHoliday(ctx context.Context, h model.ExtraHoliday) (model.ExtraHoliday, error) {
	ref := s.c.Collection(colHolidays).NewDoc()
	h.ID = ref.ID
	_, err := ref.Create(ctx, h)
	return h, err
}

func (s *FirestoreStore) DeleteExtraHoliday(ctx context.Context, id string) error {
	return s.deleteExisting(ctx, colHolidays, id)
}

func (s *FirestoreStore) deleteExisting(ctx context.Context, col, id string) error {
	ref := s.c.Collection(col).Doc(id)
	_, err := ref.Delete(ctx, firestore.Exists)
	if isNotFound(err) {
		return ErrNotFound
	}
	return err
}

// ---- cambios puntuales de home office ----

func (s *FirestoreStore) ListHOExceptions(ctx context.Context) ([]model.HOException, error) {
	return listAll(ctx, s.c, colHOExceptions, func(e *model.HOException, id string) { e.ID = id })
}

func (s *FirestoreStore) SaveHOException(ctx context.Context, e model.HOException) (model.HOException, error) {
	e.ID = model.HOExceptionID(e.PersonID, e.Date)
	_, err := s.c.Collection(colHOExceptions).Doc(e.ID).Set(ctx, e)
	return e, err
}

func (s *FirestoreStore) DeleteHOException(ctx context.Context, id string) error {
	return s.deleteExisting(ctx, colHOExceptions, id)
}

// ---- ajustes ----

const colSettings, settingsDoc = "settings", "app"

func (s *FirestoreStore) GetSettings(ctx context.Context) (model.Settings, error) {
	var out model.Settings
	d, err := s.c.Collection(colSettings).Doc(settingsDoc).Get(ctx)
	switch {
	case isNotFound(err):
	case err != nil:
		return out, err
	default:
		if err := d.DataTo(&out); err != nil {
			return out, err
		}
	}
	out.Normalize()
	return out, nil
}

func (s *FirestoreStore) SaveSettings(ctx context.Context, st model.Settings) error {
	_, err := s.c.Collection(colSettings).Doc(settingsDoc).Set(ctx, st)
	return err
}

// ---- alertas aceptadas ----

const colAlertAcks = "alert_acks"

func (s *FirestoreStore) ListAlertAcks(ctx context.Context) ([]model.AlertAck, error) {
	return listAll(ctx, s.c, colAlertAcks, func(a *model.AlertAck, id string) { a.ID = id })
}

func (s *FirestoreStore) SaveAlertAck(ctx context.Context, a model.AlertAck) (model.AlertAck, error) {
	a.ID = model.AlertAckID(a.Kind, a.PersonID, a.Date)
	_, err := s.c.Collection(colAlertAcks).Doc(a.ID).Set(ctx, a)
	return a, err
}

func (s *FirestoreStore) DeleteAlertAck(ctx context.Context, id string) error {
	return s.deleteExisting(ctx, colAlertAcks, id)
}
