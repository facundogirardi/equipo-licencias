import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { genPassword } from "../components/Auth";
import type { Role, Settings, User } from "../types";

const ROLE_LABEL: Record<Role, string> = { admin: "Administrador", member: "Miembro" };

const fmt = (iso: string) => {
  const d = new Date(iso);
  return iso && d.getFullYear() > 1 ? d.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "—";
};

/** Alta y administración de usuarios. Solo la ven los administradores. */
export function UsersPage({
  me,
  settings,
  onSaveSettings,
}: {
  me: User;
  settings: Settings;
  onSaveSettings: (s: Settings) => Promise<void>;
}) {
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [form, setForm] = useState({ username: "", name: "", role: "member" as Role, password: genPassword() });
  const [saving, setSaving] = useState(false);
  // contraseña recién creada o reseteada, para mostrarla una sola vez
  const [shown, setShown] = useState<{ username: string; password: string } | null>(null);

  const reload = useCallback(async () => setUsers(await api.listUsers()), []);
  useEffect(() => {
    reload().catch((e) => setError(e.message));
  }, [reload]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const u = await api.createUser({ ...form, username: form.username.trim().toLowerCase() });
      setShown({ username: u.username, password: form.password });
      setForm({ username: "", name: "", role: "member", password: genPassword() });
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const reset = (u: User) => {
    if (!confirm(`¿Generar una contraseña temporal nueva para ${u.name}? Se cierran sus sesiones abiertas.`)) return;
    const pw = genPassword();
    act(async () => {
      await api.resetPassword(u.username, pw);
      setShown({ username: u.username, password: pw });
    });
  };

  const toggleMemberPasswordChange = async (checked: boolean) => {
    setSavingSettings(true);
    setError(null);
    try {
      await onSaveSettings({ ...settings, allowMemberPasswordChange: checked });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingSettings(false);
    }
  };

  const toggleDemoLogin = async (checked: boolean) => {
    setSavingSettings(true);
    setError(null);
    try {
      await onSaveSettings({ ...settings, allowDemoLogin: checked });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Usuarios</h1>
          <p className="muted">Quién puede entrar a la app y con qué permisos.</p>
        </div>
      </div>
      <p className="muted">
        No hay registro abierto: solo un administrador crea usuarios. Cada uno entra con una contraseña temporal y la cambia en el primer ingreso. Los <b>miembros</b> ven todo y modifican días por excepción; los <b>administradores</b> además gestionan las licencias, el equipo, el home office, los feriados y los usuarios.
      </p>

      <div className="card">
        <label className="check">
          <input
            type="checkbox"
            checked={!!settings.allowMemberPasswordChange}
            disabled={savingSettings}
            onChange={(e) => toggleMemberPasswordChange(e.target.checked)}
          />
          <span>Permitir que los miembros cambien su contraseña</span>
        </label>
        <p className="muted small">
          {settings.allowMemberPasswordChange
            ? "Los miembros ven el botón «Contraseña» en el encabezado y pueden cambiar su clave cuando quieran."
            : "Oculto para miembros. Solo pueden cambiarla al ingresar con una clave temporal o si un administrador resetea su contraseña."}
        </p>
        <hr style={{ margin: "12px 0", border: 0, borderTop: "1px solid var(--border, #e5e7eb)" }} />
        <label className="check">
          <input
            type="checkbox"
            checked={!!settings.allowDemoLogin}
            disabled={savingSettings}
            onChange={(e) => toggleDemoLogin(e.target.checked)}
          />
          <span>Permitir ingreso en modo demo (datos ficticios)</span>
        </label>
        <p className="muted small">
          {settings.allowDemoLogin
            ? "La pantalla de inicio muestra el botón «Entrar a la demo libre»."
            : "Deshabilitado: el botón de ingreso con datos ficticios está oculto y el usuario demo no puede iniciar sesión."}
        </p>
      </div>

      {shown && (
        <div className="card highlight">
          <b>Contraseña temporal de {shown.username}:</b> <code className="secret">{shown.password}</code>
          <p className="muted small">Pasásela por un canal privado. No se vuelve a mostrar; si se pierde, generá otra.</p>
          <button className="secondary" onClick={() => setShown(null)}>
            Listo
          </button>
        </div>
      )}

      <form className="card form-row" onSubmit={add}>
        <h2>Nuevo usuario</h2>
        <label>
          Usuario
          <input value={form.username} required minLength={2} maxLength={40} pattern="[a-zA-Z0-9._\-]+" title="Letras, números, punto, guion o guion bajo" onChange={(e) => setForm({ ...form, username: e.target.value })} />
        </label>
        <label className="grow">
          Nombre
          <input value={form.name} required maxLength={100} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          Rol
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            <option value="member">Miembro</option>
            <option value="admin">Administrador</option>
          </select>
        </label>
        <label>
          Contraseña temporal
          <input value={form.password} required minLength={10} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        <button type="submit" disabled={saving}>
          Crear
        </button>
      </form>

      {error && <div className="alert">⚠ {error}</div>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Usuario</th>
              <th>Nombre</th>
              <th>Rol</th>
              <th>Estado</th>
              <th>Último ingreso</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const self = u.username === me.username;
              return (
                <tr key={u.username}>
                  <td>
                    {u.username}
                    {self && <span className="muted"> (vos)</span>}
                  </td>
                  <td>{u.name}</td>
                  <td>
                    <select
                      value={u.role}
                      disabled={self}
                      onChange={(e) => act(() => api.updateUser(u.username, { name: u.name, role: e.target.value as Role, disabled: u.disabled }))}
                    >
                      {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {u.disabled ? <span className="pill pill-inamovible">Deshabilitado</span> : u.mustChange ? <span className="pill">Clave temporal</span> : <span className="pill pill-now">Activo</span>}
                  </td>
                  <td>{fmt(u.lastLogin)}</td>
                  <td className="actions">
                    {!self && (
                      <>
                        <button className="link" onClick={() => reset(u)}>
                          Resetear clave
                        </button>
                        <button className="link" onClick={() => act(() => api.updateUser(u.username, { name: u.name, role: u.role, disabled: !u.disabled }))}>
                          {u.disabled ? "Habilitar" : "Deshabilitar"}
                        </button>
                        <button
                          className="link danger"
                          onClick={() => confirm(`¿Borrar el usuario ${u.username}? Las licencias cargadas no se borran.`) && act(() => api.deleteUser(u.username))}
                        >
                          Borrar
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
