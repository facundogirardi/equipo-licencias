import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../api";
import { ReadOnlyNotice } from "../components/UserMenu";
import { toast } from "../components/Toast";
import { downloadLeavesCSV } from "../csv";
import { workModeInfo, type AppData } from "../data";
import { WEEKDAYS, formatDate } from "../dates";
import type { Person } from "../types";

export function TeamPage({ data }: { data: AppData }) {
  const { allPeople, leaves, holidaysByDate, ensureYears, personName, settings, reloadPeople, reloadLeaves, isAdmin } = data;
  const activePeople = allPeople.filter((p) => !p.inactive);
  const { maxOffice } = settings;

  useEffect(() => {
    const years = new Set<number>();
    for (const l of leaves) {
      years.add(Number(l.from.slice(0, 4)));
      years.add(Number(l.to.slice(0, 4)));
    }
    const valid = [...years].filter((y) => y >= 2000 && y <= 2100);
    if (valid.length > 0) ensureYears(...valid);
  }, [leaves, ensureYears]);

  const holidaySet = useMemo(() => new Set(holidaysByDate.keys()), [holidaysByDate]);
  // activas primero, después las desactivadas
  const people = [...allPeople].sort((a, b) => Number(a.inactive) - Number(b.inactive));
  const inactiveCount = allPeople.filter((p) => p.inactive).length;
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await api.createPerson({ name, email: "", homeOfficeDays: [], workMode: "estandar" });
      await reloadPeople();
      setName("");
      toast("Persona agregada", "ok");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function saveEdit(p: Person) {
    if (!editing) return;
    try {
      await api.updatePerson(p.id, { name: editing.name, email: p.email, homeOfficeDays: p.homeOfficeDays, workMode: p.workMode, inactive: p.inactive });
      await reloadPeople();
      setEditing(null);
      toast("Persona actualizada", "ok");
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  async function setActive(p: Person, active: boolean) {
    if (
      !active &&
      !confirm(
        `¿Desactivar a ${p.name}?\nDeja de aparecer en el calendario, home office y alertas. Sus licencias quedan guardadas y se puede reactivar cuando quieras.`,
      )
    )
      return;
    try {
      await api.updatePerson(p.id, { name: p.name, email: p.email, homeOfficeDays: p.homeOfficeDays, workMode: p.workMode, inactive: !active });
      await reloadPeople();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  async function remove(p: Person) {
    const n = leaves.filter((l) => l.personId === p.id).length;
    const extra = n > 0 ? `\nTambién se borrarán sus ${n} licencia(s) cargada(s).` : "";
    if (!confirm(`¿Quitar a ${p.name} del equipo?${extra}`)) return;
    try {
      await api.deletePerson(p.id);
      await Promise.all([reloadPeople(), reloadLeaves()]);
      toast("Persona quitada", "ok");
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Equipo</h1>
          <p className="muted">
            Las personas del equipo. Los días presenciales y la modalidad se configuran en{" "}
            <a href="#homeoffice">Home Office</a>.
            {inactiveCount > 0 && ` ${inactiveCount} desactivada${inactiveCount === 1 ? "" : "s"}.`}
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            className="secondary"
            onClick={() => downloadLeavesCSV(leaves, personName, holidaySet, "licencias-equipo.csv")}
            disabled={leaves.length === 0}
          >
            Descargar CSV licencias
          </button>
        )}
      </div>

      {!isAdmin && <ReadOnlyNotice what="el equipo" />}
      {settings.modeEffectiveFrom && (
        <div className="effective-banner">
          <span className="effective-banner-icon" aria-hidden="true">📅</span>
          <span>
            La modalidad presencial / home office definida rige desde el <strong>{formatDate(settings.modeEffectiveFrom)}</strong>.
          </span>
        </div>
      )}
      {maxOffice > 0 && activePeople.length > 0 && (
        <p className="muted small hint">
          <strong>Lugares libres habituales por día (oficina máx. {maxOffice}):</strong>{" "}
          {WEEKDAYS.map((w) => {
            const occ = activePeople.filter((p) => p.workMode !== "remoto" && !p.homeOfficeDays.includes(w.n)).length;
            const free = Math.max(0, maxOffice - occ);
            return `${w.short}: ${free === 0 ? "0 (lleno)" : `${free} ${free === 1 ? "libre" : "libres"}`}`;
          }).join(" · ")}
        </p>
      )}
      {isAdmin && (
        <form className="card form-row" onSubmit={add}>
          <h2>Agregar persona</h2>
          <label className="grow">
            Nombre y apellido
            <input value={name} required maxLength={100} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" disabled={saving}>
            Agregar
          </button>
          {error && <span className="error">{error}</span>}
        </form>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Días presenciales</th>
              <th className="num">Licencias</th>
              {isAdmin && <th />}
            </tr>
          </thead>
          <tbody>
            {people.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 4 : 3} className="muted center">
                  Todavía no hay nadie en el equipo.
                </td>
              </tr>
            )}
            {people.map((p) =>
              editing?.id === p.id ? (
                <tr key={p.id} className="editing">
                  <td>
                    <input
                      value={editing.name}
                      autoFocus
                      maxLength={100}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      onKeyDown={(e) => e.key === "Enter" && saveEdit(p)}
                    />
                  </td>
                  <td />
                  <td />
                  <td className="actions">
                    <button className="link" onClick={() => saveEdit(p)}>
                      Guardar
                    </button>
                    <button className="link" onClick={() => setEditing(null)}>
                      Cancelar
                    </button>
                  </td>
                </tr>
              ) : (
                <tr key={p.id} className={p.inactive ? "inactive-row" : undefined}>
                  <td>
                    {p.name} {p.inactive && <span className="pill pill-inactive">Desactivada</span>}
                  </td>
                  <td>
                    {p.workMode === "remoto" ? (
                      <span className="pill pill-mode-remoto">100% home office</span>
                    ) : (
                      (() => {
                        const officeDays = WEEKDAYS.filter((w) => !p.homeOfficeDays.includes(w.n));
                        return officeDays.length === 0 ? (
                          <span className="muted">Ninguno (home)</span>
                        ) : (
                          officeDays.map((w) => (
                            <span key={w.n} className="pill pill-office">
                              {w.short}
                            </span>
                          ))
                        );
                      })()
                    )}
                    {p.workMode === "un-dia" && <span className="pill pill-mode-un-dia">{workModeInfo(p).short}</span>}
                  </td>
                  <td className="num">{leaves.filter((l) => l.personId === p.id).length}</td>
                  {isAdmin && (
                    <td className="actions">
                      <button className="link" onClick={() => setEditing({ id: p.id, name: p.name })}>
                        Editar
                      </button>
                      {p.inactive ? (
                        <button className="link" onClick={() => setActive(p, true)}>
                          Reactivar
                        </button>
                      ) : (
                        <button className="link warn" onClick={() => setActive(p, false)}>
                          Desactivar
                        </button>
                      )}
                      <button className="link danger" onClick={() => remove(p)}>
                        Quitar
                      </button>
                    </td>
                  )}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
