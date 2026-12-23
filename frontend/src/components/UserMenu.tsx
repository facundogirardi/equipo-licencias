import { useState } from "react";
import { api } from "../api";
import type { User } from "../types";
import { initials } from "../people";
import { ChangePasswordForm } from "./Auth";

/** Usuario actual en el encabezado, con cambio de contraseña y salida. */
export function UserMenu({ user, onUser, onLogout }: { user: User; onUser: (u: User) => void; onLogout: () => void }) {
  const [changing, setChanging] = useState(false);

  async function logout() {
    await api.logout().catch(() => {});
    onLogout();
  }

  return (
    <div className="admin-box">
      <span className="admin-badge" title={`${user.username} · ${user.role === "admin" ? "administrador" : "miembro"}`}>
        <span className="me-avatar">{initials(user.name || user.username)}</span>
        <span className="me-name">{user.name}</span>
      </span>
      <button className="topbar-btn" onClick={() => setChanging(true)} title="Cambiar contraseña" aria-label="Cambiar contraseña">
        🔑<span className="btn-label"> Contraseña</span>
      </button>
      <button className="topbar-btn" onClick={logout} title="Salir" aria-label="Salir">
        🚪<span className="btn-label"> Salir</span>
      </button>
      {changing && (
        <div className="modal-backdrop" onClick={() => setChanging(false)}>
          <ChangePasswordForm
            onCancel={() => setChanging(false)}
            onDone={(u) => {
              onUser(u);
              setChanging(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

/** Aviso para quien no es administrador. */
export function ReadOnlyNotice({ what }: { what: string }) {
  return <div className="readonly-notice">🔒 Solo un administrador puede modificar {what}. Podés verlo, pero no editarlo.</div>;
}
