import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { ReadOnlyNotice } from "../components/UserMenu";
import { DateInput } from "../components/DateInput";
import { toast } from "../components/Toast";
import type { AppData } from "../data";
import { formatDate, isoWeekday, isWeekend, MONTHS, todayISO, WEEKDAY_NAMES } from "../dates";
import type { DayKind, Holiday } from "../types";

const TYPE_LABEL: Record<string, string> = {
  inamovible: "Inamovible",
  trasladable: "Trasladable",
  puente: "Día puente",
  extra: "Extra (equipo)",
  homeoffice: "🏠 Home office general",
};

type Filter = "todos" | "feriados" | "homeoffice";

export function HolidaysPage({ data }: { data: AppData }) {
  const { ensureYears, holidaysOfYear, reloadHolidays, isAdmin } = data;
  const current = new Date().getFullYear();
  const [year, setYear] = useState(current);
  const [date, setDate] = useState(todayISO());
  const [name, setName] = useState("");
  const [kind, setKind] = useState<DayKind>("feriado");
  const [filter, setFilter] = useState<Filter>("todos");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => ensureYears(year), [year, ensureYears]);

  // al cambiar de año, la fecha del formulario pasa al mismo día/mes del año elegido
  function changeYear(y: number) {
    setYear(y);
    setDate((d) => {
      const moved = `${y}${(d || todayISO()).slice(4)}`;
      return moved.endsWith("-02-29") && new Date(y, 1, 29).getMonth() !== 1 ? `${y}-02-28` : moved;
    });
  }

  const all = holidaysOfYear(year);
  const list = all?.filter((h) => (filter === "todos" ? true : filter === "homeoffice" ? h.type === "homeoffice" : h.type !== "homeoffice"));
  const today = todayISO();
  const next = all?.find((h) => h.date >= today && h.type !== "homeoffice");
  const nextHO = all?.find((h) => h.date >= today && h.type === "homeoffice");
  const countHO = all?.filter((h) => h.type === "homeoffice").length ?? 0;

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!date) return setError("Completá la fecha (DD/MM/AAAA)");
    if (kind === "homeoffice" && isWeekend(date)) return setError("El home office general solo se carga de lunes a viernes");
    const n = name.trim() || (kind === "homeoffice" ? "Home office general" : "");
    if (!n) return setError("Poné un nombre");
    setSaving(true);
    try {
      await api.createExtraHoliday(date, n, kind);
      const y = Number(date.slice(0, 4));
      await reloadHolidays(y);
      setName("");
      changeYear(y);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(h: Holiday) {
    if (!h.id || !confirm(`¿Quitar "${h.name}" (${formatDate(h.date)})?`)) return;
    try {
      await api.deleteExtraHoliday(h.id);
      await reloadHolidays(year);
      toast("Día eliminado", "ok");
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Feriados {year}</h1>
          <p className="muted">Feriados nacionales, días no laborables del equipo y días de home office general.</p>
        </div>
        <div className="toolbar-actions">
          <button className="secondary" onClick={() => changeYear(year - 1)} aria-label="Año anterior">
            ‹ {year - 1}
          </button>
          <button className="secondary" onClick={() => changeYear(year + 1)} aria-label="Año siguiente">
            {year + 1} ›
          </button>
          {year !== current && <button onClick={() => changeYear(current)}>Volver a {current}</button>}
        </div>
      </div>

      {year === current && (next || nextHO) && (
        <div className="highlight-row">
          {next && (
            <div className="card highlight hl-holiday">
              <div className="hl-icon">🎉</div>
              <div>
                <div className="small muted">Próximo feriado</div>
                <strong>{next.name}</strong>
                <div className="small">
                  {WEEKDAY_NAMES[isoWeekday(next.date)]} {formatDate(next.date)}
                </div>
              </div>
            </div>
          )}
          {nextHO && (
            <div className="card highlight hl-ho">
              <div className="hl-icon">🏠</div>
              <div>
                <div className="small muted">Próximo home office general</div>
                <strong>{nextHO.name}</strong>
                <div className="small">
                  {WEEKDAY_NAMES[isoWeekday(nextHO.date)]} {formatDate(nextHO.date)}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {!isAdmin && <ReadOnlyNotice what="los feriados extra" />}
      {isAdmin && (
        <form className="card form-row" onSubmit={add}>
          <h2>Agregar un día</h2>
          <div className="segmented" role="radiogroup" aria-label="Tipo de día">
            <button type="button" role="radio" aria-checked={kind === "feriado"} className={kind === "feriado" ? "on" : ""} onClick={() => setKind("feriado")}>
              🎉 Feriado / no laborable
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={kind === "homeoffice"}
              className={kind === "homeoffice" ? "on" : ""}
              onClick={() => setKind("homeoffice")}
            >
              🏠 Home office para todo el equipo
            </button>
          </div>
          <label>
            Fecha
            <DateInput value={date} required onChange={setDate} />
          </label>
          <label className="grow">
            {kind === "homeoffice" ? "Motivo (opcional)" : "Nombre"}
            <input
              value={name}
              maxLength={120}
              placeholder={kind === "homeoffice" ? "Ej: Mudanza de la oficina, paro de transporte…" : "Ej: Día del Bancario"}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button type="submit" disabled={saving}>
            Agregar
          </button>
          {kind === "homeoffice" && (
            <p className="muted small span-all">
              No es feriado: es un día hábil en que todos trabajan desde casa por decisión tuya. No cuenta para el mínimo presencial de esa semana y,
              si hace falta que alguien vaya igual, se le puede cargar un cambio puntual en Home Office.
            </p>
          )}
          {error && <span className="error">{error}</span>}
        </form>
      )}

      <div className="section-head">
        <div className="segmented small-seg" role="tablist" aria-label="Filtrar">
          {(
            [
              ["todos", "Todos"],
              ["feriados", "Feriados"],
              ["homeoffice", `Home office general${countHO ? ` (${countHO})` : ""}`],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {!list ? (
        <p className="muted">Cargando feriados…</p>
      ) : list.length === 0 ? (
        <p className="muted">No hay días cargados con ese filtro en {year}.</p>
      ) : (
        <div className="holiday-list">
          {list.map((h) => (
            <div key={`${h.date}-${h.name}`} className={`holiday-item${h.date < today ? " past" : ""}${h.type === "homeoffice" ? " is-ho" : ""}`}>
              <div className="date-badge">
                <span className="date-badge-month">{MONTHS[Number(h.date.slice(5, 7)) - 1].slice(0, 3)}</span>
                <span className="date-badge-day">{Number(h.date.slice(8))}</span>
              </div>
              <div className="holiday-item-body">
                <div className="holiday-item-name">{h.name}</div>
                <div className="small muted">{WEEKDAY_NAMES[isoWeekday(h.date)]}</div>
              </div>
              <span className={`pill pill-${h.type}`}>{TYPE_LABEL[h.type] ?? h.type}</span>
              {h.source === "extra" && isAdmin ? (
                <button className="link danger" onClick={() => remove(h)}>
                  Quitar
                </button>
              ) : (
                <span className="holiday-item-spacer" />
              )}
            </div>
          ))}
        </div>
      )}
      <p className="muted small">
        Los feriados nacionales se cargan solos desde la API pública de ArgentinaDatos (se actualizan cada 24 h). Para años futuros, los
        feriados trasladables y los días puente pueden aparecer en su fecha original hasta que el Gobierno publique el decreto; cuando
        salga, se actualizan solos. Si la API no responde, se muestra un cálculo aproximado.
      </p>
    </section>
  );
}
