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
  const [showWithMe, setShowWithMe] = useState(false);
  const today = todayISO();
  // vista semanal por defecto; "cursor" es cualquier día de la semana o del mes que se mira
  const [view, setView] = useState<View>("semana");
  const [cursor, setCursor] = useState(today);
  const [personFilter, setPersonFilter] = useState("");
  const [selected, setSelected] = useState(today);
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
    setCursor(today);
    setSelected(today);
  };
  const isCurrent = view === "semana" ? weekStart === mondayOf(today) : cursor.slice(0, 7) === today.slice(0, 7);
  const weekDays = eachDay(weekStart, addDays(weekStart, 4));
  const maxOffice = settings.maxOffice;

  const mePerson = useMemo(() => people.find((p) => p.id === myPersonId), [people, myPersonId]);
  // próximos días hábiles en los que mePerson va a la oficina (2 semanas laborales)
  const withMeDays = useMemo(() => {
    if (!mePerson || !showWithMe) return [];
    const start = currentWorkMonday(today);
    const out: { date: string; coworkers: Person[] }[] = [];
    for (let w = 0; w < 2; w++) {
      const m = addDays(start, w * 7);
      for (let i = 0; i < 5; i++) {
        const date = addDays(m, i);
        if (date < today) continue;
        if (dayStatus(date, mePerson, schedule).status !== "office") continue;
        const coworkers = people.filter((p) => p.id !== mePerson.id && dayStatus(date, p, schedule).status === "office");
        out.push({ date, coworkers });
      }
    }
    return out;
  }, [mePerson, showWithMe, today, people, schedule]);

  // aseguramos feriados para la próxima semana si abre "Quién viene conmigo"
  useEffect(() => {
    if (!showWithMe) return;
    const start = currentWorkMonday(today);
    ensureYears(Number(start.slice(0, 4)), Number(addDays(start, 11).slice(0, 4)));
  }, [showWithMe, today, ensureYears]);

  const sel = info(selected);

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
        {mePerson && (
          <button type="button" className="withme-btn" onClick={() => setShowWithMe(true)}>
            Quién viene conmigo
          </button>
        )}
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
                          <li key={person.id} className={isMe(person) ? "is-me" : undefined} title={`${leave.type} (${formatDate(leave.from)} – ${formatDate(leave.to)})`}>
                            <Avatar person={person} color={color(person)} />
                            <span className="wk-name">{person.name}</span>
                            {isMe(person) && <span className="me-tag">Vos</span>}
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
                  {!isWeekend(date) && !isHol && d.office.length + d.ho.length > 0 && (
                    <div className="cal-counts">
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
                      className={`leave-bar${contPrev ? " cont-prev" : ""}${contNext ? " cont-next" : ""}${isMe(person) ? " is-me" : ""}`}
                      style={{ background: color(person) }}
                      title={`${person.name}: ${leave.type} (${formatDate(leave.from)} – ${formatDate(leave.to)})`}
                    >
                      {leaveIcon(leave.type)} {firstName(person.name)}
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
                        {leaveIcon(leave.type)} {leave.type} · hasta {formatDate(leave.to)}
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
      {showWithMe && mePerson && (
        <div className="modal-backdrop" onClick={() => setShowWithMe(false)}>
          <div className="modal withme-modal" role="dialog" aria-modal="true" aria-label="Quién viene conmigo" onClick={(e) => e.stopPropagation()}>
            <div className="withme-head">
              <div>
                <h2>Quién viene conmigo</h2>
                <p className="muted small">Tus próximos días presenciales (próximas 2 semanas laborales).</p>
              </div>
              <button type="button" className="secondary small-btn" onClick={() => setShowWithMe(false)}>
                Cerrar
              </button>
            </div>
            {mePerson.workMode === "remoto" ? (
              <p className="muted">Tenés modalidad <strong>100% home office</strong>: no tenés días presenciales cargados.</p>
            ) : withMeDays.length === 0 ? (
              <p className="muted">No tenés días presenciales programados en las próximas 2 semanas.</p>
            ) : (
              <div className="withme-list">
                {withMeDays.map(({ date, coworkers }) => (
                  <div key={date} className={`withme-day${date === today ? " today" : ""}`}>
                    <div className="withme-day-head">
                      <div>
                        <span className="week-num-pill">Sem. {isoWeekNumber(date)}</span>{" "}
                        <strong>
                          {WEEKDAY_NAMES[isoWeekday(date)]} {formatDate(date).slice(0, 5)}
                        </strong>
                        {date === today && <span className="wk-today-badge">Hoy</span>}
                      </div>
                      <span className="small muted">
                        {coworkers.length + 1} en la oficina{maxOffice > 0 ? ` / ${maxOffice}` : ""}
                      </span>
                    </div>
                    {coworkers.length === 0 ? (
                      <p className="small muted">Vas solo/a a la oficina ese día.</p>
                    ) : (
                      <div className="withme-chips">
                        {coworkers.map((p) => (
                          <span key={p.id} className="withme-chip">
                            <Avatar person={p} color={color(p)} />
                            {p.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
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
