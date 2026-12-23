import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import {
  ackId,
  baseIsHO,
  checkOfficeFull,
  checkWeek,
  effectiveHODays,
  exceptionId,
  minPresencial,
  workModeInfo,
  type AppData,
  type DayResult,
  type OfficeFullAlert,
  type WeekAlert,
} from "../data";
import { addDays, formatDate, isoWeekday, mondayOf, MONTHS, todayISO, WEEKDAY_NAMES, WEEKDAYS } from "../dates";
import { firstName, initials, leaveIcon, personColor } from "../people";
import { patternLoads, recommend } from "../recommend";
import { WORK_MODES, type Person, type WorkMode } from "../types";

/** Opciones del selector de semanas de alerta. */
const ALERT_WEEK_OPTIONS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 26, 52];
/** Opciones del máximo de personas presenciales por día (0 = sin límite). */
const MAX_OFFICE_OPTIONS = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30];

type AnyAlert = WeekAlert | OfficeFullAlert;
/** Fecha con la que se guarda la aceptación: el lunes (alertas por persona) o el día (oficina llena). */
const alertDate = (a: AnyAlert) => (a.kind === "oficina-llena" ? a.date : a.monday);
const alertPersonId = (a: AnyAlert) => (a.kind === "oficina-llena" ? "" : a.person.id);
const alertKey = (a: AnyAlert) => ackId(a.kind, alertPersonId(a), alertDate(a));

const shortDay = (d: string) => `${WEEKDAY_NAMES[isoWeekday(d)].slice(0, 3)} ${d.slice(8)}/${d.slice(5, 7)}`;
const longDay = (d: string) => `${WEEKDAY_NAMES[isoWeekday(d)].toLowerCase()} ${formatDate(d)}`;

