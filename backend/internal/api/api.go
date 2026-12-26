package api

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/mail"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"equipo-licencias/internal/holidays"
	"equipo-licencias/internal/model"
	"equipo-licencias/internal/store"
)

type Server struct {
	Store    store.Store
	Holidays *holidays.Service
	Auth     *Auth
}

// Handler arma el router: /api/* para la API y el resto sirve el front (SPA).
// Toda la API exige sesión (ver protect). Equipo, home office, feriados extra y
// usuarios solo los modifica un administrador; las licencias las carga cualquier usuario.
func (s *Server) Handler(staticDir string) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok")) })

	mux.HandleFunc("GET /api/me", s.me)
	mux.HandleFunc("POST /api/auth/login", s.login)
	mux.HandleFunc("POST /api/auth/logout", s.logout)
	mux.HandleFunc("POST /api/auth/password", s.changePassword)

	mux.HandleFunc("GET /api/users", s.adminOnly(s.listUsers))
	mux.HandleFunc("POST /api/users", s.adminOnly(s.createUser))
	mux.HandleFunc("PUT /api/users/{username}", s.adminOnly(s.updateUser))
	mux.HandleFunc("POST /api/users/{username}/password", s.adminOnly(s.resetPassword))
	mux.HandleFunc("DELETE /api/users/{username}", s.adminOnly(s.deleteUser))

	mux.HandleFunc("GET /api/people", s.listPeople)
	mux.HandleFunc("POST /api/people", s.adminOnly(s.createPerson))
	mux.HandleFunc("PUT /api/people/{id}", s.adminOnly(s.updatePerson))
	mux.HandleFunc("DELETE /api/people/{id}", s.adminOnly(s.deletePerson))

	mux.HandleFunc("GET /api/leave-types", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, http.StatusOK, model.LeaveTypes) })
	mux.HandleFunc("GET /api/leaves", s.listLeaves)
	mux.HandleFunc("POST /api/leaves", s.createLeave)
	mux.HandleFunc("PUT /api/leaves/{id}", s.updateLeave)
	mux.HandleFunc("DELETE /api/leaves/{id}", s.deleteLeave)
	mux.HandleFunc("POST /api/leaves/{id}/status", s.adminOnly(s.setLeaveStatus))

	mux.HandleFunc("GET /api/holidays", s.listHolidays)
	mux.HandleFunc("POST /api/holidays/extra", s.adminOnly(s.createExtraHoliday))
	mux.HandleFunc("DELETE /api/holidays/extra/{id}", s.adminOnly(s.deleteExtraHoliday))

	mux.HandleFunc("GET /api/settings", s.getSettings)
	mux.HandleFunc("PUT /api/settings", s.adminOnly(s.saveSettings))

	mux.HandleFunc("GET /api/alert-acks", s.listAlertAcks)
	mux.HandleFunc("PUT /api/alert-acks", s.adminOnly(s.saveAlertAck))
	mux.HandleFunc("DELETE /api/alert-acks/{id}", s.adminOnly(s.deleteAlertAck))

	mux.HandleFunc("GET /api/ho-exceptions", s.listHOExceptions)
	mux.HandleFunc("PUT /api/ho-exceptions", s.adminOnly(s.saveHOException))
	mux.HandleFunc("DELETE /api/ho-exceptions/{id}", s.adminOnly(s.deleteHOException))

	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) { writeErr(w, http.StatusNotFound, "ruta inexistente") })

	if staticDir != "" {
		mux.Handle("/", spaHandler(staticDir))
	}
	return logRequests(securityHeaders(s.protect(mux)))
}

// ---------- personas ----------

type personInput struct {
	Name           string `json:"name"`
	Email          string `json:"email"`
	HomeOfficeDays []int  `json:"homeOfficeDays"`
	WorkMode       string `json:"workMode"`
	// Inactive es opcional: si no viene, se mantiene el estado actual de la persona.
	Inactive *bool `json:"inactive"`
}

