package store

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"

	"equipo-licencias/internal/model"
)

var ErrNotFound = errors.New("no encontrado")
var ErrExists = errors.New("ya existe")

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

	ListAlertAcks(ctx context.Context) ([]model.AlertAck, error)
	// SaveAlertAck crea o reemplaza la aceptación de esa alerta.
	SaveAlertAck(ctx context.Context, a model.AlertAck) (model.AlertAck, error)
	DeleteAlertAck(ctx context.Context, id string) error

	// GetSettings devuelve los ajustes generales, con los valores por defecto si nunca se guardaron.
	GetSettings(ctx context.Context) (model.Settings, error)
	SaveSettings(ctx context.Context, s model.Settings) error

	ListUsers(ctx context.Context) ([]model.User, error)
	// GetUser busca por username (sin distinguir mayúsculas). ErrNotFound si no existe.
	GetUser(ctx context.Context, username string) (model.User, error)
	// CreateUser falla con ErrExists si el username ya está tomado.
	CreateUser(ctx context.Context, u model.User) error
	UpdateUser(ctx context.Context, u model.User) error
	DeleteUser(ctx context.Context, username string) error

	Close() error
}

func newID() string {
	b := make([]byte, 10)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
