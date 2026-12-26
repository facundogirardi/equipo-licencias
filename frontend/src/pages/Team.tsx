import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { ReadOnlyNotice } from "../components/UserMenu";
import { toast } from "../components/Toast";
import { workModeInfo, type AppData } from "../data";
import { WEEKDAYS } from "../dates";
import type { Person, User } from "../types";

export function TeamPage({ data }: { data: AppData }) {
  const { allPeople, leaves, reloadPeople, reloadLeaves, isAdmin } = data;
  // activas primero, después las desactivadas
  const people = [...allPeople].sort((a, b) => Number(a.inactive) - Number(b.inactive));
  const inactiveCount = allPeople.filter((p) => p.inactive).length;
  const [name, setName] = useState("");
  const [linkedUser, setLinkedUser] = useState("");
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const reloadUsers = useCallback(async () => {
    if (!isAdmin) return;
    try {
      setUsers(await api.listUsers());
    } catch {
      /* si no puede listar usuarios, no bloquea el equipo */
    }
  }, [isAdmin]);

  useEffect(() => {
    reloadUsers();
  }, [reloadUsers]);

  const userOfPerson = (personId: string) => users.find((u) => u.personId === personId);

  async function assignUser(personId: string, username: string) {
    try {
      // si otro usuario estaba vinculado a esta persona, lo desvinculamos
      const prev = userOfPerson(personId);
      if (prev && prev.username !== username) {
        await api.updateUser(prev.username, { name: prev.name, role: prev.role, personId: "", disabled: prev.disabled });
      }
      if (username) {
        const target = users.find((u) => u.username === username);
        if (target) {
          await api.updateUser(target.username, { name: target.name, role: target.role, personId, disabled: target.disabled });
        }
      }
      await reloadUsers();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const created = await api.createPerson({ name, email: "", homeOfficeDays: [], workMode: "estandar" });
      if (linkedUser && created?.id) {
        await assignUser(created.id, linkedUser);
      }
      await reloadPeople();
      setName("");
      setLinkedUser("");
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
      const prev = userOfPerson(p.id);
      if (prev) {
        await api.updateUser(prev.username, { name: prev.name, role: prev.role, personId: "", disabled: prev.disabled }).catch(() => {});
      }
      await api.deletePerson(p.id);
      await Promise.all([reloadPeople(), reloadLeaves(), reloadUsers()]);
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
      </div>

      {!isAdmin && <ReadOnlyNotice what="el equipo" />}
      {isAdmin && (
        <form className="card form-row" onSubmit={add}>
          <h2>Agregar persona</h2>
          <label className="grow">
            Nombre y apellido
            <input value={name} required maxLength={100} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Usuario vinculado (opcional)
            <select value={linkedUser} onChange={(e) => setLinkedUser(e.target.value)}>
              <option value="">— Sin vincular —</option>
              {users.map((u) => (
                <option key={u.username} value={u.username}>
                  {u.username} ({u.name})
                </option>
              ))}
            </select>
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
              {isAdmin && <th>Usuario vinculado</th>}
              <th className="num">Licencias</th>
              {isAdmin && <th />}
            </tr>
          </thead>
          <tbody>
            {people.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 5 : 3} className="muted center">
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
                  {isAdmin && <td />}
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
                  {isAdmin && (
                    <td>
                      <select
                        className="mode-select"
                        aria-label={`Usuario vinculado a ${p.name}`}
                        value={userOfPerson(p.id)?.username ?? ""}
                        onChange={(e) => assignUser(p.id, e.target.value)}
                      >
                        <option value="">— Sin vincular —</option>
                        {users.map((u) => (
                          <option key={u.username} value={u.username}>
                            {u.username} ({u.name})
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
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
