import { useEffect, useMemo, useState, type ReactNode } from "react";
import { dayStatus, type AppData } from "../data";
import { addDays, currentWorkMonday, eachDay, formatDate, isoWeekday, isoWeekNumber, isWeekend, mondayOf, MONTHS, todayISO, toISO, WEEKDAY_NAMES } from "../dates";
import { firstName, initials, leaveIcon, personColor } from "../people";
import { IconChevronLeft, IconChevronRight, IconHoliday, IconHome, IconLeave, IconOffice } from "../components/Icons";
import type { Leave, Person, User } from "../types";

interface DayInfo {
  date: string;
  holidays: { name: string; type: string }[];
  /** día de home office general (decisión del jefe) */
  teamHO?: { name: string };
  leave: { person: Person; leave: Leave }[];
  ho: Person[];
  office: Person[];
}

function Avatar({ person, color, size = "sm", title }: { person: Person; color: string; size?: "sm" | "md"; title?: string }) {
  return (
    <span className={`avatar avatar-${size}`} style={{ background: color }} title={title ?? person.name}>
      {initials(person.name)}
    </span>
  );
}

type View = "semana" | "mes";

const shortMonth = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3).toLowerCase();

/** "21 – 25 dic 2026" o, si la semana cruza de mes, "28 dic – 1 ene 2027". */
function weekTitle(monday: string): string {
  const friday = addDays(monday, 4);
  const d = (iso: string) => Number(iso.slice(8));
  if (monday.slice(0, 7) === friday.slice(0, 7)) return `${d(monday)} – ${d(friday)} ${shortMonth(friday)} ${friday.slice(0, 4)}`;
  const y = monday.slice(0, 4) === friday.slice(0, 4) ? "" : ` ${monday.slice(0, 4)}`;
  return `${d(monday)} ${shortMonth(monday)}${y} – ${d(friday)} ${shortMonth(friday)} ${friday.slice(0, 4)}`;
}