func (in *personInput) validate() error {
	in.Name = strings.TrimSpace(in.Name)
	in.Email = strings.TrimSpace(in.Email)
	if in.Name == "" {
		return errors.New("el nombre es obligatorio")
	}
	if len(in.Name) > 100 {
		return errors.New("el nombre es demasiado largo")
	}
	if in.Email != "" {
		if _, err := mail.ParseAddress(in.Email); err != nil {
			return errors.New("el email no es válido")
		}
	}
	days := []int{}
	for _, d := range in.HomeOfficeDays {
		if d < 1 || d > 5 {
			return errors.New("los días de home office deben ser de lunes (1) a viernes (5)")
		}
		if !slices.Contains(days, d) {
			days = append(days, d)
		}
	}
	slices.Sort(days)
	in.HomeOfficeDays = days
	if in.WorkMode == "" {
		in.WorkMode = model.WorkModeStandard
	}
	if !slices.Contains(model.WorkModes, in.WorkMode) {
		return errors.New("modalidad de trabajo inválida")
	}
	return nil
}

func (s *Server) listPeople(w http.ResponseWriter, r *http.Request) {
	people, err := s.Store.ListPeople(r.Context())
	if err != nil {
		internalErr(w, err)
		return
	}
	// Firestore devuelve las listas vacías como nil: siempre mandar [] al front
	for i := range people {
		if people[i].HomeOfficeDays == nil {
			people[i].HomeOfficeDays = []int{}
		}
		if people[i].WorkMode == "" {
			people[i].WorkMode = model.WorkModeStandard
		}
	}
	sort.Slice(people, func(i, j int) bool { return strings.ToLower(people[i].Name) < strings.ToLower(people[j].Name) })
	writeJSON(w, http.StatusOK, people)
}

