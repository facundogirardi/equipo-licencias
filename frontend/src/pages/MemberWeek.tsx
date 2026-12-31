import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { toast } from "../components/Toast";
import { baseIsHO, checkWeek, effectiveHODays, exceptionId, workModeInfo, type AppData, type DayResult } from "../data";
import { addDays, currentWorkMonday, formatDate, isoWeekNumber, mondayOf, MONTHS, todayISO, WEEKDAYS } from "../dates";
import { initials, leaveIcon, personColor } from "../people";
import type { Person, User } from "../types";

/**
 * Vista "Equipo" para miembros: tabla semanal simple donde cualquier persona puede
 * modificar por excepción los días presenciales y de home office, con tabla de días fijos debajo.
 * Reglas: bloquea feriados, HO general, licencias y cupo máximo de la oficina;
 * bajar del mínimo presencial no bloquea, pero avisa que debe recuperar el día.
 */
export function MemberWeekPage({ data, currentUser }: { data: AppData; currentUser: User }) {
  const { people, holidaysByDate, teamHODays, schedule, settings, ensureYears, reloadHOExceptions } = data;
  const { maxOffice } = settings;
  const myPersonId = currentUser.personId || "";
  const today = todayISO();
  const thisMonday = currentWorkMonday(today);
  const [weekStart, setWeekStart] = useState(thisMonday);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ids = useMemo(() => people.map((p) => p.id), [people]);
  const weekDays = WEEKDAYS.map((w, i) => ({ ...w, date: addDays(weekStart, i) }));

  useEffect(() => {
    ensureYears(Number(weekStart.slice(0, 4)), Number(addDays(weekStart, 4).slice(0, 4)));
  }, [weekStart, ensureYears]);

  // tu fila primero, después el resto del equipo
  const orderedPeople = useMemo(
    () => [...people].sort((a, b) => Number(b.id === myPersonId) - Number(a.id === myPersonId)),
    [people, myPersonId],
  );
  const weekChecks = useMemo(() => orderedPeople.map((p) => checkWeek(p, weekStart, schedule)), [orderedPeople, weekStart, schedule]);
  const officeCounts = useMemo(
    () => weekDays.map((_, i) => weekChecks.filter((c) => c.days[i].r.status === "office").length),
    [weekChecks, weekDays],
  );

  async function toggleDay(p: Person, date: string, dayIdx: number, r: DayResult, presencial: number, required: number) {
    if (r.status !== "office" && r.status !== "homeoffice") return;
    if (holidaysByDate.has(date) || teamHODays.has(date)) return;

    const toHO = r.status === "office";
    setError(null);

    if (!toHO && maxOffice > 0 && officeCounts[dayIdx] >= maxOffice) {
      setError(`No hay lugar disponible en la oficina el ${WEEKDAYS[dayIdx].long.toLowerCase()} ${formatDate(date).slice(0, 5)} (máximo ${maxOffice}).`);
      return;
    }

    setBusy(`${p.id}_${date}`);
    try {
      if (toHO === baseIsHO(p, date, schedule)) {
        if (schedule.exceptions.has(exceptionId(p.id, date))) {
          await api.deleteHOException(exceptionId(p.id, date));
        }
      } else {
        await api.saveHOException({ personId: p.id, date, homeOffice: toHO, note: "Cambio puntual" });
      }
      await reloadHOExceptions();
      if (toHO && presencial - 1 < required) {
        const faltan = required - (presencial - 1);
        toast(`${p.name} quedó con ${presencial - 1}/${required} presencial: debe recuperar ${faltan} día${faltan === 1 ? "" : "s"}.`, "info");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Equipo</h1>
          <p className="muted">
            Tocá cualquier día para cambiarlo <strong>por excepción</strong> en esta semana (🏢 ↔ 🏠). Respeta el mínimo presencial de cada persona
            {maxOffice > 0 ? ` y el máximo de ${maxOffice} lugares en la oficina` : ""}.
          </p>
        </div>
      </div>

      {error && <div className="alert">⚠ {error}</div>}
      {settings.modeEffectiveFrom && settings.modeEffectiveFrom > today && (
        <div className="effective-banner">
          <span className="effective-banner-icon" aria-hidden="true">📅</span>
          <span>
            La modalidad presencial / home office definida rige a partir del <strong>{formatDate(settings.modeEffectiveFrom)}</strong>.
          </span>
        </div>
      )}
      {weekChecks
        .filter((c) => c.presencial < c.required)
        .map((c) => {
          const faltan = c.required - c.presencial;
          return (
            <div key={c.person.id} className="capacity-note">
              ⚠ <strong>{c.person.name}</strong> va {c.presencial} de {c.required} día(s) presencial(es) esta semana: debe recuperar{" "}
              <strong>
                {faltan} día{faltan === 1 ? "" : "s"}
              </strong>
              .
            </div>
          );
        })}

      <div className="section-head">
        <h2>
          <span className="week-num-pill">Sem. {isoWeekNumber(weekStart)}</span>
          {formatDate(weekDays[0].date)} al {formatDate(weekDays[4].date)}
          {weekStart === thisMonday && (
            <span className="pill pill-now">{mondayOf(today) === thisMonday ? "esta semana" : "próxima semana"}</span>
          )}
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

      {maxOffice > 0 && (
        <p className="muted small hint">
          <strong>Lugares libres en la oficina:</strong>{" "}
          {weekDays
            .map((d, i) => {
              if (holidaysByDate.has(d.date)) return `${d.short}: feriado`;
              const free = Math.max(0, maxOffice - officeCounts[i]);
              return `${d.short}: ${free === 0 ? "0 (lleno)" : `${free} ${free === 1 ? "libre" : "libres"}`}`;
            })
            .join(" · ")}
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
            {weekChecks.map(({ person: p, days, presencial, required }) => {
              const isMe = p.id === myPersonId;
              return (
                <tr key={p.id} className={isMe ? "is-me-row" : undefined}>
                  <td>
                    <div className="person-cell">
                      <span className="avatar avatar-sm" style={{ background: personColor(p.id, ids) }}>
                        {initials(p.name)}
                      </span>
                      <div>
                        <div>
                          {p.name} {isMe && <span className="me-tag">Vos</span>}
                        </div>
                        {p.workMode !== "estandar" && <div className="mode-tag">{workModeInfo(p).short}</div>}
                      </div>
                    </div>
                  </td>
                  {days.map(({ date, r }, i) => {
                    const isFull = maxOffice > 0 && officeCounts[i] >= maxOffice;
                    const isLockedDay = holidaysByDate.has(date) || teamHODays.has(date);
                    const canClick = (r.status === "office" || r.status === "homeoffice") && !isLockedDay;
                    const blockedByCap = canClick && r.status === "homeoffice" && isFull;
                    return (
                      <td key={date} className="tile-cell">
                        <button
                          className={`tile tile-${r.status}${r.exception ? " tile-exc" : ""}${r.teamHO ? " tile-teamho" : ""}`}
                          disabled={!canClick || busy !== null}
                          onClick={() => toggleDay(p, date, i, r, presencial, required)}
                          title={
                            teamHODays.has(date)
                              ? `Home office general: ${teamHODays.get(date)!.name} (solo un administrador puede modificarlo)`
                              : holidaysByDate.has(date)
                                ? "Feriado (no editable)"
                                : blockedByCap
                                  ? `Oficina llena (${officeCounts[i]}/${maxOffice})`
                                  : r.exception
                                    ? `Cambio puntual (le tocaba ${baseIsHO(p, date, schedule) ? "home office" : "oficina"})`
                                    : canClick
                                      ? r.status === "office"
                                        ? "Clic para pasar a home office"
                                        : "Clic para pasar a presencial"
                                      : undefined
                          }
                        >
                          {r.status === "office" && "🏢 Oficina"}
                          {r.status === "homeoffice" && (r.teamHO ? "🏠 Home · general" : "🏠 Home")}
                          {r.status === "holiday" && "🎉 Feriado"}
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
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="muted small">En la oficina {maxOffice > 0 && `(máx. ${maxOffice})`}</td>
              {weekDays.map((d, i) => {
                const count = officeCounts[i];
                const full = maxOffice > 0 && count >= maxOffice;
                const over = maxOffice > 0 && count > maxOffice;
                return (
                  <td key={d.date} className={`center small${over ? " over" : full ? " at-max" : ""}`}>
                    {holidaysByDate.has(d.date) ? (
                      <span className="muted">—</span>
                    ) : (
                      <>
                        <div>
                          🏢 <strong>{count}</strong>
                          {maxOffice > 0 && <span className="muted">/{maxOffice}</span>}
                        </div>
                        {maxOffice > 0 && (
                          <div className="muted">
                            {(() => {
                              const free = Math.max(0, maxOffice - count);
                              return free === 0 ? "Lleno" : `${free} ${free === 1 ? "libre" : "libres"}`;
                            })()}
                          </div>
                        )}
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

      {/* ---------------- cuadro de días fijos reales ---------------- */}
      <div className="section-head">
        <h2>Días fijos (habituales)</h2>
      </div>
      <p className="muted small hint">
        El esquema real de todas las semanas, sin contar los cambios puntuales de arriba.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Persona</th>
              <th>Modalidad</th>
              <th>Presencial (fijo)</th>
              <th>Home office (fijo)</th>
            </tr>
          </thead>
          <tbody>
            {orderedPeople.map((p) => {
              const hoDays = effectiveHODays(p);
              const officeDays = WEEKDAYS.filter((w) => !hoDays.includes(w.n));
              const fixedHO = WEEKDAYS.filter((w) => hoDays.includes(w.n));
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
                    <span className={`pill pill-mode-${p.workMode}`}>{workModeInfo(p).short}</span>
                  </td>
                  <td>
                    {officeDays.length === 0 ? (
                      <span className="muted">—</span>
                    ) : (
                      officeDays.map((w) => (
                        <span key={w.n} className="pill pill-office">
                          {w.short}
                        </span>
                      ))
                    )}
                  </td>
                  <td>
                    {fixedHO.length === 0 ? (
                      <span className="muted">—</span>
                    ) : (
                      fixedHO.map((w) => (
                        <span key={w.n} className="pill pill-mode-remoto">
                          {w.short}
                        </span>
                      ))
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
