package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"equipo-licencias/internal/holidays"
	"equipo-licencias/internal/model"
	"equipo-licencias/internal/store"
)

const adminPw = "Clave-inicial-1"

func newTestServer(t *testing.T) (http.Handler, store.Store) {
	t.Helper()
	st, err := store.NewJSONStore(filepath.Join(t.TempDir(), "data.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := EnsureAdmin(context.Background(), st, "admin", adminPw); err != nil {
		t.Fatal(err)
	}
	s := &Server{Store: st, Holidays: holidays.NewService(), Auth: NewAuth("secreto-de-prueba")}
	return s.Handler(""), st
}

// client simula un navegador: guarda la cookie de sesión y manda el encabezado anti-CSRF.
type client struct {
	t      *testing.T
	h      http.Handler
	cookie *http.Cookie
	ip     string
}

func (c *client) req(method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(csrfHeader, csrfValue)
	if c.ip != "" {
		req.Header.Set("X-Forwarded-For", c.ip)
	}
	if c.cookie != nil {
		req.AddCookie(c.cookie)
	}
	rec := httptest.NewRecorder()
	c.h.ServeHTTP(rec, req)
	for _, ck := range rec.Result().Cookies() {
		if ck.Name == sessionCookie {
			if ck.MaxAge < 0 {
				c.cookie = nil
			} else {
				c.cookie = ck
			}
		}
	}
	return rec
}

func (c *client) want(method, path, body string, code int) *httptest.ResponseRecorder {
	c.t.Helper()
	rec := c.req(method, path, body)
	if rec.Code != code {
		c.t.Fatalf("%s %s: status %d, want %d (%s)", method, path, rec.Code, code, rec.Body.String())
	}
	return rec
}

func (c *client) login(user, pw string) {
	c.t.Helper()
	c.want("POST", "/api/auth/login", `{"username":"`+user+`","password":"`+pw+`"}`, http.StatusOK)
}

// adminClient entra como admin y cambia la clave temporal.
func adminClient(t *testing.T, h http.Handler) *client {
	t.Helper()
	a := &client{t: t, h: h}
	a.login("admin", adminPw)
	a.want("GET", "/api/people", "", http.StatusForbidden) // clave temporal: bloqueado
	a.want("POST", "/api/auth/password", `{"current":"`+adminPw+`","new":"Admin-definitiva-9"}`, http.StatusOK)
	return a
}

func TestEverythingRequiresLogin(t *testing.T) {
	h, _ := newTestServer(t)
	anon := &client{t: t, h: h}
	for _, p := range []string{"/api/people", "/api/leaves", "/api/holidays?year=2026", "/api/ho-exceptions", "/api/leave-types", "/api/users"} {
		anon.want("GET", p, "", http.StatusUnauthorized)
	}
	anon.want("POST", "/api/leaves", `{}`, http.StatusUnauthorized)
	// variantes de URL que a veces saltean controles por prefijo
	for _, p := range []string{"/api/people/", "/api//people", "/x/../api/people", "/api/users/admin", "/api/ruta-que-no-existe"} {
		if rec := anon.req("GET", p, ""); rec.Code != http.StatusUnauthorized && rec.Code != http.StatusMovedPermanently && rec.Code != http.StatusTemporaryRedirect && rec.Code != http.StatusNotFound {
			t.Errorf("GET %s sin sesión = %d %s", p, rec.Code, rec.Body.String())
		}
	}
	if body := anon.want("GET", "/api/me", "", http.StatusOK).Body.String(); !strings.Contains(body, `"user":null`) {
		t.Fatalf("/api/me sin sesión = %s", body)
	}
	// cookie inventada
	anon.cookie = &http.Cookie{Name: sessionCookie, Value: "YWRtaW4.0.9999999999.falsa"}
	anon.want("GET", "/api/people", "", http.StatusUnauthorized)
}

func TestCSRFHeaderRequired(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)
	req := httptest.NewRequest("POST", "/api/people", strings.NewReader(`{"name":"Ana"}`))
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(a.cookie)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("POST sin %s: status %d, want 403", csrfHeader, rec.Code)
	}
}

