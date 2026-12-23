import { useEffect, useState } from "react";
import { api, AUTH_LOST } from "./api";
import { useAppData } from "./data";
import { ChangePasswordForm, LoginPage } from "./components/Auth";
import { UserMenu } from "./components/UserMenu";
import { CalendarPage } from "./pages/Calendar";
import { LeavesPage } from "./pages/Leaves";
import { HomeOfficePage } from "./pages/HomeOffice";
import { HolidaysPage } from "./pages/Holidays";
import { TeamPage } from "./pages/Team";
import { UsersPage } from "./pages/Users";
import type { User } from "./types";

// adminOnly: la pestaña solo aparece para los administradores
const TABS = [
  { id: "calendario", label: "Calendario", icon: "📅", adminOnly: false },
  { id: "licencias", label: "Licencias", icon: "🌴", adminOnly: false },
  { id: "homeoffice", label: "Home Office", icon: "🏠", adminOnly: true },
  { id: "feriados", label: "Feriados", icon: "🎉", adminOnly: true },
  { id: "equipo", label: "Equipo", icon: "👥", adminOnly: false },
  { id: "usuarios", label: "Usuarios", icon: "🔐", adminOnly: true },
] as const;

type TabId = (typeof TABS)[number]["id"];

const tabFromHash = (): TabId => {
  const h = window.location.hash.replace("#", "");
  return (TABS.find((t) => t.id === h)?.id ?? "calendario") as TabId;
};

/** Raíz: sin sesión muestra el ingreso; con clave temporal, el cambio obligatorio. */
export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    api
      .me()
      .then((r) => setUser(r.user))
      .catch(() => setUser(null));
    const lost = () => setUser(null);
    window.addEventListener(AUTH_LOST, lost);
    return () => window.removeEventListener(AUTH_LOST, lost);
  }, []);

  if (user === undefined) return <p className="muted center">Cargando…</p>;
  if (user === null) return <LoginPage onLogin={setUser} />;
  if (user.mustChange) {
    return (
      <div className="auth-page">
        <ChangePasswordForm
          forced
          onDone={setUser}
          onCancel={() => {
            api.logout().catch(() => {});
            setUser(null);
          }}
        />
      </div>
    );
  }
  // key: al cambiar de usuario se vuelven a cargar los datos desde cero
  return <Main key={user.username} user={user} onUser={setUser} onLogout={() => setUser(null)} />;
}

function Main({ user, onUser, onLogout }: { user: User; onUser: (u: User) => void; onLogout: () => void }) {
  const isAdmin = user.role === "admin";
  const data = useAppData(isAdmin);
  const [hashTab, setHashTab] = useState<TabId>(tabFromHash);

  useEffect(() => {
    const onHash = () => setHashTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const visibleTabs = TABS.filter((t) => !t.adminOnly || isAdmin);
  // si no es admin y entra a una pestaña restringida por link, va al calendario
  const tab: TabId = visibleTabs.some((t) => t.id === hashTab) ? hashTab : "calendario";

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">◆</span>
          <span className="brand-text">
            Equipo <span className="brand-sub">Licencias y Home Office</span>
          </span>
        </div>
        <nav className="tabs" aria-label="Secciones">
          {visibleTabs.map((t) => (
            <a key={t.id} href={`#${t.id}`} className={tab === t.id ? "tab active" : "tab"} aria-current={tab === t.id ? "page" : undefined}>
              <span className="tab-icon" aria-hidden="true">
                {t.icon}
              </span>
              <span className="tab-label">{t.label}</span>
            </a>
          ))}
        </nav>
        <div className="spacer" />
        <UserMenu user={user} onUser={onUser} onLogout={onLogout} />
      </header>

      <main className="content">
        {data.error && <div className="alert">⚠ {data.error}</div>}
        {tab === "usuarios" ? (
          <UsersPage me={user} />
        ) : data.loading ? (
          <p className="muted">Cargando…</p>
        ) : (
          <>
            {tab === "calendario" && <CalendarPage data={data} />}
            {tab === "licencias" && <LeavesPage data={data} />}
            {tab === "homeoffice" && <HomeOfficePage data={data} />}
            {tab === "feriados" && <HolidaysPage data={data} />}
            {tab === "equipo" && <TeamPage data={data} />}
          </>
        )}
      </main>
    </div>
  );
}
