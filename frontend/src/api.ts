import type { Holiday, HOException, Leave, LeaveInput, Person, PersonInput } from "./types";

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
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
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const api = {
  me: () => request<{ admin: boolean }>("GET", "/api/me"),
  login: (password: string) => request<{ admin: boolean }>("POST", "/api/admin/login", { password }),
  logout: () => request<void>("POST", "/api/admin/logout"),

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
  createExtraHoliday: (date: string, name: string) =>
    request<Holiday>("POST", "/api/holidays/extra", { date, name }),
  deleteExtraHoliday: (id: string) => request<void>("DELETE", `/api/holidays/extra/${id}`),

  listHOExceptions: () => request<HOException[]>("GET", "/api/ho-exceptions"),
  saveHOException: (e: Omit<HOException, "id">) => request<HOException>("PUT", "/api/ho-exceptions", e),
  deleteHOException: (id: string) => request<void>("DELETE", `/api/ho-exceptions/${encodeURIComponent(id)}`),
};
