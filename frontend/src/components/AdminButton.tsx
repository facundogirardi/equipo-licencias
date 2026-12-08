import { useState, type FormEvent } from "react";
import { api } from "../api";
import type { AppData } from "../data";

/** Botón del encabezado para entrar o salir del modo administrador. */
export function AdminButton({ data }: { data: AppData }) {
  const { isAdmin, setIsAdmin } = data;
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function login(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      setIsAdmin(true);
      setOpen(false);
      setPassword("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api.logout().catch(() => {});
    setIsAdmin(false);
  }

  if (isAdmin) {
    return (
      <div className="admin-box">
        <span className="admin-badge">🔓 Administrador</span>
        <button className="topbar-btn" onClick={logout}>
          Salir
        </button>
      </div>
    );
  }

  return (
    <>
      <button className="topbar-btn" onClick={() => setOpen(true)} title="Solo el administrador puede modificar equipo, home office y feriados">
        🔒 Admin
      </button>
      {open && (
        <div className="modal-backdrop" onClick={() => setOpen(false)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={login}>
            <h2>Ingresar como administrador</h2>
            <p className="muted small">Necesario para modificar el equipo, los días de home office y los feriados extra.</p>
            <label>
              Contraseña
              <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            {error && <p className="error">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => setOpen(false)}>
                Cancelar
              </button>
              <button type="submit" disabled={busy}>
                {busy ? "Verificando…" : "Ingresar"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

/** Aviso para quien no es administrador. */
export function ReadOnlyNotice({ what }: { what: string }) {
  return <div className="readonly-notice">🔒 Solo el administrador puede modificar {what}. Podés verlo, pero no editarlo.</div>;
}
