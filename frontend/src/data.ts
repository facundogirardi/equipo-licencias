import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api.ts";
import { addDays, isoWeekday, isWeekend } from "./dates.ts";
import { WORK_MODES, type AlertAck, type AlertKind, type Holiday, type HOException, type Leave, type Person, type Settings } from "./types.ts";

/** Todo lo necesario para saber qué hace cada persona cada día. */
export interface Schedule {
  leaves: Leave[];
  /** feriados y días no laborables (sin los días de home office general) */
  holidaysByDate: Map<string, Holiday[]>;
  /** días hábiles en que todo el equipo hace home office por decisión del jefe */
  teamHODays: Map<string, Holiday>;
  /** cambios puntuales de HO, por id (personId_fecha) */
  exceptions: Map<string, HOException>;
  /** alertas aceptadas, por id (kind_personId_fecha) */
  acks: Map<string, AlertAck>;
  /** fecha (YYYY-MM-DD) desde la cual rige la modalidad presencial / home office definida */
  modeEffectiveFrom?: string;
}

export const DEFAULT_SETTINGS: Settings = { alertWeeks: 8, maxOffice: 6, allowMemberPasswordChange: false, modeEffectiveFrom: "" };

export const ackId = (kind: AlertKind, personId: string, date: string) => `${kind}_${personId}_${date}`;

export interface AppData {
  /** personas activas: las que se ven en calendario, home office y alertas */
  people: Person[];
  /** todas, también las desactivadas (equipo, nombres en licencias) */
  allPeople: Person[];
  alertAcks: AlertAck[];
  reloadAlertAcks: () => Promise<void>;
  leaves: Leave[];
  leaveTypes: string[];
  /** feriados por fecha (de todos los años cargados). No incluye los días de HO general. */
  holidaysByDate: Map<string, Holiday[]>;
  /** días de home office general por fecha */
  teamHODays: Map<string, Holiday>;
  /** todo lo cargado para ese año: feriados y días de HO general */
  holidaysOfYear: (year: number) => Holiday[] | undefined;
  hoExceptions: HOException[];
  schedule: Schedule;
  settings: Settings;
  saveSettings: (s: Settings) => Promise<void>;
  /** pide al backend los feriados de esos años si todavía no están */
  ensureYears: (...years: number[]) => void;
  reloadPeople: () => Promise<void>;
  reloadLeaves: () => Promise<void>;
  reloadHolidays: (year: number) => Promise<void>;
  reloadHOExceptions: () => Promise<void>;
  personName: (id: string) => string;
  isAdmin: boolean;
  loading: boolean;
  error: string | null;
}