func TestRolesAndLeaves(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	rec := a.want("POST", "/api/people", `{"name":"Ana","email":"","homeOfficeDays":[]}`, http.StatusCreated)
	var p struct{ ID string }
	_ = json.Unmarshal(rec.Body.Bytes(), &p)

	a.want("POST", "/api/users", `{"username":"ana","name":"Ana","role":"member","password":"Temporal-123"}`, http.StatusCreated)
	a.want("POST", "/api/users", `{"username":"ANA","name":"Ana","role":"member","password":"Temporal-123"}`, http.StatusConflict)
	a.want("POST", "/api/users", `{"username":"beto","name":"Beto","role":"member","password":"corta"}`, http.StatusBadRequest)

	m := &client{t: t, h: h}
	m.login("Ana", "Temporal-123") // el usuario no distingue mayúsculas
	m.want("GET", "/api/leaves", "", http.StatusForbidden)
	m.want("POST", "/api/auth/password", `{"current":"Temporal-123","new":"Ana-definitiva-1"}`, http.StatusOK)

	// el miembro ve equipo y licencias; puede cargar, editar y borrar licencias NO oficiales
	m.want("GET", "/api/people", "", http.StatusOK)
	m.want("GET", "/api/leaves", "", http.StatusOK)
	leave := `{"personId":"` + p.ID + `","type":"Vacaciones","from":"2026-01-05","to":"2026-01-09","notes":""}`

	// aunque el miembro mande unofficial:false, se guarda como no oficial
	rec = m.want("POST", "/api/leaves", leave, http.StatusCreated)
	var ul struct {
		ID         string `json:"id"`
		Unofficial bool   `json:"unofficial"`
		CreatedBy  string `json:"createdBy"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &ul)
	if !ul.Unofficial || ul.CreatedBy != "ana" {
		t.Fatalf("licencia creada por miembro = %+v, want unofficial=true createdBy=ana", ul)
	}
	// el miembro edita la no oficial y sigue siendo no oficial
	rec = m.want("PUT", "/api/leaves/"+ul.ID, `{"personId":"`+p.ID+`","type":"Vacaciones","from":"2026-01-05","to":"2026-01-08","notes":"tentativa","unofficial":false}`, http.StatusOK)
	_ = json.Unmarshal(rec.Body.Bytes(), &ul)
	if !ul.Unofficial || ul.CreatedBy != "ana" {
		t.Fatalf("licencia editada por miembro = %+v, want unofficial=true createdBy=ana", ul)
	}
	// el admin puede oficializarla
	rec = a.want("PUT", "/api/leaves/"+ul.ID, `{"personId":"`+p.ID+`","type":"Vacaciones","from":"2026-01-05","to":"2026-01-08","notes":"aprobada","unofficial":false}`, http.StatusOK)
	_ = json.Unmarshal(rec.Body.Bytes(), &ul)
	if ul.Unofficial {
		t.Fatalf("admin no pudo oficializar licencia: %+v", ul)
	}
	// una vez oficial, el miembro ya no puede editarla ni borrarla
	m.want("PUT", "/api/leaves/"+ul.ID, leave, http.StatusForbidden)
	m.want("DELETE", "/api/leaves/"+ul.ID, "", http.StatusForbidden)
	a.want("DELETE", "/api/leaves/"+ul.ID, "", http.StatusNoContent)

	// licencia no oficial creada y borrada por miembro
	rec = m.want("POST", "/api/leaves", leave, http.StatusCreated)
	_ = json.Unmarshal(rec.Body.Bytes(), &ul)
	m.want("DELETE", "/api/leaves/"+ul.ID, "", http.StatusNoContent)

	// licencia oficial creada por el admin: el miembro no la modifica
	rec = a.want("POST", "/api/leaves", leave, http.StatusCreated)
	var l struct{ ID string }
	_ = json.Unmarshal(rec.Body.Bytes(), &l)
	m.want("PUT", "/api/leaves/"+l.ID, leave, http.StatusForbidden)
	m.want("DELETE", "/api/leaves/"+l.ID, "", http.StatusForbidden)
	a.want("PUT", "/api/leaves/"+l.ID, `{"personId":"`+p.ID+`","type":"Vacaciones","from":"2026-01-05","to":"2026-01-08","notes":"cambio"}`, http.StatusOK)
	a.want("DELETE", "/api/leaves/"+l.ID, "", http.StatusNoContent)

	// el admin vincula el usuario "ana" con la persona Ana
	a.want("PUT", "/api/users/ana", `{"name":"Ana","role":"member","personId":"`+p.ID+`","disabled":false}`, http.StatusOK)
	m.want("POST", "/api/people", `{"name":"Intruso"}`, http.StatusForbidden)
	m.want("GET", "/api/users", "", http.StatusForbidden)

	if body := m.want("GET", "/api/me", "", http.StatusOK).Body.String(); !strings.Contains(body, `"role":"member"`) || strings.Contains(body, "passwordHash") {
		t.Fatalf("/api/me = %s", body)
	}
	if body := a.want("GET", "/api/users", "", http.StatusOK).Body.String(); strings.Contains(body, "argon2") || strings.Contains(body, "passwordHash") {
		t.Fatalf("la lista de usuarios expone el hash: %s", body)
	}
}

func TestDisableResetAndSelfProtection(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)
	a.want("POST", "/api/users", `{"username":"ana","name":"Ana","role":"member","password":"Temporal-123"}`, http.StatusCreated)
	m := &client{t: t, h: h}
	m.login("ana", "Temporal-123")
	m.want("POST", "/api/auth/password", `{"current":"Temporal-123","new":"Ana-definitiva-1"}`, http.StatusOK)

	// deshabilitar corta la sesión abierta y bloquea el login
	a.want("PUT", "/api/users/ana", `{"name":"Ana","role":"member","disabled":true}`, http.StatusOK)
	m.want("GET", "/api/people", "", http.StatusUnauthorized)
	m.want("POST", "/api/auth/login", `{"username":"ana","password":"Ana-definitiva-1"}`, http.StatusUnauthorized)

	// rehabilitar y resetear la clave: vuelve a ser temporal
	a.want("PUT", "/api/users/ana", `{"name":"Ana","role":"member","disabled":false}`, http.StatusOK)
	a.want("POST", "/api/users/ana/password", `{"password":"Nueva-temporal-2"}`, http.StatusOK)
	m.login("ana", "Nueva-temporal-2")
	m.want("GET", "/api/people", "", http.StatusForbidden)

	// el admin no se puede borrar, deshabilitar ni quitar el rol
	a.want("DELETE", "/api/users/admin", "", http.StatusBadRequest)
	a.want("PUT", "/api/users/admin", `{"name":"Admin","role":"member","disabled":false}`, http.StatusBadRequest)
	a.want("PUT", "/api/users/admin", `{"name":"Admin","role":"admin","disabled":true}`, http.StatusBadRequest)
	a.want("DELETE", "/api/users/ana", "", http.StatusNoContent)
	m.want("GET", "/api/me", "", http.StatusOK)
	if m.req("GET", "/api/people", "").Code != http.StatusUnauthorized {
		t.Fatal("un usuario borrado sigue con sesión")
	}
}

func TestChangePasswordClosesOtherSessions(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)
	other := &client{t: t, h: h}
	other.login("admin", "Admin-definitiva-9")
	other.want("GET", "/api/people", "", http.StatusOK)
	a.want("POST", "/api/auth/password", `{"current":"Admin-definitiva-9","new":"Otra-clave-segura-3"}`, http.StatusOK)
	other.want("GET", "/api/people", "", http.StatusUnauthorized)
	a.want("GET", "/api/people", "", http.StatusOK) // la sesión que cambió la clave sigue
	a.want("POST", "/api/auth/password", `{"current":"mal","new":"Otra-clave-segura-4"}`, http.StatusBadRequest)
}

func TestLoginRateLimitAndNoEnumeration(t *testing.T) {
	h, _ := newTestServer(t)
	c := &client{t: t, h: h, ip: "203.0.113.7"}
	wrongUser := c.want("POST", "/api/auth/login", `{"username":"nadie","password":"x"}`, http.StatusUnauthorized).Body.String()
	wrongPw := c.want("POST", "/api/auth/login", `{"username":"admin","password":"x"}`, http.StatusUnauthorized).Body.String()
	if wrongUser != wrongPw {
		t.Fatalf("los errores revelan si el usuario existe: %q vs %q", wrongUser, wrongPw)
	}
	for range maxFailsPerUser - 1 {
		c.req("POST", "/api/auth/login", `{"username":"admin","password":"x"}`)
	}
	// bloqueado aun con la clave correcta
	c.want("POST", "/api/auth/login", `{"username":"admin","password":"`+adminPw+`"}`, http.StatusTooManyRequests)
}

func TestLogout(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)
	a.want("POST", "/api/auth/logout", "", http.StatusNoContent)
	a.want("GET", "/api/people", "", http.StatusUnauthorized)
}

func TestEnsureAdminOnlyOnce(t *testing.T) {
	_, st := newTestServer(t)
	if err := EnsureAdmin(context.Background(), st, "otro", "Otra-clave-1"); err != nil {
		t.Fatal(err)
	}
	users, _ := st.ListUsers(context.Background())
	if len(users) != 1 || users[0].Username != "admin" || !users[0].MustChange {
		t.Fatalf("usuarios = %+v", users)
	}
}

// Firestore devuelve las listas vacías como nil; el front espera siempre un array.
func TestPeopleEmptyHomeOfficeDaysIsArray(t *testing.T) {
	h, st := newTestServer(t)
	if _, err := st.CreatePerson(context.Background(), model.Person{Name: "Sin HO"}); err != nil {
		t.Fatal(err)
	}
	a := adminClient(t, h)
	body := a.want("GET", "/api/people", "", http.StatusOK).Body.String()
	if !strings.Contains(body, `"homeOfficeDays":[]`) {
		t.Fatalf("homeOfficeDays debería ser [], respuesta: %s", body)
	}
	if body := a.want("GET", "/api/leaves", "", http.StatusOK).Body.String(); strings.TrimSpace(body) != "[]" {
		t.Fatalf("/api/leaves vacío = %q", body)
	}
}

func TestRememberMeExtendsSession(t *testing.T) {
	h, _ := newTestServer(t)
	short := &client{t: t, h: h}
	short.login("admin", adminPw)
	long := &client{t: t, h: h}
	long.want("POST", "/api/auth/login", `{"username":"admin","password":"`+adminPw+`","remember":true}`, http.StatusOK)
	if d := time.Until(short.cookie.Expires); d > sessionTTL+time.Minute {
		t.Fatalf("sesión normal dura %v", d)
	}
	if d := time.Until(long.cookie.Expires); d < rememberTTL-time.Minute {
		t.Fatalf("sesión con recordarme dura %v, want ~%v", d, rememberTTL)
	}
	// al cambiar la contraseña se mantiene el "recordarme"
	long.want("POST", "/api/auth/password", `{"current":"`+adminPw+`","new":"Admin-definitiva-9"}`, http.StatusOK)
	if d := time.Until(long.cookie.Expires); d < rememberTTL-time.Hour {
		t.Fatalf("después del cambio de clave la sesión dura %v", d)
	}
}
