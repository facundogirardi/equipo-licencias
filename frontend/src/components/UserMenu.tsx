import { useState } from "react";
import { api } from "../api";
import type { User } from "../types";
import { initials } from "../people";
import { ChangePasswordForm } from "./Auth";
import { IconKey, IconLock, IconLogout } from "./Icons";

/** Usuario actual en el encabezado, con cambio de contraseña y salida. */
export function UserMenu({
  user,
  canChangePassword,
  onUser,
  onLogout,
}: {
  user: User;
  canChangePassword: boolean;
  onUser: (u: User) => void;
  onLogout: () => void;
}) {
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
      {canChangePassword && (
        <button className="topbar-btn" onClick={() => setChanging(true)} title="Cambiar contraseña" aria-label="Cambiar contraseña">
          <IconKey width={15} height={15} />
          <span className="btn-label">Contraseña</span>
        </button>
      )}
      <button className="topbar-btn" onClick={logout} title="Salir" aria-label="Salir">
        <IconLogout width={15} height={15} />
        <span className="btn-label">Salir</span>
      </button>
      {canChangePassword && changing && (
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
  return (
    <div className="readonly-notice">
      <IconLock width={15} height={15} />
      <span>Solo un administrador puede modificar {what}. Podés verlo, pero no editarlo.</span>
    </div>
  );
}
