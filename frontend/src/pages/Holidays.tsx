import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { ReadOnlyNotice } from "../components/AdminButton";
import { DateInput } from "../components/DateInput";
import type { AppData } from "../data";
import { formatDate, isoWeekday, todayISO, WEEKDAY_NAMES } from "../dates";
import type { Holiday } from "../types";

const TYPE_LABEL: Record<string, string> = {
  inamovible: "Inamovible",
  trasladable: "Trasladable",
  puente: "Día puente",
  extra: "Extra (equipo)",
};

export function HolidaysPage({ data }: { data: AppData }) {
  const { ensureYears, holidaysOfYear, reloadHolidays, isAdmin } = data;
  const current = new Date().getFullYear();
  const [year, setYear] = useState(current);
  const [date, setDate] = useState(todayISO());
  const [name, setName] = useState("");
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

  const list = holidaysOfYear(year);
  const today = todayISO();
  const next = list?.find((h) => h.date >= today);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!date) return setError("Completá la fecha (DD/MM/AAAA)");
    if (!name.trim()) return setError("Poné un nombre");
    setSaving(true);
    try {
      await api.createExtraHoliday(date, name.trim());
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
    } catch (err) {
      alert((err as Error).message);
    }
  }

  return (
    <section>
      <div className="toolbar">
        <h1>Feriados {year}</h1>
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

      {next && year === current && (
        <div className="card highlight">
          Próximo feriado: <strong>{next.name}</strong> — {WEEKDAY_NAMES[isoWeekday(next.date)]} {formatDate(next.date)}
        </div>
      )}

      {!isAdmin && <ReadOnlyNotice what="los feriados extra" />}
      {isAdmin && (
      <form className="card form-row" onSubmit={add}>
        <h2>Agregar feriado / día no laborable extra</h2>
        <label>
          Fecha
          <DateInput value={date} required onChange={setDate} />
        </label>
        <label className="grow">
          Nombre
          <input value={name} maxLength={120} placeholder="Ej: Día del Bancario" onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="submit" disabled={saving}>
          Agregar
        </button>
        {error && <span className="error">{error}</span>}
      </form>
      )}

      {!list ? (
        <p className="muted">Cargando feriados…</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Día</th>
                <th>Feriado</th>
                <th>Tipo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((h) => (
                <tr key={`${h.date}-${h.name}`} className={h.date < today ? "past" : ""}>
                  <td>{formatDate(h.date)}</td>
                  <td>{WEEKDAY_NAMES[isoWeekday(h.date)]}</td>
                  <td>{h.name}</td>
                  <td>
                    <span className={`pill pill-${h.type}`}>{TYPE_LABEL[h.type] ?? h.type}</span>
                  </td>
                  <td className="actions">
                    {h.source === "extra" && isAdmin && (
                      <button className="link danger" onClick={() => remove(h)}>
                        Quitar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
