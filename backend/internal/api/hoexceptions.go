package api

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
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

func isoWeekdayOf(t time.Time) int {
	if wd := int(t.Weekday()); wd == 0 {
		return 7
	} else {
		return wd
	}
}

func effectiveHODaysOf(p model.Person) []int {
	if p.WorkMode == model.WorkModeRemote {
		return []int{1, 2, 3, 4, 5}
	}
	return p.HomeOfficeDays
}

func minPresencialOf(p model.Person) int {
	switch p.WorkMode {
	case model.WorkModeOneDay:
		return 1
	case model.WorkModeRemote:
		return 0
	default:
		return 2
	}
}

// validateMemberException verifica cupo máximo y mínimo presencial para cambios de un miembro.
func (s *Server) validateMemberException(ctx context.Context, personID, date string, newHO bool) (int, error) {
	d, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return http.StatusBadRequest, errors.New("fecha inválida")
	}
	people, err := s.Store.ListPeople(ctx)
	if err != nil {
		return http.StatusInternalServerError, err
	}
	leaves, err := s.Store.ListLeaves(ctx)
	if err != nil {
		return http.StatusInternalServerError, err
	}
	extras, err := s.Store.ListExtraHolidays(ctx)
	if err != nil {
		return http.StatusInternalServerError, err
	}
	exceptions, err := s.Store.ListHOExceptions(ctx)
	if err != nil {
		return http.StatusInternalServerError, err
	}
	settings, err := s.Store.GetSettings(ctx)
	if err != nil {
		return http.StatusInternalServerError, err
	}
	maxOffice := 0
	if settings.MaxOffice != nil {
		maxOffice = *settings.MaxOffice
	}

	holidays := map[string]bool{}
	teamHO := map[string]bool{}
	for _, h := range s.Holidays.National(ctx, d.Year()) {
		holidays[h.Date] = true
	}
	for _, e := range extras {
		if e.Kind == model.DayKindHomeOffice {
			teamHO[e.Date] = true
		} else {
			holidays[e.Date] = true
		}
	}
	if holidays[date] {
		return http.StatusBadRequest, errors.New("no se puede modificar un día feriado")
	}
	if teamHO[date] {
		return http.StatusBadRequest, errors.New("no se puede modificar un día de home office general; solo un administrador puede cambiarlo por excepción")
	}

	excMap := map[string]bool{}
	for _, e := range exceptions {
		excMap[model.HOExceptionID(e.PersonID, e.Date)] = e.HomeOffice
	}
	// aplicamos el cambio propuesto en memoria
	excMap[model.HOExceptionID(personID, date)] = newHO

	hasLeave := func(pid, dt string) bool {
		for _, l := range leaves {
			if l.PersonID == pid && l.From <= dt && dt <= l.To {
				return true
			}
		}
		return false
	}
	isHO := func(p model.Person, dt string) (string, bool) {
		if holidays[dt] {
			return "holiday", false
		}
		if hasLeave(p.ID, dt) {
			return "leave", false
		}
		dtTime, _ := time.Parse(time.DateOnly, dt)
		patternHO := slices.Contains(effectiveHODaysOf(p), isoWeekdayOf(dtTime))
		if ho, ok := excMap[model.HOExceptionID(p.ID, dt)]; ok {
			if ho {
				return "homeoffice", patternHO
			}
			return "office", patternHO
		}
		if teamHO[dt] {
			return "homeoffice", patternHO
		}
		if patternHO {
			return "homeoffice", patternHO
		}
		return "office", patternHO
	}

	var me model.Person
	found := false
	for _, p := range people {
		if p.ID == personID {
			me = p
			found = true
			break
		}
	}
	if !found {
		return http.StatusBadRequest, errors.New("la persona no existe")
	}
	if hasLeave(personID, date) {
		return http.StatusBadRequest, errors.New("no se puede cambiar un día en que estás de licencia")
	}

	// 1) Validar cupo máximo de la oficina al pasar a presencial
	if !newHO && maxOffice > 0 {
		officeCount := 0
		for _, p := range people {
			if p.Inactive {
				continue
			}
			if st, _ := isHO(p, date); st == "office" {
				officeCount++
			}
		}
		if officeCount > maxOffice {
			return http.StatusBadRequest, fmt.Errorf("no hay lugar disponible en la oficina ese día (máximo %d)", maxOffice)
		}
	}

	// 2) Validar mínimo presencial semanal al pasar a home office
	if newHO {
		monday := d.AddDate(0, 0, 1-isoWeekdayOf(d))
		presencial := 0
		possibleOffice := 0
		lostOfficeDay := false
		for i := 0; i < 5; i++ {
			dt := monday.AddDate(0, 0, i).Format(time.DateOnly)
			st, patternHO := isHO(me, dt)
			if st == "office" || st == "homeoffice" {
				if st == "office" {
					presencial++
				}
				if !teamHO[dt] {
					possibleOffice++
				}
				if teamHO[dt] && !patternHO {
					lostOfficeDay = true
				}
			}
		}
		minReq := minPresencialOf(me)
		if lostOfficeDay && minReq > 1 {
			minReq = 1
		}
		if minReq > possibleOffice {
			minReq = possibleOffice
		}
		if presencial < minReq {
			return http.StatusBadRequest, fmt.Errorf("para dejar %d día(s) presencial(es) esa semana (mínimo %d) debe autorizarlo un administrador", presencial, minReq)
		}
	}

	return 0, nil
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
	u, _ := userFrom(r.Context())
	if u.Role != model.RoleAdmin {
		if code, err := s.validateMemberException(r.Context(), in.PersonID, in.Date, in.HomeOffice); err != nil {
			writeErr(w, code, err.Error())
			return
		}
	}
	e, err := s.Store.SaveHOException(r.Context(), model.HOException{
		PersonID: in.PersonID, Date: in.Date, HomeOffice: in.HomeOffice, Note: in.Note, UpdatedBy: u.Username, CreatedAt: time.Now().UTC(),
	})
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, e)
}

