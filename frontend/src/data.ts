import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { addDays, isoWeekday, isWeekend } from "./dates";
import type { Holiday, HOException, Leave, Person } from "./types";

/** Todo lo necesario para saber qué hace cada persona cada día. */
export interface Schedule {
  leaves: Leave[];
  holidaysByDate: Map<string, Holiday[]>;
  /** cambios puntuales de HO, por id (personId_fecha) */
  exceptions: Map<string, HOException>;
}

export interface AppData {
  people: Person[];
  leaves: Leave[];
  leaveTypes: string[];
  /** feriados por fecha (de todos los años cargados) */
  holidaysByDate: Map<string, Holiday[]>;
  holidaysOfYear: (year: number) => Holiday[] | undefined;
  hoExceptions: HOException[];
  schedule: Schedule;
  /** pide al backend los feriados de esos años si todavía no están */
  ensureYears: (...years: number[]) => void;
  reloadPeople: () => Promise<void>;
  reloadLeaves: () => Promise<void>;
  reloadHolidays: (year: number) => Promise<void>;
  reloadHOExceptions: () => Promise<void>;
  personName: (id: string) => string;
  isAdmin: boolean;
  setIsAdmin: (v: boolean) => void;
  loading: boolean;
  error: string | null;
}

export function useAppData(): AppData {
  const [people, setPeople] = useState<Person[]>([]);
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<string[]>([]);
  const [holidays, setHolidays] = useState<Record<number, Holiday[]>>({});
  const [hoExceptions, setHOExceptions] = useState<HOException[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const requested = useRef(new Set<number>());

  const reloadPeople = useCallback(async () => {
    const list = (await api.listPeople()) ?? [];
    // por si el backend manda null en vez de []
    setPeople(list.map((p) => ({ ...p, homeOfficeDays: p.homeOfficeDays ?? [] })));
  }, []);
  const reloadLeaves = useCallback(async () => setLeaves((await api.listLeaves()) ?? []), []);
  const reloadHOExceptions = useCallback(async () => setHOExceptions((await api.listHOExceptions()) ?? []), []);
  const reloadHolidays = useCallback(async (year: number) => {
    const list = await api.listHolidays(year);
    setHolidays((h) => ({ ...h, [year]: list ?? [] }));
  }, []);

  const ensureYears = useCallback(
    (...years: number[]) => {
      for (const y of years) {
        if (requested.current.has(y)) continue;
        requested.current.add(y);
        reloadHolidays(y).catch((e) => {
          requested.current.delete(y);
          setError(String(e.message ?? e));
        });
      }
    },
    [reloadHolidays],
  );

  useEffect(() => {
    Promise.all([
      reloadPeople(),
      reloadLeaves(),
      reloadHOExceptions(),
      api.me().then((m) => setIsAdmin(!!m?.admin)),
      api.leaveTypes().then((t) => setLeaveTypes(t ?? [])),
    ])
      .catch((e) => setError(String(e.message ?? e)))
      .finally(() => setLoading(false));
    ensureYears(new Date().getFullYear());
  }, [reloadPeople, reloadLeaves, reloadHOExceptions, ensureYears]);

  const holidaysByDate = useMemo(() => {
    const m = new Map<string, Holiday[]>();
    for (const list of Object.values(holidays)) {
      for (const h of list) m.set(h.date, [...(m.get(h.date) ?? []), h]);
    }
    return m;
  }, [holidays]);

  const schedule = useMemo<Schedule>(
    () => ({ leaves, holidaysByDate, exceptions: new Map(hoExceptions.map((e) => [e.id, e])) }),
    [leaves, holidaysByDate, hoExceptions],
  );

  const names = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);

  return {
    people,
    leaves,
    leaveTypes,
    holidaysByDate,
    holidaysOfYear: (y) => holidays[y],
    hoExceptions,
    schedule,
    ensureYears,
    reloadPeople,
    reloadLeaves,
    reloadHolidays,
    reloadHOExceptions,
    personName: (id) => names.get(id) ?? "(sin persona)",
    isAdmin,
    setIsAdmin,
    loading,
    error,
  };
}

