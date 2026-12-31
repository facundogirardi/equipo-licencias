package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestSettingsAlertWeeks(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	if body := a.want("GET", "/api/settings", "", http.StatusOK).Body.String(); !strings.Contains(body, `"alertWeeks":8`) {
		t.Fatalf("ajustes por defecto = %s", body)
	}
	a.want("PUT", "/api/settings", `{"alertWeeks":0}`, http.StatusBadRequest)
	a.want("PUT", "/api/settings", `{"alertWeeks":53}`, http.StatusBadRequest)
	a.want("PUT", "/api/settings", `{"alertWeeks":3}`, http.StatusOK)
	if body := a.want("GET", "/api/settings", "", http.StatusOK).Body.String(); !strings.Contains(body, `"alertWeeks":3`) {
		t.Fatalf("ajustes guardados = %s", body)
	}

	// un miembro los ve pero no los cambia
	a.want("POST", "/api/users", `{"username":"juan","name":"Juan","role":"member","password":"Clave-de-juan-1"}`, http.StatusCreated)
	m := &client{t: t, h: h}
	m.login("juan", "Clave-de-juan-1")
	m.want("POST", "/api/auth/password", `{"current":"Clave-de-juan-1","new":"Juan-definitiva-9"}`, http.StatusOK)
	m.want("GET", "/api/settings", "", http.StatusOK)
	m.want("PUT", "/api/settings", `{"alertWeeks":4}`, http.StatusForbidden)
}

func TestHomeOfficeDayIsNotAHoliday(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	a.want("POST", "/api/holidays/extra", `{"date":"2031-03-08","name":"HO general","kind":"homeoffice"}`, http.StatusBadRequest) // sábado
	a.want("POST", "/api/holidays/extra", `{"date":"2031-03-10","name":"x","kind":"otro"}`, http.StatusBadRequest)
	a.want("POST", "/api/holidays/extra", `{"date":"2031-03-10","name":"HO general","kind":"homeoffice"}`, http.StatusCreated)
	a.want("POST", "/api/holidays/extra", `{"date":"2031-03-11","name":"Día del equipo"}`, http.StatusCreated)

	var list []struct{ Date, Type string }
	_ = json.Unmarshal(a.want("GET", "/api/holidays?year=2031", "", http.StatusOK).Body.Bytes(), &list)
	got := map[string]string{}
	for _, x := range list {
		got[x.Date] = x.Type
	}
	if got["2031-03-10"] != "homeoffice" || got["2031-03-11"] != "extra" {
		t.Fatalf("tipos = %v", got)
	}
}

func TestPersonWorkMode(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	a.want("POST", "/api/people", `{"name":"Ana","email":"","homeOfficeDays":[],"workMode":"marte"}`, http.StatusBadRequest)
	rec := a.want("POST", "/api/people", `{"name":"Ana","email":"","homeOfficeDays":[]}`, http.StatusCreated)
	var p struct{ ID, WorkMode string }
	_ = json.Unmarshal(rec.Body.Bytes(), &p)
	if p.WorkMode != "estandar" {
		t.Fatalf("modalidad por defecto = %q", p.WorkMode)
	}
	a.want("PUT", "/api/people/"+p.ID, `{"name":"Ana","email":"","homeOfficeDays":[1],"workMode":"remoto"}`, http.StatusOK)
	if body := a.want("GET", "/api/people", "", http.StatusOK).Body.String(); !strings.Contains(body, `"workMode":"remoto"`) {
		t.Fatalf("personas = %s", body)
	}
}

func TestSettingsMaxOffice(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	if body := a.want("GET", "/api/settings", "", http.StatusOK).Body.String(); !strings.Contains(body, `"maxOffice":6`) {
		t.Fatalf("máximo por defecto = %s", body)
	}
	a.want("PUT", "/api/settings", `{"alertWeeks":8,"maxOffice":-1}`, http.StatusBadRequest)
	a.want("PUT", "/api/settings", `{"alertWeeks":8,"maxOffice":0}`, http.StatusOK) // sin límite
	if body := a.want("GET", "/api/settings", "", http.StatusOK).Body.String(); !strings.Contains(body, `"maxOffice":0`) {
		t.Fatalf("sin límite = %s", body)
	}
	// sin maxOffice: va el valor por defecto
	a.want("PUT", "/api/settings", `{"alertWeeks":8}`, http.StatusOK)
	if body := a.want("GET", "/api/settings", "", http.StatusOK).Body.String(); !strings.Contains(body, `"maxOffice":6`) {
		t.Fatalf("ajustes = %s", body)
	}
}

func TestPersonInactiveKeptWhenOmitted(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	rec := a.want("POST", "/api/people", `{"name":"Ana","email":"","homeOfficeDays":[]}`, http.StatusCreated)
	var p struct{ ID string }
	_ = json.Unmarshal(rec.Body.Bytes(), &p)
	a.want("PUT", "/api/people/"+p.ID, `{"name":"Ana","email":"","homeOfficeDays":[],"workMode":"estandar","inactive":true}`, http.StatusOK)
	// una edición que no manda "inactive" no la reactiva
	a.want("PUT", "/api/people/"+p.ID, `{"name":"Ana María","email":"","homeOfficeDays":[2],"workMode":"estandar"}`, http.StatusOK)
	if body := a.want("GET", "/api/people", "", http.StatusOK).Body.String(); !strings.Contains(body, `"inactive":true`) {
		t.Fatalf("personas = %s", body)
	}
}

