package api

import (
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"

	"equipo-licencias/internal/model"
	"equipo-licencias/internal/store"
)

func (s *Server) listHOExceptions(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListHOExceptions(r.Context())
	if err != nil {
		internalErr(w, err)
		return
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Date < list[j].Date })
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) saveHOException(w http.ResponseWriter, r *http.Request) {
	var in struct {
		PersonID   string `json:"personId"`
		Date       string `json:"date"`
		HomeOffice bool   `json:"homeOffice"`
		Note       string `json:"note"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Note = strings.TrimSpace(in.Note)
	d, err := time.Parse(time.DateOnly, in.Date)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "la fecha debe tener formato AAAA-MM-DD")
		return
	}
	if wd := d.Weekday(); wd == time.Saturday || wd == time.Sunday {
		writeErr(w, http.StatusBadRequest, "los cambios de home office solo se cargan de lunes a viernes")
		return
	}
	if len(in.Note) > 200 {
		writeErr(w, http.StatusBadRequest, "la nota es demasiado larga")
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
	e, err := s.Store.SaveHOException(r.Context(), model.HOException{
		PersonID: in.PersonID, Date: in.Date, HomeOffice: in.HomeOffice, Note: in.Note, CreatedAt: time.Now().UTC(),
	})
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, e)
}

func (s *Server) deleteHOException(w http.ResponseWriter, r *http.Request) {
	if err := s.Store.DeleteHOException(r.Context(), r.PathValue("id")); err != nil {
		storeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
