import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../api";
import { DateInput } from "../components/DateInput";
import { toast } from "../components/Toast";
import { dayStatus, type AppData } from "../data";
import {
  addDays,
  businessDays,
  currentWorkMonday,
  eachDay,
  formatDate,
  isoWeekday,
  isoWeekNumber,
  isWeekend,
  mondayOf,
  MONTHS,
  todayISO,
  toISO,
  WEEKDAY_NAMES,
} from "../dates";
import { firstName, initials, leaveIcon, personColor } from "../people";
import type { Leave, LeaveInput, User } from "../types";

const emptyForm = (personId = "", unofficial = false): LeaveInput => ({
  personId,
  type: "Vacaciones",
  from: todayISO(),
  to: todayISO(),
  notes: "",
  unofficial,
});
const shortMonth = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3).toLowerCase();

function weekLabel(monday: string): string {
  const friday = addDays(monday, 4);
  const d = (iso: string) => Number(iso.slice(8));
  if (monday.slice(0, 7) === friday.slice(0, 7)) return `${d(monday)} – ${d(friday)} ${shortMonth(friday)} ${friday.slice(0, 4)}`;
  return `${d(monday)} ${shortMonth(monday)} – ${d(friday)} ${shortMonth(friday)} ${friday.slice(0, 4)}`;
}

