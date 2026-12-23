package model

import "time"

// Person es un integrante del equipo.
type Person struct {
	ID    string `json:"id" firestore:"-"`
	Name  string `json:"name" firestore:"name"`
	Email string `json:"email" firestore:"email"`
	// HomeOfficeDays: días de la semana fijos de home office (1=lunes ... 5=viernes).
	HomeOfficeDays []int `json:"homeOfficeDays" firestore:"homeOfficeDays"`
	// WorkMode: modalidad de trabajo (ver WorkMode*). Vacío = estándar.
	WorkMode  string    `json:"workMode" firestore:"workMode"`
	CreatedAt time.Time `json:"createdAt" firestore:"createdAt"`
}

// Modalidades de trabajo: cuántos días presenciales se le piden a la persona por semana.
const (
	WorkModeStandard = "estandar" // mínimo MinPresencial días en la oficina
	WorkModeOneDay   = "un-dia"   // viene un solo día a la semana
	WorkModeRemote   = "remoto"   // 100% home office
)

var WorkModes = []string{WorkModeStandard, WorkModeOneDay, WorkModeRemote}

// Leave es una licencia cargada para una persona. Fechas en formato YYYY-MM-DD, ambas inclusive.
type Leave struct {
	ID        string    `json:"id" firestore:"-"`
	PersonID  string    `json:"personId" firestore:"personId"`
	Type      string    `json:"type" firestore:"type"`
	From      string    `json:"from" firestore:"from"`
	To        string    `json:"to" firestore:"to"`
	Notes     string    `json:"notes" firestore:"notes"`
	CreatedAt time.Time `json:"createdAt" firestore:"createdAt"`
}

// ExtraHoliday es un día cargado a mano: un feriado / día no laborable (ej: Día del Bancario)
// o, con Kind = DayKindHomeOffice, un día hábil en que todo el equipo hace home office
// por decisión del jefe.
type ExtraHoliday struct {
	ID   string `json:"id" firestore:"-"`
	Date string `json:"date" firestore:"date"`
	Name string `json:"name" firestore:"name"`
	// Kind: DayKindHoliday (o vacío, en los cargados antes) o DayKindHomeOffice.
	Kind      string    `json:"kind" firestore:"kind"`
	CreatedAt time.Time `json:"createdAt" firestore:"createdAt"`
}

// Holiday es la vista unificada de feriados (nacionales + extra) que consume el front.
// Los días de home office general vienen con Type "homeoffice": no son feriados.
type Holiday struct {
	ID     string `json:"id,omitempty"`
	Date   string `json:"date"`
	Name   string `json:"name"`
	Type   string `json:"type"`   // inamovible | trasladable | puente | extra | homeoffice
	Source string `json:"source"` // nacional | extra
}

// LeaveTypes son los tipos de licencia válidos.
var LeaveTypes = []string{
	"Vacaciones",
	"Enfermedad",
	"Estudio / Examen",
	"Trámite personal",
	"Maternidad / Paternidad",
	"Mudanza",
	"Casamiento",
	"Fallecimiento familiar",
	"Día de cumpleaños",
	"Otra",
}

// HOException es un cambio puntual de home office para una fecha concreta
// (ej: mover el HO de un feriado a otro día de esa semana). Pisa el patrón semanal.
// El ID es determinístico: <personId>_<fecha>, así hay un solo cambio por persona y día.
type HOException struct {
	ID         string    `json:"id" firestore:"-"`
	PersonID   string    `json:"personId" firestore:"personId"`
	Date       string    `json:"date" firestore:"date"`
	HomeOffice bool      `json:"homeOffice" firestore:"homeOffice"`
	Note       string    `json:"note" firestore:"note"`
	CreatedAt  time.Time `json:"createdAt" firestore:"createdAt"`
}

func HOExceptionID(personID, date string) string { return personID + "_" + date }

// Roles de usuario.
const (
	RoleAdmin  = "admin"  // gestiona equipo, home office, feriados, licencias y usuarios
	RoleMember = "member" // ve todo y carga licencias
)

// User es una cuenta para entrar a la app. El ID del documento es el username en minúsculas.
// Las etiquetas json son para el archivo local: la API nunca devuelve este tipo (ver userView).
type User struct {
	Username     string `json:"username" firestore:"-"`
	Name         string `json:"name" firestore:"name"`
	Role         string `json:"role" firestore:"role"`
	PasswordHash string `json:"passwordHash" firestore:"passwordHash"`
	MustChange   bool   `json:"mustChange" firestore:"mustChange"`
	Disabled     bool   `json:"disabled" firestore:"disabled"`
	// SessionVersion se incrementa al cambiar la clave o deshabilitar al usuario:
	// invalida todas sus sesiones abiertas.
	SessionVersion int       `json:"sessionVersion" firestore:"sessionVersion"`
	CreatedAt      time.Time `json:"createdAt" firestore:"createdAt"`
	LastLogin      time.Time `json:"lastLogin" firestore:"lastLogin"`
}

// Tipos de día cargado a mano (ExtraHoliday.Kind).
const (
	DayKindHoliday    = "feriado"
	DayKindHomeOffice = "homeoffice"
)

// Settings son los ajustes generales de la app (un solo documento).
type Settings struct {
	// AlertWeeks: cuántas semanas hacia adelante se revisan las alertas de home office.
	AlertWeeks int `json:"alertWeeks" firestore:"alertWeeks"`
}

const (
	DefaultAlertWeeks = 8
	MaxAlertWeeks     = 52
)

// Normalize completa los valores por defecto de los ajustes que no se guardaron nunca.
func (s *Settings) Normalize() {
	if s.AlertWeeks <= 0 {
		s.AlertWeeks = DefaultAlertWeeks
	}
	if s.AlertWeeks > MaxAlertWeeks {
		s.AlertWeeks = MaxAlertWeeks
	}
}
