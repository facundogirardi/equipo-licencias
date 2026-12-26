import type { AlertAck, DayKind, Holiday, HOException, Leave, LeaveInput, Person, PersonInput, Role, Settings, User, UserInput } from "./types";

/** Se dispara cuando el servidor responde 401: la sesión venció o la cerraron. */
export const AUTH_LOST = "auth-lost";

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "X-Requested-With": "equipo-licencias" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(url, {
    method,
    headers,
    credentials: "same-origin",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      /* respuesta sin JSON */
    }
    if (res.status === 401 && !url.startsWith("/api/auth/")) window.dispatchEvent(new Event(AUTH_LOST));
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

type UserResp = { user: User | null };

export const api = {
  me: () => request<UserResp>("GET", "/api/me"),
  login: (username: string, password: string, remember: boolean) =>
    request<UserResp>("POST", "/api/auth/login", { username, password, remember }),
  logout: () => request<void>("POST", "/api/auth/logout"),
  changePassword: (current: string, next: string) =>
    request<UserResp>("POST", "/api/auth/password", { current, new: next }),

  listUsers: () => request<User[]>("GET", "/api/users"),
  createUser: (u: UserInput) => request<User>("POST", "/api/users", u),
  updateUser: (username: string, u: { name: string; role: Role; personId?: string; disabled: boolean }) =>
    request<User>("PUT", `/api/users/${encodeURIComponent(username)}`, u),
  resetPassword: (username: string, password: string) =>
    request<User>("POST", `/api/users/${encodeURIComponent(username)}/password`, { password }),
  deleteUser: (username: string) => request<void>("DELETE", `/api/users/${encodeURIComponent(username)}`),

  listPeople: () => request<Person[]>("GET", "/api/people"),
  createPerson: (p: PersonInput) => request<Person>("POST", "/api/people", p),
  updatePerson: (id: string, p: PersonInput) => request<Person>("PUT", `/api/people/${id}`, p),
  deletePerson: (id: string) => request<void>("DELETE", `/api/people/${id}`),

  leaveTypes: () => request<string[]>("GET", "/api/leave-types"),
  listLeaves: () => request<Leave[]>("GET", "/api/leaves"),
  createLeave: (l: LeaveInput) => request<Leave>("POST", "/api/leaves", l),
  updateLeave: (id: string, l: LeaveInput) => request<Leave>("PUT", `/api/leaves/${id}`, l),
  deleteLeave: (id: string) => request<void>("DELETE", `/api/leaves/${id}`),

  listHolidays: (year: number) => request<Holiday[]>("GET", `/api/holidays?year=${year}`),
  createExtraHoliday: (date: string, name: string, kind: DayKind = "feriado") =>
    request<Holiday>("POST", "/api/holidays/extra", { date, name, kind }),
  deleteExtraHoliday: (id: string) => request<void>("DELETE", `/api/holidays/extra/${id}`),

  getSettings: () => request<Settings>("GET", "/api/settings"),
  saveSettings: (s: Settings) => request<Settings>("PUT", "/api/settings", s),

  listAlertAcks: () => request<AlertAck[]>("GET", "/api/alert-acks"),
  saveAlertAck: (a: Omit<AlertAck, "id">) => request<AlertAck>("PUT", "/api/alert-acks", a),
  deleteAlertAck: (id: string) => request<void>("DELETE", `/api/alert-acks/${encodeURIComponent(id)}`),

  listHOExceptions: () => request<HOException[]>("GET", "/api/ho-exceptions"),
  saveHOException: (e: Omit<HOException, "id">) => request<HOException>("PUT", "/api/ho-exceptions", e),
  saveHOExceptionRange: (r: { personId: string; from: string; to: string; homeOffice: boolean; note: string }) =>
    request<HOException[]>("POST", "/api/ho-exceptions/range", r),
  deleteHOException: (id: string) => request<void>("DELETE", `/api/ho-exceptions/${encodeURIComponent(id)}`),
};