func (s *Server) createPerson(w http.ResponseWriter, r *http.Request) {
	var in personInput
	if !decode(w, r, &in) {
		return
	}
	if err := in.validate(); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	p, err := s.Store.CreatePerson(r.Context(), model.Person{
		Name: in.Name, Email: in.Email, HomeOfficeDays: in.HomeOfficeDays, WorkMode: in.WorkMode, CreatedAt: time.Now().UTC(),
	})
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

func (s *Server) updatePerson(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var in personInput
	if !decode(w, r, &in) {
		return
	}
	if err := in.validate(); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	p, err := s.Store.GetPerson(r.Context(), id)
	if err != nil {
		storeErr(w, err)
		return
	}
	p.Name, p.Email, p.HomeOfficeDays, p.WorkMode = in.Name, in.Email, in.HomeOfficeDays, in.WorkMode
	if in.Inactive != nil {
		p.Inactive = *in.Inactive
	}
	if err := s.Store.UpdatePerson(r.Context(), p); err != nil {
		storeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) deletePerson(w http.ResponseWriter, r *http.Request) {
	if err := s.Store.DeletePerson(r.Context(), r.PathValue("id")); err != nil {
		storeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------- licencias ----------

type leaveInput struct {
	PersonID string `json:"personId"`
	Type     string `json:"type"`
	From     string `json:"from"`
	To       string `json:"to"`
	Notes    string `json:"notes"`
}

func (s *Server) validateLeave(ctx context.Context, in *leaveInput) (int, error) {
	in.Notes = strings.TrimSpace(in.Notes)
	if !slices.Contains(model.LeaveTypes, in.Type) {
		return http.StatusBadRequest, errors.New("tipo de licencia inválido")
	}
	from, err1 := time.Parse(time.DateOnly, in.From)
	to, err2 := time.Parse(time.DateOnly, in.To)
	if err1 != nil || err2 != nil {
		return http.StatusBadRequest, errors.New("las fechas deben tener formato AAAA-MM-DD")
	}
	if to.Before(from) {
		return http.StatusBadRequest, errors.New("la fecha 'hasta' no puede ser anterior a 'desde'")
	}
	if to.Sub(from) > 366*24*time.Hour {
		return http.StatusBadRequest, errors.New("la licencia no puede superar un año")
	}
	if len(in.Notes) > 500 {
		return http.StatusBadRequest, errors.New("las notas son demasiado largas")
	}
	if _, err := s.Store.GetPerson(ctx, in.PersonID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return http.StatusBadRequest, errors.New("la persona no existe")
		}
		return http.StatusInternalServerError, err
	}
	return 0, nil
}

func normalizeLeaveStatus(s string) string {
	if s == model.LeaveStatusPending {
		return model.LeaveStatusPending
	}
	return model.LeaveStatusApproved
}

func (s *Server) findLeave(ctx context.Context, id string) (model.Leave, error) {
	leaves, err := s.Store.ListLeaves(ctx)
	if err != nil {
		return model.Leave{}, err
	}
	for _, l := range leaves {
		if l.ID == id {
			l.Status = normalizeLeaveStatus(l.Status)
			return l, nil
		}
	}
	return model.Leave{}, store.ErrNotFound
}

func (s *Server) listLeaves(w http.ResponseWriter, r *http.Request) {
	leaves, err := s.Store.ListLeaves(r.Context())
	if err != nil {
		internalErr(w, err)
		return
	}
	for i := range leaves {
		leaves[i].Status = normalizeLeaveStatus(leaves[i].Status)
	}
	sort.Slice(leaves, func(i, j int) bool { return leaves[i].From > leaves[j].From })
	writeJSON(w, http.StatusOK, leaves)
}

func (s *Server) createLeave(w http.ResponseWriter, r *http.Request) {
	var in leaveInput
	if !decode(w, r, &in) {
		return
	}
	u, _ := userFrom(r.Context())
	isAdmin := u.Role == model.RoleAdmin
	status := model.LeaveStatusApproved
	if !isAdmin {
		if u.PersonID == "" {
			writeErr(w, http.StatusForbidden, "tu usuario no está vinculado a ninguna persona del equipo")
			return
		}
		if in.PersonID != u.PersonID {
			writeErr(w, http.StatusForbidden, "solo podés cargar licencias para vos mismo")
			return
		}
		status = model.LeaveStatusPending
	}
	if code, err := s.validateLeave(r.Context(), &in); err != nil {
		writeErr(w, code, err.Error())
		return
	}
	l, err := s.Store.CreateLeave(r.Context(), model.Leave{
		PersonID: in.PersonID, Type: in.Type, From: in.From, To: in.To, Notes: in.Notes, Status: status, CreatedAt: time.Now().UTC(),
	})
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, l)
}

func (s *Server) updateLeave(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var in leaveInput
	if !decode(w, r, &in) {
		return
	}
	prev, err := s.findLeave(r.Context(), id)
	if err != nil {
		storeErr(w, err)
		return
	}
	u, _ := userFrom(r.Context())
	if u.Role != model.RoleAdmin {
		if u.PersonID == "" || prev.PersonID != u.PersonID {
			writeErr(w, http.StatusForbidden, "solo podés editar tus propias licencias")
			return
		}
		if prev.Status != model.LeaveStatusPending {
			writeErr(w, http.StatusForbidden, "no podés editar una licencia que ya fue aprobada")
			return
		}
		in.PersonID = u.PersonID
	}
	if code, err := s.validateLeave(r.Context(), &in); err != nil {
		writeErr(w, code, err.Error())
		return
	}
	l := model.Leave{ID: id, PersonID: in.PersonID, Type: in.Type, From: in.From, To: in.To, Notes: in.Notes, Status: prev.Status}
	if err := s.Store.UpdateLeave(r.Context(), l); err != nil {
		storeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, l)
}

func (s *Server) deleteLeave(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	prev, err := s.findLeave(r.Context(), id)
	if err != nil {
		storeErr(w, err)
		return
	}
	u, _ := userFrom(r.Context())
	if u.Role != model.RoleAdmin {
		if u.PersonID == "" || prev.PersonID != u.PersonID {
			writeErr(w, http.StatusForbidden, "solo podés eliminar tus propias licencias")
			return
		}
		if prev.Status != model.LeaveStatusPending {
			writeErr(w, http.StatusForbidden, "no podés eliminar una licencia que ya fue aprobada")
			return
		}
	}
	if err := s.Store.DeleteLeave(r.Context(), id); err != nil {
		storeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) setLeaveStatus(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var in struct {
		Status string `json:"status"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Status != model.LeaveStatusApproved && in.Status != model.LeaveStatusPending {
		writeErr(w, http.StatusBadRequest, "estado inválido")
		return
	}
	l, err := s.findLeave(r.Context(), id)
	if err != nil {
		storeErr(w, err)
		return
	}
	l.Status = in.Status
	if err := s.Store.UpdateLeave(r.Context(), l); err != nil {
		storeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, l)
}

// ---------- feriados ----------

func (s *Server) listHolidays(w http.ResponseWriter, r *http.Request) {
	year := time.Now().Year()
	if y := r.URL.Query().Get("year"); y != "" {
		v, err := strconv.Atoi(y)
		if err != nil || v < 2000 || v > 2100 {
			writeErr(w, http.StatusBadRequest, "año inválido")
			return
		}
		year = v
	}
	out := slices.Clone(s.Holidays.National(r.Context(), year))

	extras, err := s.Store.ListExtraHolidays(r.Context())
	if err != nil {
		internalErr(w, err)
		return
	}
	prefix := strconv.Itoa(year) + "-"
	for _, e := range extras {
		if strings.HasPrefix(e.Date, prefix) {
			typ := "extra"
			if e.Kind == model.DayKindHomeOffice {
				typ = model.DayKindHomeOffice
			}
			out = append(out, model.Holiday{ID: e.ID, Date: e.Date, Name: e.Name, Type: typ, Source: "extra"})
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) createExtraHoliday(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Date string `json:"date"`
		Name string `json:"name"`
		Kind string `json:"kind"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	d, err := time.Parse(time.DateOnly, in.Date)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "la fecha debe tener formato AAAA-MM-DD")
		return
	}
	switch in.Kind {
	case "", model.DayKindHoliday:
		in.Kind = model.DayKindHoliday
	case model.DayKindHomeOffice:
		if wd := d.Weekday(); wd == time.Saturday || wd == time.Sunday {
			writeErr(w, http.StatusBadRequest, "los días de home office general solo se cargan de lunes a viernes")
			return
		}
	default:
		writeErr(w, http.StatusBadRequest, "tipo de día inválido")
		return
	}
	if in.Name == "" || len(in.Name) > 120 {
		writeErr(w, http.StatusBadRequest, "el nombre es obligatorio (máx. 120 caracteres)")
		return
	}
	h, err := s.Store.CreateExtraHoliday(r.Context(), model.ExtraHoliday{Date: in.Date, Name: in.Name, Kind: in.Kind, CreatedAt: time.Now().UTC()})
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, h)
}

func (s *Server) deleteExtraHoliday(w http.ResponseWriter, r *http.Request) {
	if err := s.Store.DeleteExtraHoliday(r.Context(), r.PathValue("id")); err != nil {
		storeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------- ajustes ----------

func (s *Server) getSettings(w http.ResponseWriter, r *http.Request) {
	st, err := s.Store.GetSettings(r.Context())
	if err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) saveSettings(w http.ResponseWriter, r *http.Request) {
	var in model.Settings
	if !decode(w, r, &in) {
		return
	}
	if in.AlertWeeks < 1 || in.AlertWeeks > model.MaxAlertWeeks {
		writeErr(w, http.StatusBadRequest, "las semanas de alerta deben estar entre 1 y 52")
		return
	}
	if in.MaxOffice != nil && (*in.MaxOffice < 0 || *in.MaxOffice > model.MaxMaxOffice) {
		writeErr(w, http.StatusBadRequest, "el máximo de personas en la oficina debe estar entre 0 (sin límite) y 500")
		return
	}
	in.Normalize()
	if err := s.Store.SaveSettings(r.Context(), in); err != nil {
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, in)
}

// ---------- helpers ----------

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		writeErr(w, http.StatusBadRequest, "JSON inválido: "+err.Error())
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func internalErr(w http.ResponseWriter, err error) {
	slog.Error("error interno", "err", err)
	writeErr(w, http.StatusInternalServerError, "error interno")
}

func storeErr(w http.ResponseWriter, err error) {
	if errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusNotFound, "no encontrado")
		return
	}
	internalErr(w, err)
}

// spaHandler sirve archivos estáticos y, si no existen, devuelve index.html (ruteo del lado del cliente).
func spaHandler(dir string) http.Handler {
	fs := http.FileServer(http.Dir(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := filepath.Join(dir, filepath.FromSlash(filepath.Clean("/"+r.URL.Path)))
		if st, err := os.Stat(p); err != nil || st.IsDir() {
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFile(w, r, filepath.Join(dir, "index.html"))
			return
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		fs.ServeHTTP(w, r)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	code int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.code = code
	s.ResponseWriter.WriteHeader(code)
}

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, code: http.StatusOK}
		next.ServeHTTP(rec, r)
		if strings.HasPrefix(r.URL.Path, "/api/") {
			slog.Info("request", "method", r.Method, "path", r.URL.Path, "status", rec.code, "dur", time.Since(start).String())
		}
	})
}

// securityHeaders agrega encabezados que bloquean incrustar la app en otro sitio,
// adivinar tipos de contenido y cargar scripts de terceros.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "same-origin")
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}
