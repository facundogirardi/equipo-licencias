import { useEffect, useState } from "react";
import { useAppData } from "./data";
import { AdminButton } from "./components/AdminButton";
import { CalendarPage } from "./pages/Calendar";
import { LeavesPage } from "./pages/Leaves";
import { HomeOfficePage } from "./pages/HomeOffice";
import { HolidaysPage } from "./pages/Holidays";
import { TeamPage } from "./pages/Team";

// adminOnly: la pestaña solo aparece para el administrador
const TABS = [
  { id: "calendario", label: "Calendario", adminOnly: false },
  { id: "licencias", label: "Licencias", adminOnly: false },
  { id: "homeoffice", label: "Home Office", adminOnly: true },
  { id: "feriados", label: "Feriados", adminOnly: true },
  { id: "equipo", label: "Equipo", adminOnly: false },
] as const;

type TabId = (typeof TABS)[number]["id"];

const tabFromHash = (): TabId => {
  const h = window.location.hash.replace("#", "");
  return (TABS.find((t) => t.id === h)?.id ?? "calendario") as TabId;
};

export default function App() {
  const data = useAppData();
  const [hashTab, setHashTab] = useState<TabId>(tabFromHash);

  useEffect(() => {
    const onHash = () => setHashTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const visibleTabs = TABS.filter((t) => !t.adminOnly || data.isAdmin);
  // si no es admin y entra a una pestaña restringida (por link o al cerrar sesión), va al calendario
  const tab: TabId = visibleTabs.some((t) => t.id === hashTab) ? hashTab : "calendario";

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">◆</span> Equipo · Licencias y Home Office
        </div>
        <nav className="tabs">
          {visibleTabs.map((t) => (
            <a key={t.id} href={`#${t.id}`} className={tab === t.id ? "tab active" : "tab"}>
              {t.label}
            </a>
          ))}
        </nav>
        <div className="spacer" />
        <AdminButton data={data} />
      </header>

      <main className="content">
        {data.error && <div className="alert">⚠ {data.error}</div>}
        {data.loading ? (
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
