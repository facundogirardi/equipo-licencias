// Configuración recomendada de días fijos del equipo.
//
// Busca, para cada persona, qué días de la semana va a la oficina de forma que:
//  1. cada una tenga al menos su mínimo presencial (según su modalidad) y no menos días
//     presenciales de los que ya tiene;
//  2. ningún día se pase del máximo de personas en la oficina (si hay máximo);
//  3. haya la menor cantidad posible de cambios respecto de lo actual, y
//  4. los días queden parejos (entre el día más lleno y el más vacío, a lo sumo 1 persona).
// Quien hace 100% home office no entra en la cuenta.

import { effectiveHODays, minPresencial } from "./data.ts";
import type { Person } from "./types.ts";

const DAYS = [1, 2, 3, 4, 5];

export interface RecommendationRow {
  person: Person;
  /** días presenciales actuales (1 = lunes … 5 = viernes) */
  currentOffice: number[];
  /** días presenciales recomendados */
  office: number[];
  /** días fijos de home office recomendados */
  homeOfficeDays: number[];
  changed: boolean;
}

export interface Recommendation {
  rows: RecommendationRow[];
  /** personas en la oficina por día (índice 0 = lunes), con los días fijos actuales */
  currentLoads: number[];
  /** personas en la oficina por día con la recomendación */
  loads: number[];
  /** false si no hay forma de cumplir el máximo con los mínimos de cada persona */
  feasible: boolean;
  /** máximo por día que haría falta para que entren todos (cuando no es factible) */
  neededMax: number;
  changes: number;
}

/** Días presenciales que hoy tiene una persona según sus días fijos. */
export const officeDaysOf = (p: Person) => DAYS.filter((d) => !effectiveHODays(p).includes(d));

/** Personas en la oficina por día (índice 0 = lunes) según los días fijos. */
export function patternLoads(people: Person[]): number[] {
  const loads = [0, 0, 0, 0, 0];
  for (const p of people) if (p.workMode !== "remoto") for (const d of officeDaysOf(p)) loads[d - 1]++;
  return loads;
}

export function recommend(people: Person[], maxOffice: number): Recommendation {
  const cap = maxOffice > 0 ? maxOffice : Infinity;
  const team = people.filter((p) => p.workMode !== "remoto");
  const current = new Map(team.map((p) => [p.id, officeDaysOf(p)]));
  const sets = new Map(team.map((p) => [p.id, new Set(current.get(p.id))]));
  const loads = patternLoads(team);
  const currentLoads = [...loads];
  const changedIds = new Set<string>();

  const move = (p: Person, from: number, to: number) => {
    const s = sets.get(p.id)!;
    s.delete(from);
    s.add(to);
    loads[from - 1]--;
    loads[to - 1]++;
    changedIds.add(p.id);
  };
  // el día con menos gente; ante empate, el que esté más al centro de la semana
  const byLoad = (a: number, b: number) => loads[a - 1] - loads[b - 1] || Math.abs(a - 3) - Math.abs(b - 3);

  // 1) mínimo presencial: se agregan días donde hay menos gente
  for (const p of team) {
    const s = sets.get(p.id)!;
    while (s.size < minPresencial(p)) {
      const d = DAYS.filter((x) => !s.has(x)).sort(byLoad)[0];
      s.add(d);
      loads[d - 1]++;
      changedIds.add(p.id);
    }
  }

  /** Mueve a alguien del día "from" a otro día con lugar. Prefiere a quien ya se cambió, para tocar a menos personas. */
  const relieve = (from: number, fits: (to: number) => boolean): boolean => {
    let best: { p: Person; to: number; score: number } | undefined;
    for (const p of team) {
      const s = sets.get(p.id)!;
      if (!s.has(from)) continue;
      for (const to of DAYS) {
        if (s.has(to) || !fits(to)) continue;
        const score = (changedIds.has(p.id) ? 0 : 1000) + loads[to - 1] * 10 + Math.abs(to - 3);
        if (!best || score < best.score) best = { p, to, score };
      }
    }
    if (!best) return false;
    move(best.p, from, best.to);
    return true;
  };

  // 2) cupo de la oficina
  let feasible = true;
  for (let guard = 0; guard < 500; guard++) {
    const over = DAYS.filter((d) => loads[d - 1] > cap).sort((a, b) => loads[b - 1] - loads[a - 1])[0];
    if (over === undefined) break;
    if (!relieve(over, (to) => loads[to - 1] < cap)) {
      feasible = false;
      break;
    }
  }

  // 3) días parejos: del más lleno al más vacío, mientras la diferencia sea de 2 o más
  for (let guard = 0; feasible && guard < 500; guard++) {
    const sorted = [...DAYS].sort(byLoad);
    const lo = sorted[0];
    const hi = sorted[sorted.length - 1];
    if (loads[hi - 1] - loads[lo - 1] < 2) break;
    if (!relieve(hi, (to) => to === lo)) break;
  }

  const total = currentLoads.reduce((a, b) => a + b, 0) + team.reduce((n, p) => n + Math.max(0, minPresencial(p) - current.get(p.id)!.length), 0);
  const rows: RecommendationRow[] = team.map((p) => {
    const office = [...sets.get(p.id)!].sort();
    const before = current.get(p.id)!;
    return {
      person: p,
      currentOffice: before,
      office,
      homeOfficeDays: DAYS.filter((d) => !office.includes(d)),
      changed: office.join() !== before.join(),
    };
  });
  return {
    rows,
    currentLoads,
    loads: [...loads],
    feasible,
    neededMax: Math.ceil(total / 5),
    changes: rows.filter((r) => r.changed).length,
  };
}
