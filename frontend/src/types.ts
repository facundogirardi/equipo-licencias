export interface Person {
  id: string;
  name: string;
  email: string;
  /** 1 = lunes ... 5 = viernes */
  homeOfficeDays: number[];
  createdAt: string;
}

export interface Leave {
  id: string;
  personId: string;
  type: string;
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  notes: string;
  createdAt?: string;
}

export interface Holiday {
  id?: string;
  date: string;
  name: string;
  type: "inamovible" | "trasladable" | "puente" | "extra" | string;
  source: "nacional" | "extra";
}

export type LeaveInput = Omit<Leave, "id" | "createdAt">;
export type PersonInput = Pick<Person, "name" | "email" | "homeOfficeDays">;

/** Cambio puntual de home office para una fecha (pisa el patrón semanal). id = personId_fecha */
export interface HOException {
  id: string;
  personId: string;
  date: string;
  homeOffice: boolean;
  note: string;
}

export type Role = "admin" | "member";

export interface User {
  username: string;
  name: string;
  role: Role;
  mustChange: boolean;
  disabled: boolean;
  createdAt: string;
  lastLogin: string;
}

export interface UserInput {
  username: string;
  name: string;
  role: Role;
  password: string;
}