func (s *Server) saveHOExceptionRange(w http.ResponseWriter, r *http.Request) {
	var in struct {
		PersonID   string `json:"personId"`
		From       string `json:"from"`
		To         string `json:"to"`
		HomeOffice bool   `json:"homeOffice"`
		Note       string `json:"note"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Note = strings.TrimSpace(in.Note)
	from, err1 := time.Parse(time.DateOnly, in.From)
	to, err2 := time.Parse(time.DateOnly, in.To)
	if err1 != nil || err2 != nil {
		writeErr(w, http.StatusBadRequest, "las fechas deben tener formato AAAA-MM-DD")
		return
	}
	if to.Before(from) {
		writeErr(w, http.StatusBadRequest, "la fecha 'hasta' no puede ser anterior a 'desde'")
		return
	}
	if to.Sub(from) > 366*24*time.Hour {
		slog.Warn("ho-exceptions/range rechazado: supera 366 días", "from", in.From, "to", in.To)
		writeErr(w, http.StatusBadRequest, "el rango no puede superar un año (366 días)")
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
	holidays := map[string]bool{}
	for y := from.Year(); y <= to.Year(); y++ {
		for _, h := range s.Holidays.National(r.Context(), y) {
			holidays[h.Date] = true
		}
	}
	extras, err := s.Store.ListExtraHolidays(r.Context())
	if err != nil {
		internalErr(w, err)
		return
	}
	for _, ex := range extras {
		if ex.Kind != model.DayKindHomeOffice {
			holidays[ex.Date] = true
		}
	}
	u, _ := userFrom(r.Context())
	saved := make([]model.HOException, 0)
	for d := from; !d.After(to); d = d.AddDate(0, 0, 1) {
		if wd := d.Weekday(); wd == time.Saturday || wd == time.Sunday {
			continue
		}
		dt := d.Format(time.DateOnly)
		if holidays[dt] {
			continue
		}
		e, err := s.Store.SaveHOException(r.Context(), model.HOException{
			PersonID: in.PersonID, Date: dt, HomeOffice: in.HomeOffice, Note: in.Note, UpdatedBy: u.Username, CreatedAt: time.Now().UTC(),
		})
		if err != nil {
			internalErr(w, err)
			return
		}
		saved = append(saved, e)
	}
	writeJSON(w, http.StatusOK, saved)
}

func (s *Server) deleteHOException(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	u, _ := userFrom(r.Context())
	if u.Role != model.RoleAdmin {
		list, err := s.Store.ListHOExceptions(r.Context())
		if err != nil {
			internalErr(w, err)
			return
		}
		var target *model.HOException
		for i := range list {
			if list[i].ID == id {
				target = &list[i]
				break
			}
		}
		if target == nil {
			writeErr(w, http.StatusNotFound, "no encontrado")
			return
		}
		// al borrar la excepción vuelve a su patrón o HO general: validamos ese estado
		if code, err := s.validateMemberException(r.Context(), target.PersonID, target.Date, !target.HomeOffice); err != nil {
			writeErr(w, code, err.Error())
			return
		}
	}
	if err := s.Store.DeleteHOException(r.Context(), id); err != nil {
		storeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
