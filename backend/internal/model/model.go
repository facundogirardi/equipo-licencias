package model

import "time"

// Person es un integrante del equipo.
type Person struct {
	ID    string `json:"id" firestore:"-"`
	Name  string `json:"name" firestore:"name"`
	Email string `json:"email" firestore:"email"`
	// HomeOfficeDays: días de la semana fijos de home office (1=lunes ... 5=viernes).
	HomeOfficeDays []int     `json:"homeOfficeDays" firestore:"homeOfficeDays"`
	CreatedAt      time.Time `json:"createdAt" firestore:"createdAt"`
}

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

// ExtraHoliday es un feriado / día no laborable cargado a mano (ej: Día del Bancario).
type ExtraHoliday struct {
	ID        string    `json:"id" firestore:"-"`
	Date      string    `json:"date" firestore:"date"`
	Name      string    `json:"name" firestore:"name"`
	CreatedAt time.Time `json:"createdAt" firestore:"createdAt"`
}

// Holiday es la vista unificada de feriados (nacionales + extra) que consume el front.
type Holiday struct {
	ID     string `json:"id,omitempty"`
	Date   string `json:"date"`
	Name   string `json:"name"`
	Type   string `json:"type"`   // inamovible | trasladable | puente | extra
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
