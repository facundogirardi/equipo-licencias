import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { checkWeek, exceptionId, MIN_PRESENCIAL, type AppData, type DayResult, type WeekAlert } from "../data";
import { addDays, formatDate, isoWeekday, mondayOf, todayISO, WEEKDAY_NAMES, WEEKDAYS } from "../dates";
import { initials, leaveIcon, personColor } from "../people";
import type { Person } from "../types";

const ALERT_WEEKS = 8;

const shortDay = (d: string) => `${WEEKDAY_NAMES[isoWeekday(d)].slice(0, 3)} ${d.slice(8)}/${d.slice(5, 7)}`;
const longDay = (d: string) => `${WEEKDAY_NAMES[isoWeekday(d)].toLowerCase()} ${formatDate(d)}`;

export function HomeOfficePage({ data }: { data: AppData }) {
  const { people, holidaysByDate, hoExceptions, schedule, ensureYears, reloadPeople, reloadHOExceptions, isAdmin, personName } = data;
  const today = todayISO();
  const thisMonday = mondayOf(today);
  const [weekStart, setWeekStart] = useState(thisMonday);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ids = useMemo(() => people.map((p) => p.id), [people]);
  const weekDays = WEEKDAYS.map((w, i) => ({ ...w, date: addDays(weekStart, i) }));

  // feriados necesarios: semana que se mira + las próximas semanas de alertas
  useEffect(() => {
    const last = addDays(thisMonday, ALERT_WEEKS * 7);
    ensureYears(
      Number(weekStart.slice(0, 4)),
      Number(addDays(weekStart, 4).slice(0, 4)),
      Number(thisMonday.slice(0, 4)),
      Number(last.slice(0, 4)),
    );
  }, [weekStart, thisMonday, ensureYears]);

  const weekChecks = useMemo(() => people.map((p) => checkWeek(p, weekStart, schedule)), [people, weekStart, schedule]);

  const upcomingAlerts = useMemo(() => {
    const out: { monday: string; alert: WeekAlert }[] = [];
    for (let w = 0; w < ALERT_WEEKS; w++) {
      const monday = addDays(thisMonday, w * 7);
      for (const p of people) for (const alert of checkWeek(p, monday, schedule).alerts) out.push({ monday, alert });
    }
    return out;
  }, [people, thisMonday, schedule]);

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** Carga (o deshace) un cambio puntual para esa persona y fecha. */
  const setDay = (p: Person, date: string, homeOffice: boolean, note = "") =>
    run(`${p.id}_${date}`, async () => {
      const patternHO = p.homeOfficeDays.includes(isoWeekday(date));
      if (homeOffice === patternHO) {
        // vuelve a su patrón: se borra el cambio puntual
        if (schedule.exceptions.has(exceptionId(p.id, date))) await api.deleteHOException(exceptionId(p.id, date));
      } else {
        await api.saveHOException({ personId: p.id, date, homeOffice, note });
      }
      await reloadHOExceptions();
    });

  function clickCell(p: Person, date: string, r: DayResult, presencial: number, required: number) {
    if (!isAdmin || (r.status !== "office" && r.status !== "homeoffice")) return;
    const toHO = r.status === "office";
    if (toHO && presencial - 1 < required) {
      const ok = confirm(
        `${p.name} quedaría con ${presencial - 1} día(s) presencial(es) esa semana (mínimo ${required}).\n¿Querés cargar el cambio igual?`,
      );
      if (!ok) return;
    }
    setDay(p, date, toHO);
  }

  const togglePattern = (p: Person, day: number) =>
    run(`pattern_${p.id}`, async () => {
      const days = p.homeOfficeDays.includes(day) ? p.homeOfficeDays.filter((d) => d !== day) : [...p.homeOfficeDays, day];
      await api.updatePerson(p.id, { name: p.name, email: p.email, homeOfficeDays: days });
      await reloadPeople();
    });

  const upcomingExceptions = hoExceptions.filter((e) => e.date >= thisMonday);

  if (people.length === 0) {
    return (
      <section>
        <h1>Home Office</h1>
        <p className="muted">Primero agregá personas en la pestaña <a href="#equipo">Equipo</a>.</p>
      </section>
    );
  }

  return (
    <section>
      <h1>Home Office</h1>
      {error && <div className="alert">⚠ {error}</div>}

      {/* ---------------- alertas ---------------- */}
      <h2>
        Alertas · próximas {ALERT_WEEKS} semanas{" "}
        {upcomingAlerts.length > 0 && <span className="badge-count">{upcomingAlerts.length}</span>}
      </h2>
      {upcomingAlerts.length === 0 ? (
        <div className="ok-box">✅ Sin alertas: nadie tiene home office en un feriado y todos cumplen {MIN_PRESENCIAL} días presenciales.</div>
      ) : (
        <div className="alerts">
          {upcomingAlerts.map(({ monday, alert }) => {
            const p = alert.person;
            const key = `${monday}-${p.id}-${alert.kind}`;
            return (
              <div key={key} className={`alert-card ${alert.kind}`}>
                <span className="avatar avatar-md" style={{ background: personColor(p.id, ids) }}>
                  {initials(p.name)}
                </span>
                <div className="alert-body">
                  {alert.kind === "ho-feriado" ? (
                    <>
                      <div>
                        🎉 <strong>{p.name}</strong> tiene home office el{" "}
                        {alert.dates.map((d, i) => (
                          <span key={d}>
                            {i > 0 && " y el "}
                            <strong>{longDay(d)}</strong> ({holidaysByDate.get(d)?.[0].name})
                          </span>
                        ))}
                        , que es feriado.
                      </div>
                      {alert.options.length > 0 ? (
                        <div className="alert-actions">
                          <span className="muted small">Mover el HO a:</span>
                          {alert.options.map((d) => (
                            <button
                              key={d}
                              className="secondary small-btn"
                              disabled={busy !== null}
                              onClick={() => setDay(p, d, true, `Compensa feriado ${formatDate(alert.dates[0])}`)}
                            >
                              {shortDay(d)}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="muted small">
                          No se puede mover a otro día sin quedar por debajo de {MIN_PRESENCIAL} días presenciales: ese HO se pierde.
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div>
                        ⚠ <strong>{p.name}</strong> va <strong>{alert.presencial}</strong> día(s) a la oficina la semana del{" "}
                        {formatDate(monday)} (mínimo {alert.required}).
                      </div>
                      <div className="alert-actions">
                        <span className="muted small">Pasar a presencial:</span>
                        {alert.hoDays.map((d) => (
                          <button key={d} className="secondary small-btn" disabled={busy !== null} onClick={() => setDay(p, d, false, "Mínimo presencial")}>
                            {shortDay(d)}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                <button className="link" onClick={() => setWeekStart(monday)}>
                  Ver semana
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ---------------- detalle semanal ---------------- */}
      <div className="toolbar">
        <h2>
          Semana del {formatDate(weekDays[0].date)} al {formatDate(weekDays[4].date)}
          {weekStart === thisMonday && <span className="pill pill-now">esta semana</span>}
        </h2>
        <div className="toolbar-actions">
          <button className="secondary" onClick={() => setWeekStart(addDays(weekStart, -7))} aria-label="Semana anterior">
            ‹ Anterior
          </button>
          {weekStart !== thisMonday && <button onClick={() => setWeekStart(thisMonday)}>Esta semana</button>}
          <button className="secondary" onClick={() => setWeekStart(addDays(weekStart, 7))} aria-label="Semana siguiente">
            Siguiente ›
          </button>
        </div>
      </div>
      {isAdmin && (
        <p className="muted small">
          Hacé clic en un día para cambiarlo <strong>solo para esa fecha</strong> (🏢 ↔ 🏠). Los cambios puntuales se marcan con ✎. Volvé a hacer clic para
          deshacerlo.
        </p>
      )}

      <div className="table-wrap">
        <table className="week-grid">
          <thead>
            <tr>
              <th>Persona</th>
              {weekDays.map((d) => {
                const hol = holidaysByDate.get(d.date);
                return (
                  <th key={d.date} className={`center${d.date === today ? " today" : ""}${hol ? " hol" : ""}`}>
                    <div>
                      {d.long} {d.date.slice(8)}/{d.date.slice(5, 7)}
                    </div>
                    {hol && <div className="th-hol">🎉 {hol[0].name}</div>}
                  </th>
                );
              })}
              <th className="center">Presencial</th>
            </tr>
          </thead>
          <tbody>
            {weekChecks.map(({ person: p, days, presencial, required, alerts }) => (
              <tr key={p.id}>
                <td>
                  <div className="person-cell">
                    <span className="avatar avatar-sm" style={{ background: personColor(p.id, ids) }}>
                      {initials(p.name)}
                    </span>
                    {p.name}
                    {alerts.length > 0 && (
                      <span className="warn-dot" title={alerts.map((a) => (a.kind === "ho-feriado" ? "HO en feriado" : "Pocos días presenciales")).join(", ")}>
                        !
                      </span>
                    )}
                  </div>
                </td>
                {days.map(({ date, r }) => {
                  const clickable = isAdmin && (r.status === "office" || r.status === "homeoffice");
                  return (
                    <td key={date} className="tile-cell">
                      <button
                        className={`tile tile-${r.status}${r.exception ? " tile-exc" : ""}${r.status === "holiday" && r.patternHO && !r.leave ? " tile-lost" : ""}`}
                        disabled={!clickable || busy !== null}
                        onClick={() => clickCell(p, date, r, presencial, required)}
                        title={
                          r.exception
                            ? `Cambio puntual (su día fijo es ${r.patternHO ? "home office" : "oficina"})${r.exception.note ? ` · ${r.exception.note}` : ""}`
                            : r.status === "holiday" && r.patternHO && !r.leave
                              ? "Feriado en su día de home office"
                              : undefined
                        }
                      >
                        {r.status === "office" && "🏢 Oficina"}
                        {r.status === "homeoffice" && "🏠 Home"}
                        {r.status === "holiday" && (r.patternHO && !r.leave ? "🎉 Feriado (era HO)" : "🎉 Feriado")}
                        {r.status === "leave" && `${leaveIcon(r.leave!.type)} ${r.leave!.type}`}
                        {r.exception && <span className="exc-mark">✎</span>}
                      </button>
                    </td>
                  );
                })}
                <td className="center">
                  <span className={`presencial ${presencial >= required ? "ok" : "bad"}`}>
                    {presencial}/{required} {presencial >= required ? "✓" : "⚠"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="muted small">Total del día</td>
              {weekDays.map((d, i) => {
                const office = weekChecks.filter((c) => c.days[i].r.status === "office").length;
                const ho = weekChecks.filter((c) => c.days[i].r.status === "homeoffice").length;
                const away = weekChecks.filter((c) => c.days[i].r.status === "leave").length;
                return (
                  <td key={d.date} className="center small">
                    {holidaysByDate.has(d.date) ? (
                      <span className="muted">—</span>
                    ) : (
                      <>
                        🏢 <strong>{office}</strong> · 🏠 <strong>{ho}</strong>
                        {away > 0 && <> · 🌴 {away}</>}
                      </>
                    )}
                  </td>
                );
              })}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* ---------------- patrón semanal ---------------- */}
      <h2>Días fijos de home office</h2>
      <p className="muted small">El patrón de todas las semanas. Para un cambio de una sola semana, usá el detalle semanal de arriba.</p>
      <div className="table-wrap">
        <table className="ho-table">
          <thead>
            <tr>
              <th>Persona</th>
              {WEEKDAYS.map((w) => (
                <th key={w.n} className="center">
                  {w.short}
                </th>
              ))}
              <th className="center">Presencial</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const office = 5 - p.homeOfficeDays.length;
              return (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  {WEEKDAYS.map((w) => (
                    <td key={w.n} className="center">
                      <input
                        type="checkbox"
                        aria-label={`${p.name} – ${w.long}`}
                        checked={p.homeOfficeDays.includes(w.n)}
                        disabled={!isAdmin || busy !== null}
                        onChange={() => togglePattern(p, w.n)}
                      />
                    </td>
                  ))}
                  <td className="center">
                    <span className={`presencial ${office >= MIN_PRESENCIAL ? "ok" : "bad"}`} title={office < MIN_PRESENCIAL ? `Mínimo ${MIN_PRESENCIAL} días presenciales` : undefined}>
                      {office} {office >= MIN_PRESENCIAL ? "✓" : "⚠"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ---------------- cambios puntuales ---------------- */}
      <h2>Cambios puntuales cargados</h2>
      {upcomingExceptions.length === 0 ? (
        <p className="muted small">No hay cambios puntuales desde esta semana en adelante.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Persona</th>
                <th>Cambio</th>
                <th>Motivo</th>
                {isAdmin && <th />}
              </tr>
            </thead>
            <tbody>
              {upcomingExceptions.map((e) => (
                <tr key={e.id}>
                  <td>{longDay(e.date)}</td>
                  <td>{personName(e.personId)}</td>
                  <td>{e.homeOffice ? "🏠 Home office" : "🏢 Presencial"}</td>
                  <td className="muted">{e.note}</td>
                  {isAdmin && (
                    <td className="actions">
                      <button className="link" onClick={() => setWeekStart(mondayOf(e.date))}>
                        Ver semana
                      </button>
                      <button
                        className="link danger"
                        disabled={busy !== null}
                        onClick={() =>
                          run(e.id, async () => {
                            await api.deleteHOException(e.id);
                            await reloadHOExceptions();
                          })
                        }
                      >
                        Quitar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