export function HomeOfficePage({ data }: { data: AppData }) {
  const {
    people,
    holidaysByDate,
    teamHODays,
    hoExceptions,
    schedule,
    settings,
    saveSettings,
    ensureYears,
    reloadPeople,
    reloadHOExceptions,
    reloadAlertAcks,
    isAdmin,
    personName,
  } = data;
  const { alertWeeks, maxOffice } = settings;
  const today = todayISO();
  const thisMonday = mondayOf(today);
  const [weekStart, setWeekStart] = useState(thisMonday);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRec, setShowRec] = useState(false);

  const ids = useMemo(() => people.map((p) => p.id), [people]);
  const weekDays = WEEKDAYS.map((w, i) => ({ ...w, date: addDays(weekStart, i) }));

  // feriados necesarios: semana que se mira + las próximas semanas de alertas
  useEffect(() => {
    const years = new Set([Number(weekStart.slice(0, 4)), Number(addDays(weekStart, 4).slice(0, 4))]);
    for (let w = 0; w <= alertWeeks; w++) years.add(Number(addDays(thisMonday, w * 7).slice(0, 4)));
    ensureYears(...years);
  }, [weekStart, thisMonday, alertWeeks, ensureYears]);

  const weekChecks = useMemo(() => people.map((p) => checkWeek(p, weekStart, schedule)), [people, weekStart, schedule]);

  // alertas de las próximas semanas: por persona y, por día, el cupo de la oficina
  const { upcomingAlerts, acceptedAlerts } = useMemo(() => {
    const up: AnyAlert[] = [];
    const acc: AnyAlert[] = [];
    for (let w = 0; w < alertWeeks; w++) {
      const monday = addDays(thisMonday, w * 7);
      for (const p of people) {
        const c = checkWeek(p, monday, schedule);
        up.push(...c.alerts);
        acc.push(...c.accepted);
      }
      for (let i = 0; i < 5; i++) {
        const r = checkOfficeFull(addDays(monday, i), people, schedule, maxOffice);
        if (r.alert) (r.accepted ? acc : up).push(r.alert);
      }
    }
    return { upcomingAlerts: up, acceptedAlerts: acc };
  }, [people, thisMonday, schedule, alertWeeks, maxOffice]);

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
      if (homeOffice === baseIsHO(p, date, schedule)) {
        // vuelve a lo que le toca (su patrón o el HO general): se borra el cambio puntual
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

  const savePerson = (p: Person, changes: Partial<Pick<Person, "homeOfficeDays" | "workMode">>) =>
    run(`pattern_${p.id}`, async () => {
      await api.updatePerson(p.id, {
        name: p.name,
        email: p.email,
        homeOfficeDays: changes.homeOfficeDays ?? p.homeOfficeDays,
        workMode: changes.workMode ?? p.workMode,
      });
      await reloadPeople();
    });

  const togglePattern = (p: Person, day: number) =>
    savePerson(p, { homeOfficeDays: p.homeOfficeDays.includes(day) ? p.homeOfficeDays.filter((d) => d !== day) : [...p.homeOfficeDays, day] });

  const changeSettings = (changes: Partial<typeof settings>) => run("settings", () => saveSettings({ ...settings, ...changes }));

  /** Acepta la alerta ("permitir"): deja de mostrarse hasta que se deshaga. */
  const acceptAlert = (a: AnyAlert, note: string) =>
    run(`ack_${alertKey(a)}`, async () => {
      await api.saveAlertAck({ kind: a.kind, personId: alertPersonId(a), date: alertDate(a), note });
      await reloadAlertAcks();
    });
  const undoAlert = (a: AnyAlert) =>
    run(`ack_${alertKey(a)}`, async () => {
      await api.deleteAlertAck(alertKey(a));
      await reloadAlertAcks();
    });

  /** Pasa a una persona a home office ese día; si la deja por debajo de su mínimo, pide confirmación. */
  function giveHO(p: Person, date: string, note: string) {
    const c = checkWeek(p, mondayOf(date), schedule);
    if (c.presencial - 1 < c.required) {
      const ok = confirm(`${p.name} quedaría con ${c.presencial - 1} día(s) presencial(es) esa semana (mínimo ${c.required}).\n¿Darle el home office igual?`);
      if (!ok) return;
    }
    setDay(p, date, true, note);
  }

  /** Texto corto de una alerta, para la lista de permitidas. */
  const alertSummary = (a: AnyAlert) =>
    a.kind === "oficina-llena"
      ? `🏢 ${longDay(a.date)}: ${a.office.length} personas en la oficina (máximo ${a.max})`
      : a.kind === "ho-feriado"
        ? `🎉 ${a.person.name} pierde el HO del ${a.dates.map(longDay).join(" y del ")}`
        : `⚠ ${a.person.name} va ${a.presencial} día(s) la semana del ${formatDate(a.monday)} (mínimo ${a.required})`;

  // cupo de la oficina con los días fijos, y configuración recomendada
  const fixedLoads = useMemo(() => patternLoads(people), [people]);
  const overDays = maxOffice > 0 ? WEEKDAYS.filter((_, i) => fixedLoads[i] > maxOffice) : [];
  const fullDays = maxOffice > 0 ? WEEKDAYS.filter((_, i) => fixedLoads[i] === maxOffice) : [];
  const rec = useMemo(() => recommend(people, maxOffice), [people, maxOffice]);

  function applyRecommendation() {
    const changed = rec.rows.filter((r) => r.changed);
    if (!confirm(`¿Aplicar la configuración recomendada?\nCambian los días fijos de: ${changed.map((r) => r.person.name).join(", ")}.`)) return;
    run("recommend", async () => {
      for (const r of changed) {
        const p = r.person;
        await api.updatePerson(p.id, { name: p.name, email: p.email, homeOfficeDays: r.homeOfficeDays, workMode: p.workMode });
      }
      await reloadPeople();
      setShowRec(false);
    });
  }

  const upcomingExceptions = hoExceptions.filter((e) => e.date >= thisMonday);
  const specialPeople = people.filter((p) => p.workMode !== "estandar");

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
      <div className="page-head">
        <div>
          <h1>Home Office</h1>
          <p className="muted">Quién va a la oficina cada día, cambios puntuales y alertas de presencialidad.</p>
        </div>
      </div>
      {error && <div className="alert">⚠ {error}</div>}

      {/* ---------------- alertas ---------------- */}
      <div className="section-head">
        <h2>
          Alertas {upcomingAlerts.length > 0 && <span className="badge-count">{upcomingAlerts.length}</span>}
        </h2>
        <div className="settings-row">
          <label className="inline-field">
            Revisar las próximas
            <select value={alertWeeks} disabled={!isAdmin || busy !== null} onChange={(e) => changeSettings({ alertWeeks: Number(e.target.value) })}>
              {[...new Set([...ALERT_WEEK_OPTIONS, alertWeeks])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "semana" : "semanas"}
                  </option>
                ))}
            </select>
          </label>
          <label className="inline-field">
            Máximo en la oficina por día
            <select value={maxOffice} disabled={!isAdmin || busy !== null} onChange={(e) => changeSettings({ maxOffice: Number(e.target.value) })}>
              {[...new Set([...MAX_OFFICE_OPTIONS, maxOffice])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? "Sin límite" : `${n} personas`}
                  </option>
                ))}
            </select>
          </label>
        </div>
      </div>
      {upcomingAlerts.length === 0 ? (
        <div className="ok-box">
          ✅ Sin alertas en las próximas {alertWeeks} {alertWeeks === 1 ? "semana" : "semanas"}: nadie tiene home office en un feriado, todos
          cumplen su mínimo presencial{maxOffice > 0 && ` y ningún día van más de ${maxOffice} personas a la oficina`}.
        </div>
      ) : (
        <div className="alerts">
          {upcomingAlerts.map((alert) => {
            const key = alertKey(alert);
            const monday = alert.kind === "oficina-llena" ? mondayOf(alert.date) : alert.monday;
            return (
              <div key={key} className={`alert-card ${alert.kind}`}>
                {alert.kind === "oficina-llena" ? (
                  <span className="avatar avatar-md avatar-icon">🏢</span>
                ) : (
                  <span className="avatar avatar-md" style={{ background: personColor(alert.person.id, ids) }}>
                    {initials(alert.person.name)}
                  </span>
                )}
                <div className="alert-body">
                  {alert.kind === "ho-feriado" && (
                    <>
                      <div>
                        🎉 <strong>{alert.person.name}</strong> tiene home office el{" "}
                        {alert.dates.map((d, i) => (
                          <span key={d}>
                            {i > 0 && " y el "}
                            <strong>{longDay(d)}</strong> ({holidaysByDate.get(d)?.[0].name})
                          </span>
                        ))}
                        , que es feriado.
                      </div>
                      <div className="alert-actions">
                        {alert.options.length > 0 && <span className="muted small">Mover el HO a:</span>}
                        {alert.options.map(({ date: d, breaksMin }) => (
                          <button
                            key={d}
                            className={`secondary small-btn${breaksMin ? " warn-btn" : ""}`}
                            disabled={busy !== null}
                            title={breaksMin ? `Queda por debajo de su mínimo presencial: se le da el HO igual` : undefined}
                            onClick={() => giveHO(alert.person, d, `Compensa feriado ${formatDate(alert.dates[0])}`)}
                          >
                            {breaksMin && "⚠ "}
                            {shortDay(d)}
                          </button>
                        ))}
                        {alert.options.length === 0 && <span className="muted small">No le quedan días presenciales esa semana para mover el HO.</span>}
                        {isAdmin && (
                          <button className="small-btn accept-btn" disabled={busy !== null} onClick={() => acceptAlert(alert, "Pierde el HO del feriado")}>
                            ✓ Aceptar que lo pierde
                          </button>
                        )}
                      </div>
                      {alert.options.some((o) => o.breaksMin) && (
                        <div className="muted small">⚠ Moverlo lo deja por debajo de {minPresencial(alert.person)} día(s) presencial(es): sería darle el HO igual.</div>
                      )}
                    </>
                  )}
                  {alert.kind === "pocos-presenciales" && (
                    <>
                      <div>
                        ⚠ <strong>{alert.person.name}</strong> va <strong>{alert.presencial}</strong> día(s) a la oficina la semana del{" "}
                        {formatDate(alert.monday)} (mínimo {alert.required}).
                      </div>
                      <div className="alert-actions">
                        {alert.hoDays.length > 0 && <span className="muted small">Pasar a presencial:</span>}
                        {alert.hoDays.map((d) => (
                          <button key={d} className="secondary small-btn" disabled={busy !== null} onClick={() => setDay(alert.person, d, false, "Mínimo presencial")}>
                            {shortDay(d)}
                          </button>
                        ))}
                        {isAdmin && (
                          <button
                            className="small-btn accept-btn"
                            disabled={busy !== null}
                            onClick={() => acceptAlert(alert, `Permitido: ${alert.presencial} día(s) presencial(es)`)}
                          >
                            {alert.presencial === 0 ? "✓ Permitir que no vaya esta semana" : `✓ Permitir ${alert.presencial} día${alert.presencial === 1 ? "" : "s"} esta semana`}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                  {alert.kind === "oficina-llena" && (
                    <>
                      <div>
                        🏢 El <strong>{longDay(alert.date)}</strong> van <strong>{alert.office.length}</strong> personas a la oficina (máximo{" "}
                        {alert.max}).
                      </div>
                      <div className="alert-actions">
                        <span className="muted small">Pasar a home:</span>
                        {alert.office.map((p) => (
                          <button key={p.id} className="secondary small-btn" disabled={busy !== null} onClick={() => giveHO(p, alert.date, "Oficina llena")}>
                            {firstName(p.name)}
                          </button>
                        ))}
                        {isAdmin && (
                          <button className="small-btn accept-btn" disabled={busy !== null} onClick={() => acceptAlert(alert, "Permitido")}>
                            ✓ Permitir ese día
                          </button>
                        )}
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
      {acceptedAlerts.length > 0 && (
        <details className="accepted-box">
          <summary>
            ✓ {acceptedAlerts.length} alerta{acceptedAlerts.length === 1 ? "" : "s"} permitida{acceptedAlerts.length === 1 ? "" : "s"}
          </summary>
          <ul>
            {acceptedAlerts.map((a) => (
              <li key={alertKey(a)}>
                <span>{alertSummary(a)}</span>
                {isAdmin && (
                  <button className="link" disabled={busy !== null} onClick={() => undoAlert(a)}>
                    Deshacer
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* ---------------- detalle semanal ---------------- */}
      <div className="section-head">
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
        <p className="muted small hint">
          Tocá un día para cambiarlo <strong>solo para esa fecha</strong> (🏢 ↔ 🏠). Los cambios puntuales se marcan con ✎; volvé a tocarlo para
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
                const teamHO = teamHODays.get(d.date);
                return (
                  <th key={d.date} className={`day-th${d.date === today ? " today" : ""}${hol ? " hol" : ""}${teamHO && !hol ? " teamho" : ""}`}>
                    <div className="day-th-wd">{d.long}</div>
                    <div className="day-th-num">
                      {Number(d.date.slice(8))} <span>{MONTHS[Number(d.date.slice(5, 7)) - 1].slice(0, 3).toLowerCase()}</span>
                    </div>
                    {hol && <div className="th-tag th-hol">🎉 {hol[0].name}</div>}
                    {teamHO && !hol && <div className="th-tag th-teamho">🏠 {teamHO.name}</div>}
                  </th>
                );
              })}
              <th className="center">Presencial</th>
            </tr>
          </thead>
          <tbody>
            {weekChecks.map(({ person: p, days, presencial, required, alerts, accepted }) => (
              <tr key={p.id}>
                <td>
                  <div className="person-cell">
                    <span className="avatar avatar-sm" style={{ background: personColor(p.id, ids) }}>
                      {initials(p.name)}
                    </span>
                    <div>
                      <div>{p.name}</div>
                      {p.workMode !== "estandar" && <div className="mode-tag">{workModeInfo(p).short}</div>}
                    </div>
                    {alerts.length > 0 && (
                      <span className="warn-dot" title={alerts.map((a) => (a.kind === "ho-feriado" ? "HO en feriado" : "Pocos días presenciales")).join(", ")}>
                        !
                      </span>
                    )}
                  </div>
                </td>
                {days.map(({ date, r }) => {
                  const clickable = isAdmin && (r.status === "office" || r.status === "homeoffice");
                  const lost = r.status === "holiday" && r.patternHO && !r.leave && p.workMode !== "remoto";
                  return (
                    <td key={date} className="tile-cell">
                      <button
                        className={`tile tile-${r.status}${r.exception ? " tile-exc" : ""}${lost ? " tile-lost" : ""}${r.teamHO ? " tile-teamho" : ""}`}
                        disabled={!clickable || busy !== null}
                        onClick={() => clickCell(p, date, r, presencial, required)}
                        title={
                          r.exception
                            ? `Cambio puntual (le tocaba ${baseIsHO(p, date, schedule) ? "home office" : "oficina"})${r.exception.note ? ` · ${r.exception.note}` : ""}`
                            : r.teamHO
                              ? `Home office general: ${r.teamHO.name}`
                              : lost
                                ? "Feriado en su día de home office"
                                : undefined
                        }
                      >
                        {r.status === "office" && "🏢 Oficina"}
                        {r.status === "homeoffice" && (r.teamHO ? "🏠 Home · general" : "🏠 Home")}
                        {r.status === "holiday" && (lost ? "🎉 Feriado (era HO)" : "🎉 Feriado")}
                        {r.status === "leave" && `${leaveIcon(r.leave!.type)} ${r.leave!.type}`}
                        {r.exception && <span className="exc-mark">✎</span>}
                      </button>
                    </td>
                  );
                })}
                <td className="center">
                  {presencial < required && accepted.some((a) => a.kind === "pocos-presenciales") ? (
                    <span className="presencial accepted" title="Permitido por el administrador">
                      {presencial}/{required} ✓ permitido
                    </span>
                  ) : (
                    <span className={`presencial ${presencial >= required ? "ok" : "bad"}`}>
                      {presencial}/{required} {presencial >= required ? "✓" : "⚠"}
                    </span>
                  )}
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
                const full = checkOfficeFull(d.date, people, schedule, maxOffice);
                return (
                  <td
                    key={d.date}
                    className={`center small${full.alert && !full.accepted ? " over" : ""}`}
                    title={full.alert ? `Más de ${maxOffice} personas en la oficina${full.accepted ? " (permitido)" : ""}` : undefined}
                  >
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

      {/* ---------------- patrón semanal y modalidad ---------------- */}
      <div className="section-head">
        <h2>Días fijos y modalidad</h2>
      </div>
      <p className="muted small hint">
        El patrón de todas las semanas. La <strong>modalidad</strong> marca las excepciones: quien viene un solo día a la semana o hace 100% home
        office. Para un cambio de una sola fecha, usá el detalle semanal de arriba.
      </p>
      {overDays.length > 0 ? (
        <div className="alert-card oficina-llena capacity-alert">
          <span className="avatar avatar-md avatar-icon">🏢</span>
          <div className="alert-body">
            <div>
              Con los días fijos, {overDays.map((w) => `el ${w.long.toLowerCase()} van ${fixedLoads[w.n - 1]}`).join(", ")} personas a la oficina: se pasa
              del máximo de <strong>{maxOffice}</strong>.
            </div>
            <div className="muted small">Mirá la configuración recomendada abajo de la tabla.</div>
          </div>
          {!showRec && (
            <button className="secondary small-btn" onClick={() => setShowRec(true)}>
              Ver recomendación
            </button>
          )}
        </div>
      ) : fullDays.length > 0 ? (
        <div className="capacity-note">
          ⚠ Con los días fijos, {fullDays.map((w) => w.long.toLowerCase()).join(", ")} la oficina queda justo en el máximo ({maxOffice}): cualquier
          cambio puntual a presencial ese día lo supera.
        </div>
      ) : null}
      <div className="table-wrap">
        <table className="ho-table">
          <thead>
            <tr>
              <th>Persona</th>
              <th>Modalidad</th>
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
              const hoDays = effectiveHODays(p);
              const office = 5 - hoDays.length;
              const min = minPresencial(p);
              const ok = office >= min;
              return (
                <tr key={p.id}>
                  <td>
                    <div className="person-cell">
                      <span className="avatar avatar-sm" style={{ background: personColor(p.id, ids) }}>
                        {initials(p.name)}
                      </span>
                      {p.name}
                    </div>
                  </td>
                  <td>
                    <select
                      className={`mode-select mode-${p.workMode}`}
                      value={p.workMode}
                      disabled={!isAdmin || busy !== null}
                      aria-label={`Modalidad de ${p.name}`}
                      onChange={(e) => savePerson(p, { workMode: e.target.value as WorkMode })}
                    >
                      {WORK_MODES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  {WEEKDAYS.map((w) => (
                    <td key={w.n} className="center">
                      <input
                        type="checkbox"
                        aria-label={`${p.name} – ${w.long}`}
                        checked={hoDays.includes(w.n)}
                        disabled={!isAdmin || busy !== null || p.workMode === "remoto"}
                        title={p.workMode === "remoto" ? "100% home office: todos los días" : undefined}
                        onChange={() => togglePattern(p, w.n)}
                      />
                    </td>
                  ))}
                  <td className="center">
                    <span className={`presencial ${ok ? "ok" : "bad"}`} title={ok ? undefined : `Mínimo ${min} día(s) presencial(es)`}>
                      {office} {ok ? "✓" : "⚠"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="muted small" colSpan={2}>
                En la oficina {maxOffice > 0 && `(máximo ${maxOffice})`}
              </td>
              {WEEKDAYS.map((w, i) => {
                const n = fixedLoads[i];
                const cls = maxOffice > 0 && n > maxOffice ? " over" : maxOffice > 0 && n === maxOffice ? " at-max" : "";
                return (
                  <td key={w.n} className={`center small${cls}`} title={cls === " over" ? "Supera el máximo" : cls ? "Justo en el máximo" : undefined}>
                    🏢 <strong>{n}</strong>
                  </td>
                );
              })}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {specialPeople.length > 0 && (
        <p className="muted small">
          Excepciones: {specialPeople.map((p) => `${p.name} (${workModeInfo(p).short.toLowerCase()})`).join(", ")}.
        </p>
      )}

      {/* ---------------- recomendación ---------------- */}
      <div className={`card rec-card${showRec ? " open" : ""}`}>
        <div className="rec-head">
          <div>
            <h3>💡 Configuración recomendada</h3>
            <p className="muted small">
              Días fijos que cumplen el mínimo presencial de cada persona
              {maxOffice > 0 ? ` y el máximo de ${maxOffice} en la oficina` : ""}, con la menor cantidad de cambios y los días lo más parejos
              posible. Quien hace 100% home no entra en la cuenta.
            </p>
          </div>
          <button className="secondary" onClick={() => setShowRec(!showRec)}>
            {showRec ? "Ocultar" : "Ver recomendación"}
          </button>
        </div>
        {showRec &&
          (!rec.feasible ? (
            <div className="alert">
              No hay forma de respetar el máximo de {maxOffice} personas por día: con los días presenciales que necesita el equipo hace falta un
              máximo de al menos <strong>{rec.neededMax}</strong>, o pasar a alguien a "1 día presencial" o "100% home".
            </div>
          ) : rec.changes === 0 ? (
            <div className="ok-box">✅ La configuración actual ya es la recomendada: no hace falta cambiar nada.</div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="ho-table rec-table">
                  <thead>
                    <tr>
                      <th>Persona</th>
                      {WEEKDAYS.map((w) => (
                        <th key={w.n} className="center">
                          {w.short}
                        </th>
                      ))}
                      <th>Cambio</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rec.rows
                      .filter((r) => r.changed)
                      .map((r) => (
                        <tr key={r.person.id}>
                          <td>
                            <div className="person-cell">
                              <span className="avatar avatar-sm" style={{ background: personColor(r.person.id, ids) }}>
                                {initials(r.person.name)}
                              </span>
                              {r.person.name}
                            </div>
                          </td>
                          {WEEKDAYS.map((w) => {
                            const now = r.office.includes(w.n);
                            const before = r.currentOffice.includes(w.n);
                            return (
                              <td key={w.n} className={`center rec-cell${now !== before ? " diff" : ""}`}>
                                {now ? "🏢" : "🏠"}
                              </td>
                            );
                          })}
                          <td className="small">
                            {WEEKDAYS.filter((w) => r.office.includes(w.n) && !r.currentOffice.includes(w.n))
                              .map((w) => `va el ${w.long.toLowerCase()}`)
                              .concat(WEEKDAYS.filter((w) => !r.office.includes(w.n) && r.currentOffice.includes(w.n)).map((w) => `HO el ${w.long.toLowerCase()}`))
                              .join(" · ")}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="muted small">En la oficina (antes → después)</td>
                      {WEEKDAYS.map((w, i) => (
                        <td key={w.n} className={`center small${maxOffice > 0 && rec.loads[i] > maxOffice ? " over" : ""}`}>
                          {rec.currentLoads[i]} → <strong>{rec.loads[i]}</strong>
                        </td>
                      ))}
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
              {isAdmin && (
                <div className="rec-actions">
                  <span className="muted small">
                    Cambia los días fijos de {rec.changes} persona{rec.changes === 1 ? "" : "s"}. Los cambios puntuales ya cargados se mantienen.
                  </span>
                  <button disabled={busy !== null} onClick={applyRecommendation}>
                    Aplicar recomendación
                  </button>
                </div>
              )}
            </>
          ))}
      </div>

      {/* ---------------- cambios puntuales ---------------- */}
      <div className="section-head">
        <h2>Cambios puntuales cargados</h2>
      </div>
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
