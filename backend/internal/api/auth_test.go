package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"equipo-licencias/internal/holidays"
	"equipo-licencias/internal/model"
	"equipo-licencias/internal/store"
)

func newTestServer(t *testing.T) http.Handler {
	t.Helper()
	st, err := store.NewJSONStore(filepath.Join(t.TempDir(), "data.json"))
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{Store: st, Holidays: holidays.NewService(), Auth: NewAuth("secreto")}
	return s.Handler("")
}

func do(h http.Handler, method, path, body string, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestAdminOnly(t *testing.T) {
	h := newTestServer(t)
	person := `{"name":"Ana","email":"","homeOfficeDays":[]}`

	if rec := do(h, "POST", "/api/people", person); rec.Code != http.StatusForbidden {
		t.Fatalf("sin login: status %d, want 403", rec.Code)
	}
	if rec := do(h, "POST", "/api/people", person, &http.Cookie{Name: sessionCookie, Value: "9999999999.falsa"}); rec.Code != http.StatusForbidden {
		t.Fatalf("cookie falsa: status %d, want 403", rec.Code)
	}
	if rec := do(h, "POST", "/api/admin/login", `{"password":"mal"}`); rec.Code != http.StatusUnauthorized {
		t.Fatalf("login con contraseña mala: status %d, want 401", rec.Code)
	}

	rec := do(h, "POST", "/api/admin/login", `{"password":"secreto"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("login: status %d", rec.Code)
	}
	cookie := rec.Result().Cookies()[0]
	rec = do(h, "POST", "/api/people", person, cookie)
	if rec.Code != http.StatusCreated {
		t.Fatalf("con login: status %d, want 201", rec.Code)
	}
	var p struct{ ID string }
	_ = json.Unmarshal(rec.Body.Bytes(), &p)

	// licencias: cualquiera carga, solo el admin edita o borra
	leave := `{"personId":"` + p.ID + `","type":"Vacaciones","from":"2026-01-05","to":"2026-01-09","notes":""}`
	rec = do(h, "POST", "/api/leaves", leave)
	if rec.Code != http.StatusCreated {
		t.Fatalf("crear licencia sin admin: status %d, want 201", rec.Code)
	}
	var l struct{ ID string }
	_ = json.Unmarshal(rec.Body.Bytes(), &l)
	if rec := do(h, "PUT", "/api/leaves/"+l.ID, leave); rec.Code != http.StatusForbidden {
		t.Fatalf("editar licencia sin admin: status %d, want 403", rec.Code)
	}
	if rec := do(h, "DELETE", "/api/leaves/"+l.ID, ""); rec.Code != http.StatusForbidden {
		t.Fatalf("borrar licencia sin admin: status %d, want 403", rec.Code)
	}
	if rec := do(h, "DELETE", "/api/leaves/"+l.ID, "", cookie); rec.Code != http.StatusNoContent {
		t.Fatalf("borrar licencia con admin: status %d, want 204", rec.Code)
	}
	if rec := do(h, "GET", "/api/me", "", cookie); !strings.Contains(rec.Body.String(), `"admin":true`) {
		t.Fatalf("/api/me = %s", rec.Body.String())
	}
	// las listas vacías salen como [] y no como null
	if rec := do(h, "GET", "/api/leaves", ""); strings.TrimSpace(rec.Body.String()) != "[]" {
		t.Fatalf("/api/leaves vacío = %q", rec.Body.String())
	}
}

// Firestore devuelve las listas vacías como nil; el front espera siempre un array.
func TestPeopleEmptyHomeOfficeDaysIsArray(t *testing.T) {
	st, err := store.NewJSONStore(filepath.Join(t.TempDir(), "data.json"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreatePerson(context.Background(), model.Person{Name: "Sin HO"}); err != nil {
		t.Fatal(err)
	}
	h := (&Server{Store: st, Holidays: holidays.NewService(), Auth: NewAuth("x")}).Handler("")
	body := do(h, "GET", "/api/people", "").Body.String()
	if !strings.Contains(body, `"homeOfficeDays":[]`) {
		t.Fatalf("homeOfficeDays debería ser [], respuesta: %s", body)
	}
}
