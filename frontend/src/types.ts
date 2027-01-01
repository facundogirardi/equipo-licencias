export interface Person {
  id: string;
  name: string;
  email: string;
  /** 1 = lunes ... 5 = viernes */
  homeOfficeDays: number[];
  workMode: WorkMode;
  /** desactivada: no aparece en calendario, home office ni alertas (sus licencias quedan) */
  inactive: boolean;
  createdAt: string;
}

/** estandar: mínimo 2 días presenciales · un-dia: viene 1 día · remoto: 100% home office */
export type WorkMode = "estandar" | "un-dia" | "remoto";

export const WORK_MODES: { id: WorkMode; label: string; short: string; minPresencial: number }[] = [
  { id: "estandar", label: "Estándar (mín. 2 días presenciales)", short: "Estándar", minPresencial: 2 },
  { id: "un-dia", label: "Viene 1 día a la semana", short: "1 día presencial", minPresencial: 1 },
  { id: "remoto", label: "100% home office", short: "100% home", minPresencial: 0 },
];

export interface Leave {
  id: string;
  personId: string;
  type: string;
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  notes: string;
  /** true = licencia no confirmada/estimada cargada para coordinar días en el equipo */
  unofficial?: boolean;
  createdBy?: string;
  createdAt?: string;
}

export interface Holiday {
  id?: string;
  date: string;
  name: string;
  /** homeoffice = día hábil de home office para todo el equipo (no es feriado) */
  type: "inamovible" | "trasladable" | "puente" | "extra" | "homeoffice" | string;
  source: "nacional" | "extra";
}

export type LeaveInput = Omit<Leave, "id" | "createdAt" | "createdBy">;
export type PersonInput = Pick<Person, "name" | "email" | "homeOfficeDays" | "workMode"> & { inactive?: boolean };

export type DayKind = "feriado" | "homeoffice";

export interface Settings {
  /** cuántas semanas hacia adelante se revisan las alertas de home office */
  alertWeeks: number;
  /** máximo de personas presenciales por día antes de avisar; 0 = sin límite */
  maxOffice: number;
  /** si los miembros pueden cambiar su propia contraseña (cuando no es temporal) */
  allowMemberPasswordChange: boolean;
  /** si el ingreso con datos ficticios (usuario demo) está habilitado por el administrador */
  allowDemoLogin?: boolean;
  /** fecha (YYYY-MM-DD) desde la cual rige la modalidad presencial / home office definida; vacío = rige siempre */
  modeEffectiveFrom?: string;
}

export type AlertKind = "pocos-presenciales" | "oficina-llena";

/** Alerta aceptada ("permitir"). date = lunes de la semana, o el día en "oficina-llena". */
export interface AlertAck {
  id: string;
  kind: AlertKind;
  personId: string;
  date: string;
  note: string;
}

/** Cambio puntual de home office para una fecha (pisa el patrón semanal). id = personId_fecha */
export interface HOException {
  id: string;
  personId: string;
  date: string;
  homeOffice: boolean;
  note: string;
  updatedBy?: string;
}

export type Role = "admin" | "member";

export interface User {
  username: string;
  name: string;
  role: Role;
  personId: string;
  mustChange: boolean;
  disabled: boolean;
  createdAt: string;
  lastLogin: string;
}

export interface UserInput {
  username: string;
  name: string;
  role: Role;
  personId?: string;
  password: string;
}
