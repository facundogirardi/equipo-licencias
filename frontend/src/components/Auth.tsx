import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import type { User } from "../types";
import { IconCalendar } from "./Icons";

// Solo se guarda el usuario; la contraseña la guarda el navegador si la persona acepta.
const SAVED_USER = "equipo:usuario";

/** Pantalla de ingreso: nada de la app se ve ni se pide al servidor sin sesión. */
export function LoginPage({ onLogin }: { onLogin: (u: User) => void }) {
  const saved = localStorage.getItem(SAVED_USER) ?? "";
  const [username, setUsername] = useState(saved);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(saved !== "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    fetch("/api/me").then((r) => r.json()).then((d) => setDemo(!!d?.demo)).catch(() => {});
  }, []);

  async function loginDemo() {
    setBusy(true);
    setError(null);
    try {
      const { user } = await api.login("demo", "Invitado-2026-Libre!", false);
      if (user) onLogin(user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user } = await api.login(username.trim(), password, remember);
      if (remember) localStorage.setItem(SAVED_USER, username.trim());
      else localStorage.removeItem(SAVED_USER);
      if (user) onLogin(user);
    } catch (err) {
      setError((err as Error).message);
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <form className="card auth-card" onSubmit={submit} method="post" action="/api/auth/login">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true">
            <IconCalendar width={16} height={16} strokeWidth={2.2} />
          </span>
          <span>Equipo · Licencias y Home Office</span>
        </div>
        <div>
          <h1>Ingresar</h1>
          <p className="muted small">Usá tu usuario del equipo para ver el calendario y cargar licencias.</p>
        </div>
        <label>
          Usuario
          <input
            id="username"
            name="username"
            autoFocus={!saved}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="tu.usuario"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </label>
        <label>
          Contraseña
          <input
            id="password"
            name="password"
            type="password"
            autoFocus={!!saved}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Recordarme en este dispositivo (30 días)
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? "Verificando…" : "Ingresar"}
        </button>
        {demo && (
          <button type="button" onClick={loginDemo} disabled={busy}>
            Entrar a la demo libre (datos ficticios)
          </button>
        )}
        <p className="muted small auth-hint">
          No marques "Recordarme" en una computadora compartida. ¿No tenés usuario o te olvidaste la clave? Pedíselo a un administrador.
        </p>
      </form>
    </div>
  );
}

/** Formulario de cambio de contraseña: obligatorio con una clave temporal, opcional desde el menú. */
export function ChangePasswordForm({ forced, onDone, onCancel }: { forced?: boolean; onDone: (u: User) => void; onCancel?: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== repeat) {
      setError("Las contraseñas nuevas no coinciden.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { user } = await api.changePassword(current, next);
      if (user) onDone(user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={forced ? "card auth-card" : "modal"} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
      <h2>{forced ? "Elegí tu contraseña" : "Cambiar contraseña"}</h2>
      {forced && <p className="muted small">Entraste con una contraseña temporal. Elegí una propia para seguir.</p>}
      <label>
        {forced ? "Contraseña temporal" : "Contraseña actual"}
        <input type="password" autoFocus autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </label>
      <label>
        Contraseña nueva (mínimo 10 caracteres)
        <input type="password" autoComplete="new-password" minLength={10} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} required />
      </label>
      <label>
        Repetir la contraseña nueva
        <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="modal-actions">
        {onCancel && (
          <button type="button" className="secondary" onClick={onCancel}>
            {forced ? "Salir" : "Cancelar"}
          </button>
        )}
        <button type="submit" disabled={busy}>
          {busy ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </form>
  );
}

/** Genera una contraseña temporal legible (sin caracteres que se confunden). */
export function genPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const v = crypto.getRandomValues(new Uint32Array(12));
  const s = Array.from(v, (n) => chars[n % chars.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}
