import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkOfficeFull, checkWeek, dayStatus, type Schedule } from "./data.ts";
import { patternLoads, recommend } from "./recommend.ts";
import type { Person } from "./types.ts";

const makePerson = (id: string, name: string, homeOfficeDays: number[], workMode: Person["workMode"] = "estandar"): Person => ({
  id,
  name,
  email: "",
  homeOfficeDays,
  workMode,
  inactive: false,
  createdAt: "2026-12-01T00:00:00Z",
});

const emptySchedule = (overrides: Partial<Schedule> = {}): Schedule => ({
  leaves: [],
  holidaysByDate: new Map(),
  teamHODays: new Map(),
  exceptions: new Map(),
  acks: new Map(),
  ...overrides,
});

describe("data (reglas semanales)", () => {
  it("prioriza feriado > licencia > excepción > HO general > patrón", () => {
    const ana = makePerson("p1", "Ana", [3, 4, 5]); // presencial Lun/Mar
    const s = emptySchedule({
      leaves: [{ id: "l1", personId: "p1", type: "Vacaciones", from: "2026-12-28", to: "2026-12-28", notes: "" }],
      holidaysByDate: new Map([["2027-01-01", [{ date: "2027-01-01", name: "Año Nuevo", type: "inamovible", source: "nacional" }]]]),
      teamHODays: new Map([["2026-12-31", { date: "2026-12-31", name: "Asueto", type: "homeoffice", source: "extra" }]]),
      exceptions: new Map([["p1_2026-12-29", { id: "p1_2026-12-29", personId: "p1", date: "2026-12-29", homeOffice: true, note: "Licencia médica" }]]),
    });
    assert.equal(dayStatus("2026-12-28", ana, s).status, "leave");
    assert.equal(dayStatus("2026-12-29", ana, s).status, "homeoffice");
    assert.equal(dayStatus("2026-12-31", ana, s).status, "homeoffice");
    assert.equal(dayStatus("2027-01-01", ana, s).status, "holiday");
  });

  it("licencia en día presencial no exige recuperar el día", () => {
    const ana = makePerson("p1", "Ana", [3, 4, 5]); // Lun/Mar presencial
    const s = emptySchedule({
      leaves: [{ id: "l1", personId: "p1", type: "Vacaciones", from: "2026-12-28", to: "2026-12-28", notes: "" }],
    });
    const c = checkWeek(ana, "2026-12-28", s);
    assert.equal(c.presencial, 1);
    assert.equal(c.required, 1);
    assert.equal(c.alerts.length, 0);
  });

  it("excepción de HO con motivo (ej. Licencia médica) no genera alerta; Cambio puntual sí", () => {
    const paula = makePerson("p2", "Paula", [1, 3, 4, 5], "un-dia"); // Mar presencial
    const sMedica = emptySchedule({
      exceptions: new Map([
        ["p2_2026-12-29", { id: "p2_2026-12-29", personId: "p2", date: "2026-12-29", homeOffice: true, note: "Licencia médica" }],
      ]),
    });
    const cMedica = checkWeek(paula, "2026-12-28", sMedica);
    assert.equal(cMedica.required, 0);
    assert.equal(cMedica.alerts.length, 0);

    const sPuntual = emptySchedule({
      exceptions: new Map([
        ["p2_2026-12-29", { id: "p2_2026-12-29", personId: "p2", date: "2026-12-29", homeOffice: true, note: "Cambio puntual" }],
      ]),
    });
    const cPuntual = checkWeek(paula, "2026-12-28", sPuntual);
    assert.equal(cPuntual.required, 1);
    assert.equal(cPuntual.alerts.length, 1);
  });

  it("detecta oficina llena cuando supera maxOffice", () => {
    const people = [makePerson("a", "A", [3, 4, 5]), makePerson("b", "B", [3, 4, 5]), makePerson("c", "C", [3, 4, 5])];
    const r = checkOfficeFull("2026-12-28", people, emptySchedule(), 2);
    assert.equal(r.alert?.office.length, 3);
    assert.equal(r.accepted, false);
  });
});

describe("recommend", () => {
  it("reparte el equipo respetando el máximo de la oficina y mínimos presenciales", () => {
    const people = [
      makePerson("1", "A", [3, 4, 5]),
      makePerson("2", "B", [3, 4, 5]),
      makePerson("3", "C", [3, 4, 5]),
      makePerson("4", "D", [3, 4, 5]),
      makePerson("5", "E", [1, 2, 3, 4, 5], "remoto"),
    ];
    assert.deepEqual(patternLoads(people), [4, 4, 0, 0, 0]);
    const rec = recommend(people, 2);
    assert.equal(rec.feasible, true);
    assert.ok(rec.loads.every((n) => n <= 2));
    assert.equal(rec.loads.reduce((a, b) => a + b, 0), 8);
  });
});
