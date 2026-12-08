import { useState } from "react";
import { api } from "../api";
import type { User } from "../types";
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
      <span className="admin-badge" title={user.username}>
        {user.role === "admin" ? "🔓 " : "👤 "}
        {user.name}
      </span>
      <button className="topbar-btn" onClick={() => setChanging(true)}>
        Contraseña
      </button>
      <button className="topbar-btn" onClick={logout}>
        Salir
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