export function useAppData(isAdmin: boolean): AppData {
  const [allPeople, setPeople] = useState<Person[]>([]);
  const [alertAcks, setAlertAcks] = useState<AlertAck[]>([]);
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<string[]>([]);
  const [holidays, setHolidays] = useState<Record<number, Holiday[]>>({});
  const [hoExceptions, setHOExceptions] = useState<HOException[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requested = useRef(new Set<number>());

  const reloadPeople = useCallback(async () => {
    const list = (await api.listPeople()) ?? [];
    // por si el backend manda null en vez de []
    setPeople(list.map((p) => ({ ...p, homeOfficeDays: p.homeOfficeDays ?? [], workMode: p.workMode || "estandar", inactive: !!p.inactive })));
  }, []);
  const reloadLeaves = useCallback(async () => setLeaves((await api.listLeaves()) ?? []), []);
  const reloadAlertAcks = useCallback(async () => setAlertAcks((await api.listAlertAcks()) ?? []), []);
  const reloadHOExceptions = useCallback(async () => setHOExceptions((await api.listHOExceptions()) ?? []), []);
  const reloadHolidays = useCallback(async (year: number) => {
    const list = await api.listHolidays(year);
    setHolidays((h) => ({ ...h, [year]: list ?? [] }));
  }, []);
  const saveSettings = useCallback(async (s: Settings) => setSettings(await api.saveSettings(s)), []);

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
    const refresh = () =>
      Promise.all([
        reloadPeople(),
        reloadLeaves(),
        reloadHOExceptions(),
        reloadAlertAcks(),
        api.getSettings().then((s) => setSettings({ ...DEFAULT_SETTINGS, ...s })),
      ]);
    Promise.all([refresh(), api.leaveTypes().then((t) => setLeaveTypes(t ?? []))])
      .catch((e) => setError(String(e.message ?? e)))
      .finally(() => setLoading(false));
    ensureYears(new Date().getFullYear());

    // refrescar automáticamente al volver a la pestaña/app para ver cambios hechos por otros usuarios
    const onFocus = () => {
      if (document.visibilityState === "visible") refresh().catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [reloadPeople, reloadLeaves, reloadHOExceptions, reloadAlertAcks, ensureYears]);

  const { holidaysByDate, teamHODays } = useMemo(() => {
    const hol = new Map<string, Holiday[]>();
    const ho = new Map<string, Holiday>();
    for (const list of Object.values(holidays)) {
      for (const h of list) {
        if (h.type === "homeoffice") ho.set(h.date, h);
        else hol.set(h.date, [...(hol.get(h.date) ?? []), h]);
      }
    }
    return { holidaysByDate: hol, teamHODays: ho };
  }, [holidays]);

  const schedule = useMemo<Schedule>(
    () => ({
      leaves,
      holidaysByDate,
      teamHODays,
      exceptions: new Map(hoExceptions.map((e) => [e.id, e])),
      acks: new Map(alertAcks.map((a) => [a.id, a])),
      modeEffectiveFrom: settings.modeEffectiveFrom || "",
    }),
    [leaves, holidaysByDate, teamHODays, hoExceptions, alertAcks, settings.modeEffectiveFrom],
  );

  const people = useMemo(() => allPeople.filter((p) => !p.inactive), [allPeople]);
  const names = useMemo(() => new Map(allPeople.map((p) => [p.id, p.name])), [allPeople]);

  return {
    people,
    allPeople,
    alertAcks,
    reloadAlertAcks,
    leaves,
    leaveTypes,
    holidaysByDate,
    teamHODays,
    holidaysOfYear: (y) => holidays[y],
    hoExceptions,
    schedule,
    settings,
    saveSettings,
    ensureYears,
    reloadPeople,
    reloadLeaves,
    reloadHolidays,
    reloadHOExceptions,
    personName: (id) => names.get(id) ?? "(sin persona)",
    isAdmin,
    loading,
    error,
  };
}

// ---------------- modalidad de cada persona ----------------

/** Mínimo de días presenciales por semana para la modalidad estándar. */
export const MIN_PRESENCIAL = 2;

export const workModeInfo = (p: Person) => WORK_MODES.find((m) => m.id === p.workMode) ?? WORK_MODES[0];

/** Días presenciales que se le piden por semana según su modalidad. */
export const minPresencial = (p: Person) => workModeInfo(p).minPresencial;

/** Días fijos de HO efectivos: una persona 100% home hace HO todos los días. */
export const effectiveHODays = (p: Person) => (p.workMode === "remoto" ? [1, 2, 3, 4, 5] : p.homeOfficeDays);

/** Qué le tocaría a la persona ese día sin contar cambios puntuales: HO general o su patrón. */
export const baseIsHO = (p: Person, date: string, s: Schedule) =>
  s.teamHODays.has(date) || effectiveHODays(p).includes(isoWeekday(date));

export type DayStatus = "weekend" | "holiday" | "leave" | "homeoffice" | "office";

export interface DayResult {
  status: DayStatus;
  leave?: Leave;
  /** hay un cambio puntual cargado para ese día */
  exception?: HOException;
  /** lo que diría el patrón semanal, sin el cambio puntual */
  patternHO: boolean;
  /** es un día de home office general (decisión del jefe) */
  teamHO?: Holiday;
}

export const exceptionId = (personId: string, date: string) => `${personId}_${date}`;

/**
 * Qué hace una persona un día.
 * Prioridad: finde > feriado > licencia > cambio puntual > HO general > patrón semanal.
 * (Un cambio puntual a "oficina" permite pedirle a alguien que venga un día de HO general.)
 */
export function dayStatus(date: string, person: Person, s: Schedule): DayResult {
  const patternHO = effectiveHODays(person).includes(isoWeekday(date));
  if (isWeekend(date)) return { status: "weekend", patternHO };
  const leave = s.leaves.find((l) => l.personId === person.id && l.from <= date && date <= l.to);
  if (s.holidaysByDate.has(date)) return { status: "holiday", leave, patternHO };
  if (leave) return { status: "leave", leave, patternHO };
  const exception = s.exceptions.get(exceptionId(person.id, date));
  if (exception) return { status: exception.homeOffice ? "homeoffice" : "office", exception, patternHO };
  const teamHO = s.teamHODays.get(date);
  if (teamHO) return { status: "homeoffice", patternHO, teamHO };
  return { status: patternHO ? "homeoffice" : "office", patternHO };
}

// ---------------- reglas de presencialidad ----------------

/**
 * Alerta semanal de una persona. Que un día fijo de HO caiga feriado o no laborable no es una
 * alerta: ese día simplemente no se trabaja.
 */
export type WeekAlert = { kind: "pocos-presenciales"; person: Person; monday: string; presencial: number; required: number; hoDays: string[] };

export interface WeekCheck {
  person: Person;
  days: { date: string; r: DayResult }[];
  presencial: number;
  required: number;
  /** alertas pendientes */
  alerts: WeekAlert[];
  /** alertas que el administrador aceptó ("permitir") */
  accepted: WeekAlert[];
}

/**
 * Revisa la semana de una persona (monday = lunes de esa semana).
 * - Mínimo presencial según su modalidad (estándar 2, un día 1, 100% home 0). Si entre feriados,
 *   licencias y días de HO general le quedan menos días posibles en la oficina, se le piden los que le queden.
 * - Un día fijo de HO que cae feriado o no laborable no genera alerta.
 * - Si un día de home office general cae en uno de sus días presenciales, esa semana alcanza con 1 día
 *   en la oficina.
 */
export function checkWeek(person: Person, monday: string, s: Schedule): WeekCheck {
  const days = [0, 1, 2, 3, 4].map((i) => {
    const date = addDays(monday, i);
    return { date, r: dayStatus(date, person, s) };
  });
  const effectiveFrom = s.modeEffectiveFrom || "";
  const effectiveDays = effectiveFrom ? days.filter((d) => d.date >= effectiveFrom) : days;
  const working = days.filter((d) => d.r.status === "office" || d.r.status === "homeoffice");
  const presencial = working.filter((d) => d.r.status === "office").length;
  // si la semana completa es anterior a la fecha de vigencia de la modalidad, no se exige mínimo ni se alerta
  if (effectiveFrom && effectiveDays.length === 0) {
    return { person, days, presencial, required: 0, alerts: [], accepted: [] };
  }
  const effectiveWorking = effectiveDays.filter((d) => d.r.status === "office" || d.r.status === "homeoffice");
  // excepciones de home office autorizadas/con motivo (no un "Cambio puntual" de miembro) no exigen recuperar
  const isExcusedHO = (d: { r: DayResult }) =>
    !!d.r.exception && d.r.exception.homeOffice && d.r.exception.note !== "Cambio puntual";
  // los días de HO general y las excepciones de HO autorizadas no se pueden exigir presenciales
  const possibleOffice = effectiveWorking.filter((d) => !d.r.teamHO && !isExcusedHO(d)).length;
  // si un HO general cae en uno de sus días presenciales, esa semana alcanza con 1 día en la oficina
  const lostOfficeDay = effectiveDays.some((d) => d.r.teamHO && !d.r.patternHO);
  // cada licencia o excepción de HO autorizada en un día presencial se descuenta del mínimo (no hace falta recuperarlo)
  const excusedOfficeDays = effectiveDays.filter((d) => !d.r.patternHO && (d.r.status === "leave" || isExcusedHO(d))).length;
  const min = lostOfficeDay ? Math.min(minPresencial(person), 1) : minPresencial(person);
  const required = Math.max(0, Math.min(min - excusedOfficeDays, possibleOffice));
  const alerts: WeekAlert[] = [];

  if (presencial < required) {
    alerts.push({
      kind: "pocos-presenciales",
      person,
      monday,
      presencial,
      required,
      hoDays: effectiveWorking.filter((d) => d.r.status === "homeoffice" && !d.r.teamHO).map((d) => d.date),
    });
  }
  const isAcked = (a: WeekAlert) => s.acks.has(ackId(a.kind, person.id, monday));
  return { person, days, presencial, required, alerts: alerts.filter((a) => !isAcked(a)), accepted: alerts.filter(isAcked) };
}

// ---------------- cupo de la oficina ----------------

export interface OfficeFullAlert {
  kind: "oficina-llena";
  date: string;
  /** quiénes van presencial ese día */
  office: Person[];
  max: number;
}

/** Personas presenciales ese día. */
export const officeOn = (date: string, people: Person[], s: Schedule) => people.filter((p) => dayStatus(date, p, s).status === "office");

/** Alerta si ese día van más personas a la oficina que el máximo (max 0 = sin límite). */
export function checkOfficeFull(date: string, people: Person[], s: Schedule, max: number): { alert?: OfficeFullAlert; accepted: boolean } {
  if (max <= 0 || isWeekend(date) || s.holidaysByDate.has(date)) return { accepted: false };
  if (s.modeEffectiveFrom && date < s.modeEffectiveFrom) return { accepted: false };
  const office = officeOn(date, people, s);
  if (office.length <= max) return { accepted: false };
  return { alert: { kind: "oficina-llena", date, office, max }, accepted: s.acks.has(ackId("oficina-llena", "", date)) };
}
