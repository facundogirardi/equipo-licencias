import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, businessDays, currentWorkMonday, isoWeekday, isoWeekNumber, isWeekend, mondayOf } from "./dates.ts";

describe("dates", () => {
  it("calcula días de la semana ISO y fines de semana", () => {
    assert.equal(isoWeekday("2026-12-21"), 1); // lunes
    assert.equal(isoWeekday("2026-12-25"), 5); // viernes
    assert.equal(isoWeekday("2026-12-26"), 6); // sábado
    assert.equal(isoWeekday("2026-12-27"), 7); // domingo
    assert.equal(isWeekend("2026-12-25"), false);
    assert.equal(isWeekend("2026-12-26"), true);
  });

  it("calcula mondayOf y currentWorkMonday", () => {
    assert.equal(mondayOf("2026-12-26"), "2026-12-21");
    assert.equal(currentWorkMonday("2026-12-25"), "2026-12-21"); // viernes -> misma semana
    assert.equal(currentWorkMonday("2026-12-26"), "2026-12-28"); // sábado -> próxima semana
    assert.equal(currentWorkMonday("2026-12-27"), "2026-12-28"); // domingo -> próxima semana
  });

  it("calcula número de semana ISO", () => {
    assert.equal(isoWeekNumber("2026-12-21"), 52);
    assert.equal(isoWeekNumber("2026-12-28"), 53);
    assert.equal(isoWeekNumber("2027-01-04"), 1);
  });

  it("descuenta fines de semana y feriados en businessDays", () => {
    const holidays = new Set(["2026-12-25"]);
    assert.equal(businessDays("2026-12-21", "2026-12-27", holidays), 4);
    assert.equal(addDays("2026-12-28", 4), "2027-01-01");
  });
});
