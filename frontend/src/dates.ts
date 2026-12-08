// Todas las fechas se manejan como string "YYYY-MM-DD" para evitar problemas de zona horaria.

const pad = (n: number) => String(n).padStart(2, "0");

export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function fromISO(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export const todayISO = () => toISO(new Date());

export function addDays(s: string, n: number): string {
  const d = fromISO(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

/** Día de la semana estilo ISO: 1 = lunes ... 7 = domingo. */
export function isoWeekday(s: string): number {
  const wd = fromISO(s).getDay();
  return wd === 0 ? 7 : wd;
}

export const isWeekend = (s: string) => isoWeekday(s) >= 6;

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Días hábiles entre dos fechas (inclusive), sin fines de semana ni feriados. */
export function businessDays(from: string, to: string, holidays: Set<string>): number {
  return eachDay(from, to).filter((d) => !isWeekend(d) && !holidays.has(d)).length;
}

export const formatDate = (s: string) => {
  const [y, m, d] = s.split("-");
  return `${d}/${m}/${y}`;
};

export const WEEKDAYS = [
  { n: 1, short: "Lun", long: "Lunes" },
  { n: 2, short: "Mar", long: "Martes" },
  { n: 3, short: "Mié", long: "Miércoles" },
  { n: 4, short: "Jue", long: "Jueves" },
  { n: 5, short: "Vie", long: "Viernes" },
];

export const WEEKDAY_NAMES = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

export const MONTHS = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

/** Lunes de la semana de la fecha dada. */
export function mondayOf(s: string): string {
  return addDays(s, 1 - isoWeekday(s));
}