export type DayStatus = "weekend" | "holiday" | "leave" | "homeoffice" | "office";

export interface DayResult {
  status: DayStatus;
  leave?: Leave;
  /** hay un cambio puntual cargado para ese día */
  exception?: HOException;
  /** lo que diría el patrón semanal, sin el cambio puntual */
  patternHO: boolean;
}

export const exceptionId = (personId: string, date: string) => `${personId}_${date}`;

/** Qué hace una persona un día. Prioridad: finde > feriado > licencia > cambio puntual > patrón semanal. */
export function dayStatus(date: string, person: Person, s: Schedule): DayResult {
  const patternHO = person.homeOfficeDays.includes(isoWeekday(date));
  if (isWeekend(date)) return { status: "weekend", patternHO };
  const leave = s.leaves.find((l) => l.personId === person.id && l.from <= date && date <= l.to);
  if (s.holidaysByDate.has(date)) return { status: "holiday", leave, patternHO };
  if (leave) return { status: "leave", leave, patternHO };
  const exception = s.exceptions.get(exceptionId(person.id, date));
  if (exception) return { status: exception.homeOffice ? "homeoffice" : "office", exception, patternHO };
  return { status: patternHO ? "homeoffice" : "office", patternHO };
}

// ---------------- reglas de presencialidad ----------------

/** Mínimo de días presenciales por semana. */
export const MIN_PRESENCIAL = 2;

export type WeekAlert =
  | {
      kind: "ho-feriado";
      person: Person;
      /** feriados que caen en un día fijo de HO y todavía no se compensaron */
      dates: string[];
      /** días a los que se puede mover el HO sin romper el mínimo presencial */
      options: string[];
    }
  | { kind: "pocos-presenciales"; person: Person; presencial: number; required: number; hoDays: string[] };

export interface WeekCheck {
  person: Person;
  days: { date: string; r: DayResult }[];
  presencial: number;
  required: number;
  alerts: WeekAlert[];
}

/**
 * Revisa la semana de una persona (monday = lunes de esa semana).
 * - Mínimo presencial: MIN_PRESENCIAL días en la oficina. Si entre feriados y licencias le quedan
 *   menos días hábiles que eso, se le piden todos los que le queden.
 * - HO en feriado: si un día fijo de HO cae feriado (y ese día no tenía licencia), se avisa para
 *   moverlo a otro día de la semana, salvo que ya se haya cargado un cambio puntual que lo compense.
 */
export function checkWeek(person: Person, monday: string, s: Schedule): WeekCheck {
  const days = [0, 1, 2, 3, 4].map((i) => {
    const date = addDays(monday, i);
    return { date, r: dayStatus(date, person, s) };
  });
  const working = days.filter((d) => d.r.status === "office" || d.r.status === "homeoffice");
  const presencial = working.filter((d) => d.r.status === "office").length;
  const required = Math.min(MIN_PRESENCIAL, working.length);
  const alerts: WeekAlert[] = [];

  // HO fijo que cae feriado (si la persona tenía licencia ese día, no se cuenta)
  const lost = days.filter((d) => d.r.status === "holiday" && d.r.patternHO && !d.r.leave);
  // HO extra ya cargado como cambio puntual en días que no son de HO fijo
  const extra = days.filter((d) => d.r.status === "homeoffice" && d.r.exception && !d.r.patternHO).length;
  const pending = lost.slice(extra);
  if (pending.length > 0) {
    const options = presencial - 1 >= required ? working.filter((d) => d.r.status === "office").map((d) => d.date) : [];
    alerts.push({ kind: "ho-feriado", person, dates: pending.map((d) => d.date), options });
  }

  if (presencial < required) {
    alerts.push({
      kind: "pocos-presenciales",
      person,
      presencial,
      required,
      hoDays: working.filter((d) => d.r.status === "homeoffice").map((d) => d.date),
    });
  }
  return { person, days, presencial, required, alerts };
}