export function LeavesPage({ data, currentUser }: { data: AppData; currentUser: User }) {
  const { people, allPeople, leaves, leaveTypes, holidaysByDate, teamHODays, schedule, ensureYears, personName, reloadLeaves, isAdmin } = data;
  const myPersonId = currentUser.personId || "";
  const defaultPersonId = myPersonId;
  const currentYear = new Date().getFullYear();
  const [form, setForm] = useState<LeaveInput>(() => emptyForm(isAdmin ? "" : defaultPersonId, !isAdmin));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filterPerson, setFilterPerson] = useState("");
  const [filterYear, setFilterYear] = useState(String(currentYear));
  const [filterMonth, setFilterMonth] = useState("");

  // vista rápida del equipo (semanal / mensual); en fin de semana arranca en la próxima semana laboral
  const today = todayISO();
  const defaultCursor = isWeekend(today) ? currentWorkMonday(today) : today;
  const [teamView, setTeamView] = useState<"semana" | "mes">("semana");
  const [cursor, setCursor] = useState(defaultCursor);
  const viewYear = Number(cursor.slice(0, 4));
  const viewMonth = Number(cursor.slice(5, 7)) - 1;
  const weekStart = mondayOf(cursor);
  const monthPrefix = toISO(new Date(viewYear, viewMonth, 1)).slice(0, 7);

  const canModify = (l: Leave) => isAdmin || !!l.unofficial;

  // necesitamos los feriados de todos los años que tocan las licencias y la vista del equipo
  useEffect(() => {
    const years = new Set<number>([Number(filterYear) || currentYear, viewYear]);
    for (const l of leaves) {
      years.add(Number(l.from.slice(0, 4)));
      years.add(Number(l.to.slice(0, 4)));
    }
    if (form.from) years.add(Number(form.from.slice(0, 4)));
    if (form.to) years.add(Number(form.to.slice(0, 4)));
    ensureYears(...[...years].filter((y) => y >= 2000 && y <= 2100));
  }, [leaves, filterYear, viewYear, form.from, form.to, ensureYears, currentYear]);

  const holidaySet = useMemo(() => new Set(holidaysByDate.keys()), [holidaysByDate]);
  const bd = (l: { from: string; to: string }) => (l.from && l.to && l.from <= l.to ? businessDays(l.from, l.to, holidaySet) : 0);

  // ---- alertas del formulario ----
  const nonWorking = (d: string) => {
    if (holidaysByDate.has(d)) return `es feriado (${holidaysByDate.get(d)![0].name})`;
    if (isWeekend(d)) return `es ${WEEKDAY_NAMES[isoWeekday(d)].toLowerCase()}`;
    return null;
  };
  const validRange = !!form.from && !!form.to && form.from <= form.to;
  const edgeProblems: string[] = [];
  if (validRange) {
    const f = nonWorking(form.from);
    if (f) edgeProblems.push(`La fecha "desde" (${formatDate(form.from)}) ${f}.`);
    const t = form.to !== form.from ? nonWorking(form.to) : null;
    if (t) edgeProblems.push(`La fecha "hasta" (${formatDate(form.to)}) ${t}.`);
  }
  const formWarnings = [...edgeProblems];
  if (validRange) {
    if (bd(form) === 0) formWarnings.push("La licencia no tiene ningún día hábil: no descuenta días.");
    const inner = eachDay(form.from, form.to).filter((d) => holidaysByDate.has(d) && !isWeekend(d) && d !== form.from && d !== form.to);
    if (inner.length > 0)
      formWarnings.push(
        `Incluye feriado(s) que no se descuentan: ${inner.map((d) => `${formatDate(d)} (${holidaysByDate.get(d)![0].name})`).join(", ")}.`,
      );
  }
  const overlappingLeaves = useMemo(() => {
    if (!validRange) return [];
    return leaves.filter((l) => l.id !== editingId && l.from <= form.to && l.to >= form.from);
  }, [leaves, editingId, validRange, form.from, form.to]);

  const years = useMemo(() => {
    const s = new Set<string>([String(currentYear)]);
    leaves.forEach((l) => s.add(l.from.slice(0, 4)));
    return [...s].sort().reverse();
  }, [leaves, currentYear]);

  const leaveTouchesMonth = (l: Leave, year: string, month: string) => {
    if (!month) return true;
    if (year) {
      const ym = `${year}-${month}`;
      return l.from.slice(0, 7) <= ym && l.to.slice(0, 7) >= ym;
    }
    const startY = Number(l.from.slice(0, 4));
    const startM = Number(l.from.slice(5, 7));
    const endY = Number(l.to.slice(0, 4));
    const endM = Number(l.to.slice(5, 7));
    const targetM = Number(month);
    for (let y = startY, m = startM; y < endY || (y === endY && m <= endM); ) {
      if (m === targetM) return true;
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
    return false;
  };

  const filtered = leaves.filter(
    (l) =>
      (!filterPerson || l.personId === filterPerson) &&
      (!filterYear || l.from.startsWith(filterYear) || l.to.startsWith(filterYear)) &&
      leaveTouchesMonth(l, filterYear, filterMonth),
  );

  const ids = useMemo(() => people.map((p) => p.id), [people]);
  const color = (personId: string) => personColor(personId, ids);

  const teamDays = useMemo(() => {
    if (teamView === "semana") return eachDay(weekStart, addDays(weekStart, 4));
    const first = toISO(new Date(viewYear, viewMonth, 1));
    const last = toISO(new Date(viewYear, viewMonth + 1, 0));
    return eachDay(mondayOf(first), addDays(mondayOf(last), 6)).filter((d) => !isWeekend(d));
  }, [teamView, weekStart, viewYear, viewMonth]);

  const moveCursor = (delta: number) => {
    if (teamView === "semana") setCursor(addDays(weekStart, delta * 7));
    else setCursor(toISO(new Date(viewYear, viewMonth + delta, 1)));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const personId = form.personId;
    if (!personId) return setError("Elegí una persona");
    if (!form.from || !form.to) return setError("Completá las fechas (DD/MM/AAAA)");
    if (edgeProblems.length > 0 && !confirm(`Atención:\n\n${formWarnings.join("\n")}\n\n¿Querés cargar la licencia igual?`)) return;
    if (form.to < form.from) return setError("La fecha 'hasta' no puede ser anterior a 'desde'");
    setSaving(true);
    try {
      const payload: LeaveInput = { ...form, personId, unofficial: isAdmin ? !!form.unofficial : true };
      if (editingId) await api.updateLeave(editingId, payload);
      else await api.createLeave(payload);
      await reloadLeaves();
      setForm(emptyForm(isAdmin ? personId : defaultPersonId, !isAdmin));
      setEditingId(null);
      toast(editingId ? "Licencia actualizada" : payload.unofficial ? "Licencia no confirmada/estimada cargada" : "Licencia cargada", "ok");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function startEdit(l: Leave) {
    setEditingId(l.id);
    setForm({ personId: l.personId, type: l.type, from: l.from, to: l.to, notes: l.notes, unofficial: !!l.unofficial });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function remove(l: Leave) {
    const kind = l.unofficial ? "licencia no confirmada/estimada" : "licencia";
    if (!confirm(`¿Eliminar la ${kind} de ${personName(l.personId)} (${formatDate(l.from)} – ${formatDate(l.to)})?`)) return;
    setBusyId(l.id);
    try {
      await api.deleteLeave(l.id);
      if (editingId === l.id) {
        setEditingId(null);
        setForm(emptyForm(isAdmin ? "" : defaultPersonId, !isAdmin));
      }
      await reloadLeaves();
      toast(l.unofficial ? "Licencia no confirmada/estimada eliminada" : "Licencia eliminada", "ok");
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusyId(null);
    }
  }

  function exportCSV() {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = [
      ["Persona", "Tipo", "Estado", "Desde", "Hasta", "Días hábiles", "Notas"].join(";"),
      ...filtered.map((l) =>
        [
          esc(personName(l.personId)),
          esc(l.type),
          l.unofficial ? "No confirmada/estimada" : "Oficial",
          formatDate(l.from),
          formatDate(l.to),
          bd(l),
          esc(l.notes),
        ].join(";"),
      ),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `licencias-${filterYear || "todas"}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const formPeople = allPeople.filter((p) => !p.inactive || p.id === form.personId);

  const showActions = isAdmin || filtered.some((l) => canModify(l));

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Licencias</h1>
          <p className="muted">
            {isAdmin
              ? "Vacaciones, enfermedad, estudio y demás ausencias del equipo (oficiales y no confirmadas/estimadas)."
              : "Consultá cómo viene el equipo y cargá licencias no confirmadas/estimadas para coordinar días y evitar superposiciones."}
          </p>
        </div>
      </div>

      {!isAdmin && (
        <div className="capacity-note">
          Las licencias que cargás acá son <strong>no confirmadas/estimadas</strong> y sirven para que el equipo se organice y no se choquen los días.
        </div>
      )}
      {isAdmin && people.length === 0 && (
        <p className="muted">Primero agregá personas en la pestaña <a href="#equipo">Equipo</a>.</p>
      )}
      {people.length > 0 && (
        <form className="card form-grid" onSubmit={submit}>
          <h2>
            {editingId
              ? isAdmin
                ? "Editar licencia"
                : "Editar licencia no confirmada/estimada"
              : isAdmin
                ? "Cargar licencia"
                : "Cargar licencia no confirmada/estimada"}
          </h2>
          <label>
            Persona
            <select
              value={form.personId}
              onChange={(e) => setForm({ ...form, personId: e.target.value })}
              required
            >
              <option value="">— Elegir —</option>
              {formPeople.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.inactive ? " (desactivada)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tipo
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {leaveTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Desde
            <DateInput
              value={form.from}
              required
              onChange={(v) => setForm((f) => ({ ...f, from: v, to: v && (!f.to || f.to < v) ? v : f.to }))}
            />
          </label>
          <label>
            Hasta
            <DateInput value={form.to} min={form.from} required onChange={(v) => setForm((f) => ({ ...f, to: v }))} />
          </label>
          <label className="span-2">
            Notas
            <input value={form.notes} maxLength={500} placeholder="Opcional" onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          {isAdmin && (
            <label className="checkbox-row span-all">
              <input
                type="checkbox"
                checked={!!form.unofficial}
                onChange={(e) => setForm({ ...form, unofficial: e.target.checked })}
              />
              <span>No confirmada/estimada (para coordinar días en el equipo)</span>
            </label>
          )}
          {formWarnings.length > 0 && (
            <div className={`leave-warning span-all${bd(form) === 0 ? " strong" : ""}`}>
              {formWarnings.map((w) => (
                <div key={w}>⚠ {w}</div>
              ))}
            </div>
          )}
          {overlappingLeaves.length > 0 && (
            <div className="leave-warning overlap span-all">
              <span aria-hidden="true">⚠</span>
              <ul className="overlap-list">
                {overlappingLeaves.slice(0, 6).map((l) => (
                  <li key={l.id}>
                    <strong>{personName(l.personId)}</strong>
                    {l.personId === form.personId ? " (misma persona)" : ""} — {l.type}
                    {l.unofficial ? " (no confirmada/estimada)" : ""}: {formatDate(l.from)} – {formatDate(l.to)}
                  </li>
                ))}
                {overlappingLeaves.length > 6 && <li>y {overlappingLeaves.length - 6} más…</li>}
              </ul>
            </div>
          )}
          <div className="form-footer span-all">
            <span className="muted">
              {bd(form)} día{bd(form) === 1 ? "" : "s"} hábil{bd(form) === 1 ? "" : "es"} (sin findes ni feriados)
            </span>
            {error && <span className="error">{error}</span>}
            <div className="spacer" />
            {editingId && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyForm(isAdmin ? "" : defaultPersonId, !isAdmin));
                }}
              >
                Cancelar
              </button>
            )}
            <button type="submit" disabled={saving}>
              {editingId ? "Guardar cambios" : isAdmin ? "Agregar" : "Cargar no confirmada/estimada"}
            </button>
          </div>
        </form>
      )}

      {/* ---------------- vista rápida del equipo y licencias ---------------- */}
      {people.length > 0 && (
        <div className="card team-overview">
          <div className="section-head" style={{ margin: "0 0 0.75rem" }}>
            <h2>
              Licencias del equipo{" "}
              {teamView === "semana" && <span className="week-num-pill">Sem. {isoWeekNumber(weekStart)}</span>}
              <span className="muted small" style={{ fontWeight: 500 }}>
                {teamView === "semana" ? weekLabel(weekStart) : `${MONTHS[viewMonth]} ${viewYear}`}
              </span>
            </h2>
            <div className="toolbar-actions">
              <div className="segmented small-seg" role="tablist" aria-label="Vista del equipo">
                <button type="button" role="tab" aria-selected={teamView === "semana"} className={teamView === "semana" ? "on" : ""} onClick={() => setTeamView("semana")}>
                  Semana
                </button>
                <button type="button" role="tab" aria-selected={teamView === "mes"} className={teamView === "mes" ? "on" : ""} onClick={() => setTeamView("mes")}>
                  Mes
                </button>
              </div>
              <button type="button" className="secondary small-btn" onClick={() => moveCursor(-1)} aria-label="Anterior">
                ‹
              </button>
              <button type="button" className="secondary small-btn" onClick={() => setCursor(defaultCursor)}>
                Hoy
              </button>
              <button type="button" className="secondary small-btn" onClick={() => moveCursor(1)} aria-label="Siguiente">
                ›
              </button>
            </div>
          </div>

          {teamView === "semana" ? (
            <div className="ov-week">
              {teamDays.map((date) => {
                const hol = holidaysByDate.get(date);
                const teamHO = teamHODays.get(date);
                const onLeave = people
                  .map((p) => ({ p, s: dayStatus(date, p, schedule) }))
                  .filter((x) => x.s.status === "leave");
                const office = people.filter((p) => dayStatus(date, p, schedule).status === "office");
                const ho = people.filter((p) => dayStatus(date, p, schedule).status === "homeoffice");
                return (
                  <div key={date} className={`ov-day${date === today ? " today" : ""}${hol ? " holiday" : ""}${teamHO && !hol ? " teamho" : ""}`}>
                    <div className="ov-day-head">
                      <span className="wk-wd">{WEEKDAY_NAMES[isoWeekday(date)].slice(0, 3)}</span>
                      <span className="ov-day-num">{Number(date.slice(8))}</span>
                      {date === today && <span className="wk-today-badge">Hoy</span>}
                    </div>
                    {hol ? (
                      <div className="holiday-ribbon wrap">{hol[0].name}</div>
                    ) : (
                      <>
                        {teamHO && <div className="teamho-ribbon wrap">🏠 {teamHO.name}</div>}
                        <div className="cal-counts">
                          <span className="mini-count mini-office">Ofi {office.length}</span>
                          <span className="mini-count mini-ho">HO {ho.length}</span>
                        </div>
                        {onLeave.length > 0 ? (
                          <ul className="ov-leaves">
                            {onLeave.map(({ p, s }) => (
                              <li key={p.id} className={[p.id === myPersonId && "is-me", s.leave!.unofficial && "unofficial"].filter(Boolean).join(" ") || undefined}>
                                <span className="avatar avatar-sm" style={{ background: color(p.id) }}>
                                  {initials(p.name)}
                                </span>
                                <span className="wk-name">{firstName(p.name)}</span>
                                {s.leave!.unofficial && <span className="unofficial-dot" title="No confirmada/estimada">?</span>}
                                <span className="wk-tag" title={`${s.leave!.type}${s.leave!.unofficial ? " (no confirmada/estimada)" : ""}`}>
                                  {leaveIcon(s.leave!.type)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="small muted">Sin licencias</span>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="ov-month">
              {["Lun", "Mar", "Mié", "Jue", "Vie"].map((d) => (
                <div key={d} className="cal-head">
                  {d}
                </div>
              ))}
              {teamDays.map((date) => {
                const inMonth = date.startsWith(monthPrefix);
                const hol = holidaysByDate.get(date);
                const teamHO = teamHODays.get(date);
                const onLeave = people
                  .map((p) => ({ p, s: dayStatus(date, p, schedule) }))
                  .filter((x) => x.s.status === "leave");
                const officeCount = hol ? 0 : people.filter((p) => dayStatus(date, p, schedule).status === "office").length;
                const hoCount = hol ? 0 : people.filter((p) => dayStatus(date, p, schedule).status === "homeoffice").length;
                return (
                  <div
                    key={date}
                    className={`ov-mcell${!inMonth ? " out" : ""}${date === today ? " today" : ""}${hol ? " holiday" : ""}${teamHO && !hol ? " teamho" : ""}`}
                  >
                    <div className="cal-day-top">
                      <span className="cal-day-left">
                        <strong className="ov-mnum">{Number(date.slice(8))}</strong>
                        {isoWeekday(date) === 1 && <span className="cal-week-num">S{isoWeekNumber(date)}</span>}
                      </span>
                      {!hol && (
                        <span className="cal-counts">
                          <span className="mini-count mini-office">O {officeCount}</span>
                          <span className="mini-count mini-ho">H {hoCount}</span>
                        </span>
                      )}
                    </div>
                    {hol && <div className="holiday-ribbon">{hol[0].name}</div>}
                    {!hol && teamHO && <div className="teamho-ribbon">{teamHO.name}</div>}
                    {onLeave.map(({ p, s }) => (
                      <div
                        key={p.id}
                        className={`leave-bar${p.id === myPersonId ? " is-me" : ""}${s.leave!.unofficial ? " unofficial" : ""}`}
                        style={{ background: color(p.id) }}
                        title={`${p.name}: ${s.leave!.type}${s.leave!.unofficial ? " (no confirmada/estimada)" : ""}`}
                      >
                        {leaveIcon(s.leave!.type)} {firstName(p.name)}
                        {s.leave!.unofficial ? " *" : ""}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="toolbar">
        <h2>Planilla</h2>
        <div className="toolbar-actions">
          <select value={filterPerson} onChange={(e) => setFilterPerson(e.target.value)}>
            <option value="">Todas las personas</option>
            {allPeople.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.inactive ? " (desactivada)" : ""}
              </option>
            ))}
          </select>
          <select value={filterYear} onChange={(e) => setFilterYear(e.target.value)}>
            <option value="">Todos los años</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          <select value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} aria-label="Filtrar por mes">
            <option value="">Todos los meses</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={String(i + 1).padStart(2, "0")}>
                {m}
              </option>
            ))}
          </select>
          {isAdmin && (
            <button className="secondary" onClick={exportCSV} disabled={filtered.length === 0}>
              Exportar CSV
            </button>
          )}
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Persona</th>
              <th>Tipo</th>
              <th>Desde</th>
              <th>Hasta</th>
              <th className="num">Días hábiles</th>
              <th>Notas</th>
              {showActions && <th />}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={showActions ? 7 : 6} className="muted center">
                  No hay licencias cargadas para este filtro.
                </td>
              </tr>
            )}
            {filtered.map((l) => (
              <tr key={l.id} className={editingId === l.id ? "editing" : l.personId === myPersonId ? "is-me-row" : ""}>
                <td>
                  {personName(l.personId)}
                  {l.personId === myPersonId && <span className="me-tag" style={{ marginLeft: "0.35rem" }}>Vos</span>}
                </td>
                <td>
                  <span className="pill">{l.type}</span>
                  {l.unofficial && (
                    <span
                      className="pill pill-unofficial"
                      style={{ marginLeft: "0.35rem" }}
                      title={l.createdBy ? `Cargada por ${l.createdBy} (no confirmada/estimada)` : "Licencia no confirmada/estimada"}
                    >
                      No confirmada/estimada
                    </span>
                  )}
                </td>
                <td>{formatDate(l.from)}</td>
                <td>{formatDate(l.to)}</td>
                <td className="num">{bd(l)}</td>
                <td className="notes">{l.notes}</td>
                {showActions && (
                  <td className="actions">
                    {canModify(l) && (
                      <>
                        <button className="link" disabled={busyId === l.id} onClick={() => startEdit(l)}>
                          Editar
                        </button>
                        <button className="link danger" disabled={busyId === l.id} onClick={() => remove(l)}>
                          Eliminar
                        </button>
                      </>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

    </section>
  );
}
