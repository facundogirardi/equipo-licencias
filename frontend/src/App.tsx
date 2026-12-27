import { useEffect, useState, type ReactNode } from "react";
import { api, AUTH_LOST } from "./api";
import { useAppData } from "./data";
import { ChangePasswordForm, LoginPage } from "./components/Auth";
import { UserMenu } from "./components/UserMenu";
import { ToastHost } from "./components/Toast";
import { IconCalendar, IconClock, IconHoliday, IconHome, IconLeave, IconShield, IconTeam } from "./components/Icons";
import { CalendarPage } from "./pages/Calendar";
import { LeavesPage } from "./pages/Leaves";
import { HomeOfficePage } from "./pages/HomeOffice";
import { OwedDaysPage } from "./pages/OwedDays";
import { HolidaysPage } from "./pages/Holidays";
import { TeamPage } from "./pages/Team";
import { MemberWeekPage } from "./pages/MemberWeek";
import { UsersPage } from "./pages/Users";
import type { User } from "./types";

// adminOnly: la pestaña solo aparece para los administradores
const TABS: { id: "calendario" | "licencias" | "homeoffice" | "deben" | "feriados" | "equipo" | "usuarios"; label: string; icon: ReactNode; adminOnly: boolean }[] = [
  { id: "calendario", label: "Calendario", icon: <IconCalendar width={17} height={17} />, adminOnly: false },
  { id: "licencias", label: "Licencias", icon: <IconLeave width={17} height={17} />, adminOnly: false },
  { id: "homeoffice", label: "Home Office", icon: <IconHome width={17} height={17} />, adminOnly: true },
  { id: "deben", label: "Deben días", icon: <IconClock width={17} height={17} />, adminOnly: true },
  { id: "feriados", label: "Feriados", icon: <IconHoliday width={17} height={17} />, adminOnly: true },
  { id: "equipo", label: "Equipo", icon: <IconTeam width={17} height={17} />, adminOnly: false },
  { id: "usuarios", label: "Usuarios", icon: <IconShield width={17} height={17} />, adminOnly: true },
];

type TabId = (typeof TABS)[number]["id"];

const tabFromHash = (): TabId => {
  const h = window.location.hash.replace("#", "");
  return TABS.find((t) => t.id === h)?.id ?? "calendario";
};

function LoadingState({ text = "Cargando…" }: { text?: string }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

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

  if (user === undefined) {
    return (
      <div className="auth-page">
        <LoadingState text="Iniciando sesión…" />
      </div>
    );
  }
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

  const visibleTabs = isAdmin
    ? TABS
    : TABS.filter((t) => !t.adminOnly).sort((a, b) => {
        const order = ["calendario", "equipo", "licencias"];
        return order.indexOf(a.id) - order.indexOf(b.id);
      });
  // si no es admin y entra a una pestaña restringida por link, va al calendario
  const tab: TabId = visibleTabs.some((t) => t.id === hashTab) ? hashTab : "calendario";

  return (
    <div className="app">
      <header className="topbar">
        <a href="#calendario" className="brand">
          <span className="brand-mark" aria-hidden="true">
            <IconCalendar width={16} height={16} strokeWidth={2.2} />
          </span>
          <span className="brand-text">
            Equipo <span className="brand-sub">Licencias y HO</span>
          </span>
        </a>
        <nav className="tabs" aria-label="Secciones">
          {visibleTabs.map((t) => (
            <a
              key={t.id}
              href={`#${t.id}`}
              className={tab === t.id ? "tab active" : "tab"}
              aria-current={tab === t.id ? "page" : undefined}
            >
              <span className="tab-icon">{t.icon}</span>
              <span className="tab-label">{t.label}</span>
            </a>
          ))}
        </nav>
        <div className="spacer" />
        <UserMenu
          user={user}
          canChangePassword={isAdmin || !!data.settings.allowMemberPasswordChange}
          onUser={onUser}
          onLogout={onLogout}
        />
      </header>

      <main className="content">
        {data.error && <div className="alert">⚠ {data.error}</div>}
        {tab === "usuarios" ? (
          <UsersPage me={user} settings={data.settings} onSaveSettings={data.saveSettings} />
        ) : data.loading ? (
          <LoadingState />
        ) : (
          <div key={tab} className="page-enter">
            {tab === "calendario" && <CalendarPage data={data} currentUser={user} />}
            {tab === "licencias" && <LeavesPage data={data} currentUser={user} />}
            {tab === "homeoffice" && <HomeOfficePage data={data} />}
            {tab === "deben" && <OwedDaysPage data={data} />}
            {tab === "feriados" && <HolidaysPage data={data} />}
            {tab === "equipo" && (isAdmin ? <TeamPage data={data} /> : <MemberWeekPage data={data} currentUser={user} />)}
          </div>
        )}
      </main>
      <ToastHost />
    </div>
  );
}
