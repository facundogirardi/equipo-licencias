package api

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestHOExceptionsMemberAndAdmin(t *testing.T) {
	h, _ := newTestServer(t)
	a := adminClient(t, h)

	// configurar cupo máximo de 2 personas
	a.want("PUT", "/api/settings", `{"alertWeeks":8,"maxOffice":2}`, http.StatusOK)

	// crear 3 personas estándar: Ana y Beto van Lun/Mar (HO 3,4,5); Carla va Mié/Jue (HO 1,2,5)
	makePerson := func(name string, hoDays string) string {
		rec := a.want("POST", "/api/people", `{"name":"`+name+`","email":"","homeOfficeDays":[`+hoDays+`],"workMode":"estandar"}`, http.StatusCreated)
		var p struct{ ID string }
		_ = json.Unmarshal(rec.Body.Bytes(), &p)
		return p.ID
	}
	ana := makePerson("Ana", "3,4,5")
	_ = makePerson("Beto", "3,4,5")
	carla := makePerson("Carla", "1,2,5")

	// crear usuario miembro y loguearse
	a.want("POST", "/api/users", `{"username":"miembro","name":"Miembro","role":"member","password":"Temporal-123"}`, http.StatusCreated)
	m := &client{t: t, h: h}
	m.login("miembro", "Temporal-123")
	m.want("POST", "/api/auth/password", `{"current":"Temporal-123","new":"Miembro-clave-1"}`, http.StatusOK)

	// 1) miembro bloqueado por cupo máximo: lunes 2026-12-28 ya tiene a Ana y Beto (2/2)
	m.want("PUT", "/api/ho-exceptions", `{"personId":"`+carla+`","date":"2026-12-28","homeOffice":false,"note":""}`, http.StatusBadRequest)

	// 2) miembro sí puede bajar del mínimo presencial (debe recuperar el día; ya no bloquea)
	m.want("PUT", "/api/ho-exceptions", `{"personId":"`+ana+`","date":"2026-12-28","homeOffice":true,"note":"recupero otro día"}`, http.StatusOK)
	// revertir la excepción para dejar el estado limpio para las pruebas siguientes
	a.want("DELETE", "/api/ho-exceptions/"+ana+"_2026-12-28", "", http.StatusNoContent)

	// 3) miembro puede pasar a Carla a presencial el viernes 2026-12-30 (miércoles ya tiene 1, viernes tiene 0)
	rec := m.want("PUT", "/api/ho-exceptions", `{"personId":"`+carla+`","date":"2026-12-25","homeOffice":false,"note":"test"}`, http.StatusBadRequest) // 25/12 es feriado Navidad
	_ = rec
	rec = m.want("PUT", "/api/ho-exceptions", `{"personId":"`+carla+`","date":"2026-12-30","homeOffice":false,"note":"voy"}`, http.StatusOK) // miércoles 30/12
	var ex struct {
		UpdatedBy string `json:"updatedBy"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &ex)
	if ex.UpdatedBy != "miembro" {
		t.Fatalf("updatedBy = %q, want miembro", ex.UpdatedBy)
	}

	// 4) admin sí puede dejar a Ana por debajo del mínimo presencial (ej. licencia médica)
	rec = a.want("PUT", "/api/ho-exceptions", `{"personId":"`+ana+`","date":"2026-12-28","homeOffice":true,"note":"Licencia médica"}`, http.StatusOK)
	_ = json.Unmarshal(rec.Body.Bytes(), &ex)
	if ex.UpdatedBy != "admin" {
		t.Fatalf("updatedBy = %q, want admin", ex.UpdatedBy)
	}

	// 5) rango de fechas (admin) salta fin de semana (sáb 2 y dom 3 ene 2027) y feriado (1 ene 2027)
	m.want("POST", "/api/ho-exceptions/range", `{"personId":"`+ana+`","from":"2026-12-30","to":"2027-01-04","homeOffice":true,"note":"Médico"}`, http.StatusForbidden)
	rec = a.want("POST", "/api/ho-exceptions/range", `{"personId":"`+ana+`","from":"2026-12-30","to":"2027-01-04","homeOffice":true,"note":"Médico"}`, http.StatusOK)
	var list []struct {
		Date      string `json:"date"`
		UpdatedBy string `json:"updatedBy"`
		Note      string `json:"note"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &list)
	// días hábiles no feriados: mié 30/12, jue 31/12, lun 04/01 = 3 días (01/01 feriado, 02/01 y 03/01 finde)
	if len(list) != 3 {
		t.Fatalf("range saved %d items (%+v), want 3", len(list), list)
	}
	for _, it := range list {
		if it.UpdatedBy != "admin" || it.Note != "Médico" {
			t.Fatalf("item inesperado: %+v", it)
		}
	}
}
