import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../api";
import { DateInput } from "../components/DateInput";
import type { AppData } from "../data";
import { businessDays, eachDay, formatDate, isoWeekday, isWeekend, todayISO, WEEKDAY_NAMES } from "../dates";
import type { Leave, LeaveInput, LeaveStatus, User } from "../types";

const emptyForm = (personId = ""): LeaveInput => ({ personId, type: "Vacaciones", from: todayISO(), to: todayISO(), notes: "" });

export function LeavesPage({ data, currentUser }: { data: AppData; currentUser: User }) {
  const { people, allPeople, leaves, leaveTypes, holidaysByDate, ensureYears, personName, reloadLeaves, isAdmin } = data;
  const myPersonId = currentUser.personId || "";
  const defaultPersonId = isAdmin ? "" : myPersonId;
  const currentYear = new Date().getFullYear();
  const [form, setForm] = useState<LeaveInput>(() => emptyForm(defaultPersonId));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filterPerson, setFilterPerson] = useState("");
  const [filterYear, setFilterYear] = useState(String(currentYear));

  // si cambia el usuario vinculado, mantener el formulario sincronizado para miembros
  useEffect(() => {
    if (!isAdmin && !editingId) {
      setForm((f) => (f.personId === myPersonId ? f : { ...f, personId: myPersonId }));
    }
  }, [isAdmin, myPersonId, editingId]);

  const canModify = (l: Leave) => isAdmin || (!!myPersonId && l.personId === myPersonId && l.status === "pendiente");
  const pendingLeaves = useMemo(() => leaves.filter((l) => l.status === "pendiente"), [leaves]);

  // necesitamos los feriados de todos los años que tocan las licencias para contar días hábiles
  useEffect(() => {
    const years = new Set<number>([Number(filterYear) || currentYear]);
    for (const l of leaves) {
      years.add(Number(l.from.slice(0, 4)));
      years.add(Number(l.to.slice(0, 4)));
    }
    if (form.from) years.add(Number(form.from.slice(0, 4)));
    if (form.to) years.add(Number(form.to.slice(0, 4)));
    ensureYears(...[...years].filter((y) => y >= 2000 && y <= 2100));
  }, [leaves, filterYear, form.from, form.to, ensureYears, currentYear]);

  const holidaySet = useMemo(() => new Set(holidaysByDate.keys()), [holidaysByDate]);
  const bd = (l: { from: string; to: string }) => (l.from && l.to && l.from <= l.to ? businessDays(l.from, l.to, holidaySet) : 0);

  // ---- alertas del formulario: licencia que empieza/termina en día no hábil o incluye feriados ----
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

  const years = useMemo(() => {
    const s = new Set<string>([String(currentYear)]);
    leaves.forEach((l) => s.add(l.from.slice(0, 4)));
    return [...s].sort().reverse();
  }, [leaves, currentYear]);

  const filtered = leaves.filter(
    (l) =>
      (!filterPerson || l.personId === filterPerson) &&
      (!filterYear || l.from.startsWith(filterYear) || l.to.startsWith(filterYear)),
  );

  // Resumen: días hábiles aprobados por persona y tipo dentro del año filtrado
  const summary = useMemo(() => {
    if (!filterYear) return [];
    const rows = new Map<string, Map<string, number>>();
    for (const l of leaves) {
      if (l.status === "pendiente") continue;
      const days = eachDay(l.from, l.to).filter((d) => d.startsWith(filterYear));
      if (days.length === 0) continue;
      const n = businessDays(days[0], days[days.length - 1], holidaySet);
      const byType = rows.get(l.personId) ?? new Map<string, number>();
      byType.set(l.type, (byType.get(l.type) ?? 0) + n);
      rows.set(l.personId, byType);
    }
    return [...rows.entries()]
      .map(([pid, byType]) => ({ name: personName(pid), byType }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [leaves, filterYear, holidaySet, personName]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const personId = isAdmin ? form.personId : myPersonId;
    if (!personId) return setError("Elegí una persona");
    if (!form.from || !form.to) return setError("Completá las fechas (DD/MM/AAAA)");
    if (edgeProblems.length > 0 && !confirm(`Atención:\n\n${formWarnings.join("\n")}\n\n¿Querés cargar la licencia igual?`)) return;
    if (form.to < form.from) return setError("La fecha 'hasta' no puede ser anterior a 'desde'");
    setSaving(true);
    try {
      const payload = { ...form, personId };
      if (editingId) await api.updateLeave(editingId, payload);
      else await api.createLeave(payload);
      await reloadLeaves();
      setForm(emptyForm(isAdmin ? personId : myPersonId));
      setEditingId(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function startEdit(l: Leave) {
    setEditingId(l.id);
    setForm({ personId: l.personId, type: l.type, from: l.from, to: l.to, notes: l.notes });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function remove(l: Leave) {
    if (!confirm(`¿Eliminar la licencia de ${personName(l.personId)} (${formatDate(l.from)} – ${formatDate(l.to)})?`)) return;
    setBusyId(l.id);
    try {
      await api.deleteLeave(l.id);
      if (editingId === l.id) {
        setEditingId(null);
        setForm(emptyForm(defaultPersonId));
      }
      await reloadLeaves();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function changeStatus(l: Leave, status: LeaveStatus) {
    setBusyId(l.id);
    try {
      await api.setLeaveStatus(l.id, status);
      await reloadLeaves();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  function exportCSV() {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = [
      ["Persona", "Tipo", "Desde", "Hasta", "Días hábiles", "Estado", "Notas"].join(";"),
      ...filtered.map((l) =>
        [esc(personName(l.personId)), esc(l.type), formatDate(l.from), formatDate(l.to), bd(l), l.status, esc(l.notes)].join(";"),
      ),
    ];
    // BOM para que Excel abra bien los acentos
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `licencias-${filterYear || "todas"}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const formPeople = isAdmin
    ? allPeople.filter((p) => !p.inactive || p.id === form.personId)
    : allPeople.filter((p) => p.id === myPersonId);

  const showActions = isAdmin || filtered.some((l) => canModify(l));

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Licencias</h1>
          <p className="muted">
            {isAdmin
              ? "Vacaciones, enfermedad, estudio y demás ausencias del equipo. Solo las aprobadas aparecen en el calendario."
              : "Cargá tus licencias. Quedan pendientes hasta que un administrador las apruebe."}
          </p>
        </div>
      </div>

      {isAdmin && pendingLeaves.length > 0 && (
        <div className="capacity-note">
          <strong>{pendingLeaves.length}</strong> solicitud{pendingLeaves.length === 1 ? "" : "es"} de licencia pendiente
          {pendingLeaves.length === 1 ? "" : "s"} de aprobación. Usá el botón <strong>Aprobar</strong> en la planilla para que aparezcan en el calendario.
        </div>
      )}

      {people.length === 0 ? (
        <p className="muted">Primero agregá personas en la pestaña <a href="#equipo">Equipo</a>.</p>
      ) : !isAdmin && !myPersonId ? (
        <div className="readonly-notice">
          Tu usuario todavía no está vinculado a ninguna persona del equipo. Pedile a un administrador que lo vincule en <strong>Equipo</strong> para poder cargar tus licencias.
        </div>
      ) : (
        <form className="card form-grid" onSubmit={submit}>
          <h2>{editingId ? "Editar licencia" : isAdmin ? "Cargar licencia" : "Solicitar licencia"}</h2>
          <label>
            Persona
            <select
              value={isAdmin ? form.personId : myPersonId}
              disabled={!isAdmin}
              onChange={(e) => setForm({ ...form, personId: e.target.value })}
              required
            >
              {isAdmin && <option value="">— Elegir —</option>}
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
          {formWarnings.length > 0 && (
            <div className={`leave-warning span-all${bd(form) === 0 ? " strong" : ""}`}>
              {formWarnings.map((w) => (
                <div key={w}>⚠ {w}</div>
              ))}
            </div>
          )}
          <div className="form-footer span-all">
            <span className="muted">
              {bd(form)} día{bd(form) === 1 ? "" : "s"} hábil{bd(form) === 1 ? "" : "es"} (sin findes ni feriados)
              {!isAdmin && !editingId && " · queda pendiente de aprobación"}
            </span>
            {error && <span className="error">{error}</span>}
            <div className="spacer" />
            {editingId && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyForm(defaultPersonId));
                }}
              >
                Cancelar
              </button>
            )}
            <button type="submit" disabled={saving}>
              {editingId ? "Guardar cambios" : isAdmin ? "Agregar" : "Enviar solicitud"}
            </button>
          </div>
        </form>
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
              <th>Estado</th>
              <th>Notas</th>
              {showActions && <th />}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={showActions ? 8 : 7} className="muted center">
                  No hay licencias cargadas para este filtro.
                </td>
              </tr>
            )}
            {filtered.map((l) => (
              <tr key={l.id} className={editingId === l.id ? "editing" : l.status === "pendiente" ? "pending-row" : ""}>
                <td>{personName(l.personId)}</td>
                <td>
                  <span className="pill">{l.type}</span>
                </td>
                <td>{formatDate(l.from)}</td>
                <td>{formatDate(l.to)}</td>
                <td className="num">{bd(l)}</td>
                <td>
                  {l.status === "pendiente" ? (
                    <span className="pill pill-pending">Pendiente</span>
                  ) : (
                    <span className="pill pill-approved">Aprobada</span>
                  )}
                </td>
                <td className="notes">{l.notes}</td>
                {showActions && (
                  <td className="actions">
                    {isAdmin && l.status === "pendiente" && (
                      <button className="small-btn accept-btn" disabled={busyId === l.id} onClick={() => changeStatus(l, "aprobada")}>
                        ✓ Aprobar
                      </button>
                    )}
                    {isAdmin && l.status === "aprobada" && (
                      <button className="link warn" disabled={busyId === l.id} onClick={() => changeStatus(l, "pendiente")}>
                        Pasar a pendiente
                      </button>
                    )}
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

      {summary.length > 0 && (
        <>
          <h2>Resumen {filterYear} (días hábiles aprobados)</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Persona</th>
                  {leaveTypes.map((t) => (
                    <th key={t} className="num">
                      {t}
                    </th>
                  ))}
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((r) => (
                  <tr key={r.name}>
                    <td>{r.name}</td>
                    {leaveTypes.map((t) => (
                      <td key={t} className="num">
                        {r.byType.get(t) || ""}
                      </td>
                    ))}
                    <td className="num strong">{[...r.byType.values()].reduce((a, b) => a + b, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
