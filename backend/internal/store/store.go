package store

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"

	"equipo-licencias/internal/model"
)

var ErrNotFound = errors.New("no encontrado")

// Store abstrae la persistencia: archivo JSON en local, Firestore en GCP.
type Store interface {
	ListPeople(ctx context.Context) ([]model.Person, error)
	GetPerson(ctx context.Context, id string) (model.Person, error)
	CreatePerson(ctx context.Context, p model.Person) (model.Person, error)
	UpdatePerson(ctx context.Context, p model.Person) error
	// DeletePerson borra a la persona y todas sus licencias.
	DeletePerson(ctx context.Context, id string) error

	ListLeaves(ctx context.Context) ([]model.Leave, error)
	CreateLeave(ctx context.Context, l model.Leave) (model.Leave, error)
	UpdateLeave(ctx context.Context, l model.Leave) error
	DeleteLeave(ctx context.Context, id string) error

	ListExtraHolidays(ctx context.Context) ([]model.ExtraHoliday, error)
	CreateExtraHoliday(ctx context.Context, h model.ExtraHoliday) (model.ExtraHoliday, error)
	DeleteExtraHoliday(ctx context.Context, id string) error

	ListHOExceptions(ctx context.Context) ([]model.HOException, error)
	// SaveHOException crea o reemplaza el cambio puntual de esa persona en esa fecha.
	SaveHOException(ctx context.Context, e model.HOException) (model.HOException, error)
	DeleteHOException(ctx context.Context, id string) error

	Close() error
}

func newID() string {
	b := make([]byte, 10)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
