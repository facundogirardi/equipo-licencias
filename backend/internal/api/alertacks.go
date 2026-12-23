package api

import (
	"errors"
	"net/http"
	"slices"
	"sort"
	"strings"
	"time"

	"equipo-licencias/internal/model"
	"equipo-licencias/internal/store"
)

// Alertas aceptadas: el administrador decide "permitir" una alerta (por ejemplo, que alguien
// vaya un solo día esa semana) y deja de mostrarse. Se puede deshacer borrándola.

func (s *Server) listAlertAcks(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListAlertAcks(r.Context())
	if err != nil {
		internalErr(w, err)
		return
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Date < list[j].Date })
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) saveAlertAck(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Kind     string `json:"kind"`
		PersonID string `json:"personId"`
		Date     string `json:"date"`
		Note     string `json:"note"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Note = strings.TrimSpace(in.Note)
	if !slices.Contains(model.AlertKinds, in.Kind) {
		writeErr(w, http.StatusBadRequest, "tipo de alerta inválido")
		return
	}
	d, err := time.Parse(time.DateOnly, in.Date)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "la fecha debe tener formato AAAA-MM-DD")
		return
	}
	if len(in.Note) > 200 {
		writeErr(w, http.StatusBadRequest, "la nota es demasiado larga")
		return
	}
	if in.Kind == model.AlertOfficeFull {
		// es una alerta del día, no de una persona
		if in.PersonID != "" {
			writeErr(w, http.StatusBadRequest, "la alerta de oficina llena no lleva persona")
			return
		}
		if wd := d.Weekday(); wd == time.Saturday || wd == time.Sunday {
			writeErr(w, http.StatusBadRequest, "la alerta de oficina llena es de lunes a viernes")
			return
		}
	} else {
		// las alertas por persona se guardan con el lunes de la semana
		if d.Weekday() != time.Monday {
			writeErr(w, http.StatusBadRequest, "la fecha debe ser el lunes de la semana")
			return
		}
		if _, err := s.Store.GetPerson(r.Context(), in.PersonID); err != nil {
			if errors.Is(err, store.ErrNotFound) {
				writeErr(w, http.StatusBadRequest, "la persona no existe")
				return
			}
			internalErr(w, err)
			return
		}
	}
	a, err := s.Store.SaveAlertAck(r.Context(), model.AlertAck{
		Kind: in.Kind, PersonID: in.PersonID, Date: in.Date, Note: in.Note, CreatedAt: time.Now().UTC(),
	})
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) deleteAlertAck(w http.ResponseWriter, r *http.Request) {
	if err := s.Store.DeleteAlertAck(r.Context(), r.PathValue("id")); err != nil {
		storeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