export function CalendarPage({ data, currentUser }: { data: AppData; currentUser?: User }) {
  const myPersonId = currentUser?.personId || "";
  const isMe = (p: Person) => !!myPersonId && p.id === myPersonId;
  const today = todayISO();
  const defaultDate = isWeekend(today) ? currentWorkMonday(today) : today;
  // vista semanal por defecto; en fin de semana arranca en la próxima semana laboral
  const [view, setView] = useState<View>("semana");
  const [cursor, setCursor] = useState(defaultDate);
  const [personFilter, setPersonFilter] = useState("");
  const [selected, setSelected] = useState(defaultDate);
  const { ensureYears, people, holidaysByDate, teamHODays, schedule, settings } = data;
  const year = Number(cursor.slice(0, 4));
  const month = Number(cursor.slice(5, 7)) - 1; // 0-11
  const weekStart = mondayOf(cursor);

  useEffect(() => {
    ensureYears(year);
    if (view === "semana") ensureYears(Number(addDays(weekStart, 6).slice(0, 4)));
    if (month === 0) ensureYears(year - 1);
    if (month === 11) ensureYears(year + 1);
  }, [year, month, view, weekStart, ensureYears]);

  const ids = useMemo(() => people.map((p) => p.id), [people]);
  const color = (p: Person) => personColor(p.id, ids);
  const visiblePeople = personFilter ? people.filter((p) => p.id === personFilter) : people;
  const monthPrefix = toISO(new Date(year, month, 1)).slice(0, 7);

  const days = useMemo(() => {
    const first = toISO(new Date(year, month, 1));
    const last = toISO(new Date(year, month + 1, 0));
    return eachDay(mondayOf(first), addDays(mondayOf(last), 6)).filter((d) => !isWeekend(d));
  }, [year, month]);

  const info = (date: string): DayInfo => {
    const d: DayInfo = { date, holidays: holidaysByDate.get(date) ?? [], teamHO: teamHODays.get(date), leave: [], ho: [], office: [] };
    for (const p of visiblePeople) {
      const s = dayStatus(date, p, schedule);
      if (s.status === "leave") d.leave.push({ person: p, leave: s.leave! });
      else if (s.status === "homeoffice") d.ho.push(p);
      else if (s.status === "office") d.office.push(p);
    }
    return d;
  };

  // ---- indicadores ----
  const todayInfo = info(today);
  const nextHoliday = useMemo(() => {
    const dates = [...holidaysByDate.keys()].filter((d) => d > today).sort();
    return dates.length ? { date: dates[0], name: holidaysByDate.get(dates[0])![0].name } : null;
  }, [holidaysByDate, today]);
  const daysTo = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today)) / 86_400_000);
  const monthDays = days.filter((d) => d.startsWith(monthPrefix));
  const holidaysInMonth = monthDays.filter((d) => holidaysByDate.has(d)).length;
  const peopleOnLeaveInMonth = new Set(
    schedule.leaves
      .filter((l) => l.from.slice(0, 7) <= monthPrefix && l.to.slice(0, 7) >= monthPrefix)
      .filter((l) => (personFilter ? l.personId === personFilter : people.some((p) => p.id === l.personId)))
      .map((l) => l.personId),
  ).size;

  const move = (delta: number) => {
    if (view === "semana") setCursor(addDays(weekStart, delta * 7));
    else setCursor(toISO(new Date(year, month + delta, 1)));
  };
  const goToday = () => {
    setCursor(defaultDate);
    setSelected(defaultDate);
  };
  const isCurrent = view === "semana" ? weekStart === currentWorkMonday(today) : cursor.slice(0, 7) === defaultDate.slice(0, 7);
  const weekDays = eachDay(weekStart, addDays(weekStart, 4));
  const maxOffice = settings.maxOffice;

  const sel = info(selected);

  // excepciones cargadas por miembros visibles en la semana/mes actual
  const visibleDateSet = useMemo(() => new Set(view === "semana" ? weekDays : days), [view, weekDays, days]);
  const memberChanges = useMemo(
    () =>
      data.hoExceptions.filter(
        (e) =>
          e.note === "Cambio puntual" &&
          visibleDateSet.has(e.date) &&
          people.some((p) => p.id === e.personId),
      ),
    [data.hoExceptions, visibleDateSet, people],
  );

  return (
    <section>
      <div className="cal-toolbar">
        <div className="cal-title">
          <button className="round" onClick={() => move(-1)} aria-label={view === "semana" ? "Semana anterior" : "Mes anterior"}>
            <IconChevronLeft width={18} height={18} />
          </button>
          {view === "semana" ? (
            <h1 className="week-title">
              <span className="week-num-pill">Sem. {isoWeekNumber(weekStart)}</span>
              <span>{weekTitle(weekStart)}</span>
            </h1>
          ) : (
            <h1>
              {MONTHS[month]} <span className="muted-strong">{year}</span>
            </h1>
          )}
          <button className="round" onClick={() => move(1)} aria-label={view === "semana" ? "Semana siguiente" : "Mes siguiente"}>
            <IconChevronRight width={18} height={18} />
          </button>
          <button className="secondary" onClick={goToday} disabled={isCurrent && selected === today}>
            Hoy
          </button>
        </div>
        <div className="segmented small-seg" role="tablist" aria-label="Vista del calendario">
          {(["semana", "mes"] as View[]).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "on" : ""} onClick={() => setView(v)}>
              {v === "semana" ? "Semana" : "Mes"}
            </button>
          ))}
        </div>
        <select value={personFilter} onChange={(e) => setPersonFilter(e.target.value)}>
          <option value="">👥 Todo el equipo</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <div className="stats">
        <div className="stat stat-ho">
          <div className="stat-icon">
            <IconHome width={20} height={20} />
          </div>
          <div>
            <div className="stat-value">{todayInfo.ho.length}</div>
            <div className="stat-label">en home office hoy</div>
          </div>
        </div>
        <div className="stat stat-office">
          <div className="stat-icon">
            <IconOffice width={20} height={20} />
          </div>
          <div>
            <div className="stat-value">{todayInfo.office.length}</div>
            <div className="stat-label">en la oficina hoy</div>
          </div>
        </div>
        <div className="stat stat-leave">
          <div className="stat-icon">
            <IconLeave width={20} height={20} />
          </div>
          <div>
            <div className="stat-value">{todayInfo.leave.length}</div>
            <div className="stat-label">de licencia hoy · {peopleOnLeaveInMonth} en {MONTHS[month].toLowerCase()}</div>
          </div>
        </div>
        <div className="stat stat-holiday">
          <div className="stat-icon">
            <IconHoliday width={20} height={20} />
          </div>
          <div>
            {nextHoliday ? (
              <>
                <div className="stat-value">
                  {daysTo(nextHoliday.date) === 1 ? "mañana" : `en ${daysTo(nextHoliday.date)} días`}
                </div>
                <div className="stat-label" title={nextHoliday.name}>
                  próximo feriado: {nextHoliday.name} ({formatDate(nextHoliday.date)})
                </div>
              </>
            ) : (
              <div className="stat-label">{holidaysInMonth} feriado(s) este mes</div>
            )}
          </div>
        </div>
      </div>

      {people.length === 0 && (
        <p className="muted">Todavía no hay personas cargadas. El administrador las agrega en la pestaña <a href="#equipo">Equipo</a>.</p>
      )}

      {settings.modeEffectiveFrom && settings.modeEffectiveFrom > today && (
        <div className="effective-banner">
          <span className="effective-banner-icon" aria-hidden="true">📅</span>
          <span>
            La modalidad presencial / home office definida rige a partir del <strong>{formatDate(settings.modeEffectiveFrom)}</strong>.
          </span>
        </div>
      )}

      {!data.isAdmin && memberChanges.length > 0 && (
        <div className="capacity-note member-changes-banner">
          ✎ Esta {view === "semana" ? "semana" : "mes"} tiene{" "}
          <strong>{memberChanges.length}</strong> cambio{memberChanges.length === 1 ? "" : "s"} puntual{memberChanges.length === 1 ? "" : "es"} cargado{memberChanges.length === 1 ? "" : "s"} por miembros:{" "}
          {memberChanges
            .slice(0, 6)
            .map(
              (e) =>
                `${firstName(data.personName(e.personId))} (${WEEKDAY_NAMES[isoWeekday(e.date)].slice(0, 3)} ${e.date.slice(8)}/${e.date.slice(5, 7)} → ${e.homeOffice ? "Home" : "Ofi"})`,
            )
            .join(", ")}
          {memberChanges.length > 6 && ` y ${memberChanges.length - 6} más`}.
        </div>
      )}

      {view === "semana" && (
        <div className="week-view">
          {weekDays.map((date) => {
            const d = info(date);
            const weekend = isWeekend(date);
            const isHol = d.holidays.length > 0;
            const over = maxOffice > 0 && d.office.length > maxOffice;
            const cls = ["wk-day", weekend && "weekend", isHol && "holiday", !isHol && !weekend && d.teamHO && "teamho", date === today && "today"]
              .filter(Boolean)
              .join(" ");
            return (
              <div key={date} className={cls}>
                <div className="wk-head">
                  <div className="wk-head-top">
                    <span className="wk-wd">{WEEKDAY_NAMES[isoWeekday(date)].slice(0, weekend ? 3 : 20)}</span>
                    {date === today && !weekend && <span className="wk-today-badge">Hoy</span>}
                  </div>
                  <div className="wk-head-date">
                    <span className="wk-num">{Number(date.slice(8))}</span>
                    {!weekend && <span className="wk-month">{shortMonth(date)}</span>}
                  </div>
                  {!weekend && !isHol && d.office.length + d.ho.length > 0 && (
                    <div
                      className="occupancy wk-occ"
                      title={`Oficina: ${d.office.length} · Home office: ${d.ho.length}`}
                    >
                      <span className="occ-office" style={{ flexGrow: d.office.length }} />
                      <span className="occ-ho" style={{ flexGrow: d.ho.length }} />
                    </div>
                  )}
                </div>
                {d.holidays.map((h) => (
                  <div key={h.name} className="holiday-ribbon wrap" title={h.name}>
                    🎉 {h.name}
                  </div>
                ))}
                {!isHol && !weekend && d.teamHO && (
                  <div className="teamho-ribbon wrap" title={`Home office general: ${d.teamHO.name}`}>
                    🏠 {d.teamHO.name}
                  </div>
                )}
                {!weekend && !isHol && (
                  <div className="wk-body">
                    {d.leave.length > 0 && (
                      <WeekGroup kind="leave" icon="🌴" title="Licencia" count={d.leave.length}>
                        {d.leave.map(({ person, leave }) => (
                          <li
                            key={person.id}
                            className={[isMe(person) && "is-me", leave.unofficial && "unofficial"].filter(Boolean).join(" ") || undefined}
                            title={`${leave.type}${leave.unofficial ? " (no confirmada/estimada)" : ""} (${formatDate(leave.from)} – ${formatDate(leave.to)})`}
                          >
                            <Avatar person={person} color={color(person)} />
                            <span className="wk-name">{person.name}</span>
                            {isMe(person) && <span className="me-tag">Vos</span>}
                            {leave.unofficial && <span className="pill pill-unofficial pill-xs">No confirmada/estimada</span>}
                            <span className="wk-tag">{leaveIcon(leave.type)}</span>
                          </li>
                        ))}
                      </WeekGroup>
                    )}
                    <WeekGroup kind="office" icon="🏢" title="Oficina" count={d.office.length} extra={maxOffice > 0 ? `/${maxOffice}` : undefined} over={over}>
                      {d.office.map((p) => (
                        <li key={p.id} className={isMe(p) ? "is-me" : undefined}>
                          <Avatar person={p} color={color(p)} />
                          <span className="wk-name">{p.name}</span>
                          {isMe(p) && <span className="me-tag">Vos</span>}
                        </li>
                      ))}
                    </WeekGroup>
                    <WeekGroup kind="ho" icon="🏠" title="Home" count={d.ho.length}>
                      {d.ho.map((p) => (
                        <li key={p.id} className={isMe(p) ? "is-me" : undefined}>
                          <Avatar person={p} color={color(p)} />
                          <span className="wk-name">{p.name}</span>
                          {isMe(p) && <span className="me-tag">Vos</span>}
                        </li>
                      ))}
                    </WeekGroup>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {view === "mes" && (
      <div className="cal-layout">
        <div className="calendar">
          {["Lun", "Mar", "Mié", "Jue", "Vie"].map((d) => (
            <div key={d} className="cal-head">
              {d}
            </div>
          ))}
          {days.map((date) => {
            const d = info(date);
            const inMonth = date.startsWith(monthPrefix);
            const isHol = d.holidays.length > 0;
            const cls = [
              "cal-day",
              !inMonth && "out",
              isWeekend(date) && "weekend",
              isHol && "holiday",
              !isHol && !isWeekend(date) && d.teamHO && "teamho",
              date === today && "today",
              date === selected && "selected",
            ]
              .filter(Boolean)
              .join(" ");
            const wd = isoWeekday(date);
            return (
              <button key={date} className={cls} onClick={() => setSelected(date)} aria-label={formatDate(date)}>
                <div className="cal-day-top">
                  <div className="cal-day-left">
                    <span className="cal-num">{Number(date.slice(8))}</span>
                    {wd === 1 && (
                      <span className="cal-week-num" title={`Semana ${isoWeekNumber(date)}`}>
                        S{isoWeekNumber(date)}
                      </span>
                    )}
                  </div>
                  {!isWeekend(date) && !isHol && (d.office.length + d.ho.length + d.leave.length > 0) && (
                    <div className="cal-counts">
                      {d.leave.length > 0 && (
                        <span className="mini-count mini-leave" title={`${d.leave.length} de licencia`}>
                          Lic {d.leave.length}
                        </span>
                      )}
                      {d.office.length > 0 && (
                        <span
                          className={`mini-count mini-office${maxOffice > 0 && d.office.length > maxOffice ? " over" : ""}`}
                          title={`${d.office.length} en la oficina`}
                        >
                          Ofi {d.office.length}
                        </span>
                      )}
                      {d.ho.length > 0 && (
                        <span className="mini-count mini-ho" title={`${d.ho.length} en home office`}>
                          HO {d.ho.length}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                {d.holidays.map((h) => (
                  <div key={h.name} className="holiday-ribbon" title={h.name}>
                    🎉 {h.name}
                  </div>
                ))}
                {!isHol && !isWeekend(date) && d.teamHO && (
                  <div className="teamho-ribbon" title={`Home office general: ${d.teamHO.name}`}>
                    🏠 {d.teamHO.name}
                  </div>
                )}
                {d.leave.map(({ person, leave }) => {
                  const contPrev = date !== leave.from && wd !== 1;
                  const contNext = date !== leave.to && wd !== 7;
                  return (
                    <div
                      key={person.id}
                      className={`leave-bar${contPrev ? " cont-prev" : ""}${contNext ? " cont-next" : ""}${isMe(person) ? " is-me" : ""}${leave.unofficial ? " unofficial" : ""}`}
                      style={{ background: color(person) }}
                      title={`${person.name}: ${leave.type}${leave.unofficial ? " (no confirmada/estimada)" : ""} (${formatDate(leave.from)} – ${formatDate(leave.to)})`}
                    >
                      {leaveIcon(leave.type)} {firstName(person.name)}
                      {leave.unofficial ? " *" : ""}
                    </div>
                  );
                })}
                {d.ho.length > 0 && (
                  <div className="avatars">
                    {d.ho.slice(0, 5).map((p) => (
                      <Avatar key={p.id} person={p} color={color(p)} title={`${p.name} · home office`} />
                    ))}
                    {d.ho.length > 5 && <span className="avatar avatar-sm avatar-more">+{d.ho.length - 5}</span>}
                  </div>
                )}
                {d.ho.length + d.office.length > 0 && (
                  <div className="occupancy" title={`🏢 ${d.office.length} en la oficina · 🏠 ${d.ho.length} en home office`}>
                    <span className="occ-office" style={{ flexGrow: d.office.length }} />
                    <span className="occ-ho" style={{ flexGrow: d.ho.length }} />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <aside className="day-panel">
          <div className="day-panel-date">
            <div className="day-panel-wd">{WEEKDAY_NAMES[isoWeekday(selected)]}</div>
            <div className="day-panel-num">{formatDate(selected)}</div>
            {selected === today && <span className="pill">Hoy</span>}
          </div>

          {sel.holidays.map((h) => (
            <div key={h.name} className="panel-holiday">
              🎉 <strong>{h.name}</strong>
              <div className="small">{h.type === "extra" ? "Feriado del equipo" : `Feriado ${h.type}`}</div>
            </div>
          ))}

          {!isWeekend(selected) && sel.holidays.length === 0 && sel.teamHO && (
            <div className="panel-teamho">
              🏠 <strong>Home office general</strong>
              <div className="small">{sel.teamHO.name}</div>
            </div>
          )}

          {isWeekend(selected) && sel.holidays.length === 0 && <p className="muted">Fin de semana 😎</p>}

          {!isWeekend(selected) && sel.holidays.length === 0 && (
            <>
              <PanelGroup title="De licencia" icon="🌴" empty="Nadie de licencia">
                {sel.leave.map(({ person, leave }) => (
                  <li key={person.id} className={isMe(person) ? "is-me" : undefined}>
                    <Avatar person={person} color={color(person)} size="md" />
                    <div>
                      <div>
                        {person.name} {isMe(person) && <span className="me-tag">Vos</span>}
                      </div>
                      <div className="small muted">
                        {leaveIcon(leave.type)} {leave.type}
                        {leave.unofficial && <> · <strong>No confirmada/estimada</strong></>}
                        {" "}· hasta {formatDate(leave.to)}
                      </div>
                    </div>
                  </li>
                ))}
              </PanelGroup>
              <PanelGroup title="Home office" icon="🏠" empty="Nadie en home office">
                {sel.ho.map((p) => (
                  <li key={p.id} className={isMe(p) ? "is-me" : undefined}>
                    <Avatar person={p} color={color(p)} size="md" />
                    <div>
                      {p.name} {isMe(p) && <span className="me-tag">Vos</span>}
                    </div>
                  </li>
                ))}
              </PanelGroup>
              <PanelGroup title="En la oficina" icon="🏢" empty="Nadie en la oficina">
                {sel.office.map((p) => (
                  <li key={p.id} className={isMe(p) ? "is-me" : undefined}>
                    <Avatar person={p} color={color(p)} size="md" />
                    <div>
                      {p.name} {isMe(p) && <span className="me-tag">Vos</span>}
                    </div>
                  </li>
                ))}
              </PanelGroup>
            </>
          )}
        </aside>
      </div>
      )}

      <div className="cal-legend-bar" aria-label="Referencias del calendario">
        <span className="legend-dot"><i className="dot dot-office" /> Oficina</span>
        <span className="legend-dot"><i className="dot dot-ho" /> Home office</span>
        <span className="legend-dot"><i className="dot dot-leave" /> Licencia</span>
        <span className="legend-dot"><i className="dot dot-holiday" /> Feriado</span>
        <span className="legend-dot"><i className="dot dot-teamho" /> HO general</span>
      </div>

      {people.length > 0 && (
        <div className="team-legend">
          {people.map((p) => (
            <button
              key={p.id}
              className={`legend-person${personFilter === p.id ? " active" : ""}${isMe(p) ? " is-me" : ""}`}
              onClick={() => setPersonFilter(personFilter === p.id ? "" : p.id)}
              title="Filtrar el calendario por esta persona"
            >
              <Avatar person={p} color={color(p)} /> {p.name}
              {isMe(p) && <span className="me-tag">Vos</span>}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function WeekGroup({ kind, icon, title, count, extra, over, children }: { kind: "office" | "ho" | "leave"; icon: string; title: string; count: number; extra?: string; over?: boolean; children: ReactNode[] }) {
  return (
    <div className={`wk-group wk-group-${kind}${over ? " over" : ""}`}>
      <div className="wk-group-title">
        <span>{icon} {title}</span>
        <span className="count" title={over ? "Más personas que el máximo de la oficina" : undefined}>
          {count}
          {extra}
        </span>
      </div>
      {children.length === 0 ? <p className="small muted">—</p> : <ul>{children}</ul>}
    </div>
  );
}

function PanelGroup({ title, icon, empty, children }: { title: string; icon: string; empty: string; children: ReactNode[] }) {
  return (
    <div className="panel-group">
      <div className="panel-group-title">
        {icon} {title} <span className="count">{children.length}</span>
      </div>
      {children.length === 0 ? <p className="small muted">{empty}</p> : <ul>{children}</ul>}
    </div>
  );
}