func TestAlertAcks(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	rec := a.want("POST", "/api/people", `{"name":"Ana","email":"","homeOfficeDays":[]}`, http.StatusCreated)
	var p struct{ ID string }
	_ = json.Unmarshal(rec.Body.Bytes(), &p)

	a.want("PUT", "/api/alert-acks", `{"kind":"otra","personId":"`+p.ID+`","date":"2026-12-21"}`, http.StatusBadRequest)
	a.want("PUT", "/api/alert-acks", `{"kind":"pocos-presenciales","personId":"`+p.ID+`","date":"2026-12-22"}`, http.StatusBadRequest) // no es lunes
	a.want("PUT", "/api/alert-acks", `{"kind":"pocos-presenciales","personId":"nadie","date":"2026-12-21"}`, http.StatusBadRequest)
	a.want("PUT", "/api/alert-acks", `{"kind":"oficina-llena","personId":"`+p.ID+`","date":"2026-12-22"}`, http.StatusBadRequest)
	a.want("PUT", "/api/alert-acks", `{"kind":"pocos-presenciales","personId":"`+p.ID+`","date":"2026-12-21","note":"ok"}`, http.StatusOK)
	a.want("PUT", "/api/alert-acks", `{"kind":"oficina-llena","personId":"","date":"2026-12-22"}`, http.StatusOK)

	var list []struct{ ID string }
	_ = json.Unmarshal(a.want("GET", "/api/alert-acks", "", http.StatusOK).Body.Bytes(), &list)
	if len(list) != 2 {
		t.Fatalf("aceptadas = %v", list)
	}
	a.want("DELETE", "/api/alert-acks/oficina-llena__2026-12-22", "", http.StatusNoContent)
	a.want("DELETE", "/api/alert-acks/oficina-llena__2026-12-22", "", http.StatusNotFound)
}

func TestAllowMemberPasswordChange(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	if body := a.want("GET", "/api/settings", "", http.StatusOK).Body.String(); !strings.Contains(body, `"allowMemberPasswordChange":false`) {
		t.Fatalf("allowMemberPasswordChange por defecto debería ser false: %s", body)
	}

	// crear miembro: el primer cambio con clave temporal siempre está permitido
	a.want("POST", "/api/users", `{"username":"ana","name":"Ana","role":"member","password":"Temporal-123"}`, http.StatusCreated)
	m := &client{t: t, h: h}
	m.login("ana", "Temporal-123")
	m.want("POST", "/api/auth/password", `{"current":"Temporal-123","new":"Ana-definitiva-1"}`, http.StatusOK)

	// con el ajuste desactivado (default), el miembro ya no puede cambiar su clave
	m.want("POST", "/api/auth/password", `{"current":"Ana-definitiva-1","new":"Ana-definitiva-2"}`, http.StatusForbidden)
	// el admin siempre puede cambiar la suya
	a.want("POST", "/api/auth/password", `{"current":"Admin-definitiva-9","new":"Admin-definitiva-2"}`, http.StatusOK)

	// el admin habilita el cambio de contraseña para miembros
	a.want("PUT", "/api/settings", `{"alertWeeks":8,"maxOffice":6,"allowMemberPasswordChange":true}`, http.StatusOK)
	m.want("POST", "/api/auth/password", `{"current":"Ana-definitiva-1","new":"Ana-definitiva-2"}`, http.StatusOK)

	// al deshabilitarlo de nuevo, vuelve a bloquearse
	a.want("PUT", "/api/settings", `{"alertWeeks":8,"maxOffice":6,"allowMemberPasswordChange":false}`, http.StatusOK)
	m.want("POST", "/api/auth/password", `{"current":"Ana-definitiva-2","new":"Ana-definitiva-3"}`, http.StatusForbidden)
}

func TestSettingsModeEffectiveFrom(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	a.want("PUT", "/api/settings", `{"alertWeeks":8,"maxOffice":6,"modeEffectiveFrom":"04-01-2027"}`, http.StatusBadRequest)
	a.want("PUT", "/api/settings", `{"alertWeeks":8,"maxOffice":6,"modeEffectiveFrom":"2027-01-04"}`, http.StatusOK)
	if body := a.want("GET", "/api/settings", "", http.StatusOK).Body.String(); !strings.Contains(body, `"modeEffectiveFrom":"2027-01-04"`) {
		t.Fatalf("modeEffectiveFrom guardado = %s", body)
	}
	// limpiar la fecha (vuelve a regir siempre)
	a.want("PUT", "/api/settings", `{"alertWeeks":8,"maxOffice":6,"modeEffectiveFrom":""}`, http.StatusOK)
	if body := a.want("GET", "/api/settings", "", http.StatusOK).Body.String(); strings.Contains(body, "2027-01-04") {
		t.Fatalf("modeEffectiveFrom debería haberse limpiado: %s", body)
	}
}
