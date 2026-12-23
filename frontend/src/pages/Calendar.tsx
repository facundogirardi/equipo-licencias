import { useEffect, useMemo, useState, type ReactNode } from "react";
import { dayStatus, type AppData } from "../data";
import { addDays, eachDay, formatDate, isoWeekday, isWeekend, mondayOf, MONTHS, todayISO, toISO, WEEKDAY_NAMES } from "../dates";
import { firstName, initials, leaveIcon, personColor } from "../people";
import type { Leave, Person } from "../types";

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

export function CalendarPage({ data }: { data: AppData }) {
  const now = new Date();
  const today = todayISO();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth()); // 0-11
  const [personFilter, setPersonFilter] = useState("");
  const [selected, setSelected] = useState(today);
  const { ensureYears, people, leaves, holidaysByDate, teamHODays, schedule } = data;

  useEffect(() => {
    ensureYears(year);
    if (month === 0) ensureYears(year - 1);
    if (month === 11) ensureYears(year + 1);
  }, [year, month, ensureYears]);

  const ids = useMemo(() => people.map((p) => p.id), [people]);
  const color = (p: Person) => personColor(p.id, ids);
  const visiblePeople = personFilter ? people.filter((p) => p.id === personFilter) : people;
  const monthPrefix = toISO(new Date(year, month, 1)).slice(0, 7);

  const days = useMemo(() => {
    const first = toISO(new Date(year, month, 1));
    const last = toISO(new Date(year, month + 1, 0));
    return eachDay(mondayOf(first), addDays(mondayOf(last), 6));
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
    leaves
      .filter((l) => l.from.slice(0, 7) <= monthPrefix && l.to.slice(0, 7) >= monthPrefix)
      .filter((l) => (personFilter ? l.personId === personFilter : people.some((p) => p.id === l.personId)))
      .map((l) => l.personId),
  ).size;

  const move = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };
  const goToday = () => {
    setYear(now.getFullYear());
    setMonth(now.getMonth());
    setSelected(today);
  };

  const sel = info(selected);

  return (
    <section>
      <div className="cal-toolbar">
        <div className="cal-title">
          <button className="round" onClick={() => move(-1)} aria-label="Mes anterior">‹</button>
          <h1>
            {MONTHS[month]} <span className="muted-strong">{year}</span>
          </h1>
          <button className="round" onClick={() => move(1)} aria-label="Mes siguiente">›</button>
          <button className="secondary" onClick={goToday}>Hoy</button>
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
          <div className="stat-icon">🏠</div>
          <div>
            <div className="stat-value">{todayInfo.ho.length}</div>
            <div className="stat-label">en home office hoy</div>
          </div>
        </div>
        <div className="stat stat-office">
          <div className="stat-icon">🏢</div>
          <div>
            <div className="stat-value">{todayInfo.office.length}</div>
            <div className="stat-label">en la oficina hoy</div>
          </div>
        </div>
        <div className="stat stat-leave">
          <div className="stat-icon">🌴</div>
          <div>
            <div className="stat-value">{todayInfo.leave.length}</div>
            <div className="stat-label">de licencia hoy · {peopleOnLeaveInMonth} en {MONTHS[month].toLowerCase()}</div>
          </div>
        </div>
        <div className="stat stat-holiday">
          <div className="stat-icon">🎉</div>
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

      <div className="cal-layout">
        <div className="calendar">
          {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d, i) => (
            <div key={d} className={`cal-head${i >= 5 ? " weekend" : ""}`}>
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
                  <span className="cal-num">{Number(date.slice(8))}</span>
                  {d.ho.length > 0 && <span className="ho-count" title={`${d.ho.length} en home office`}>🏠 {d.ho.length}</span>}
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
                      className={`leave-bar${contPrev ? " cont-prev" : ""}${contNext ? " cont-next" : ""}`}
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
                  <li key={person.id}>
                    <Avatar person={person} color={color(person)} size="md" />
                    <div>
                      <div>{person.name}</div>
                      <div className="small muted">
                        {leaveIcon(leave.type)} {leave.type} · hasta {formatDate(leave.to)}
                      </div>
                    </div>
                  </li>
                ))}
              </PanelGroup>
              <PanelGroup title="Home office" icon="🏠" empty="Nadie en home office">
                {sel.ho.map((p) => (
                  <li key={p.id}>
                    <Avatar person={p} color={color(p)} size="md" />
                    <div>{p.name}</div>
                  </li>
                ))}
              </PanelGroup>
              <PanelGroup title="En la oficina" icon="🏢" empty="Nadie en la oficina">
                {sel.office.map((p) => (
                  <li key={p.id}>
                    <Avatar person={p} color={color(p)} size="md" />
                    <div>{p.name}</div>
                  </li>
                ))}
              </PanelGroup>
            </>
          )}
        </aside>
      </div>

      {people.length > 0 && (
        <div className="team-legend">
          {people.map((p) => (
            <button
              key={p.id}
              className={`legend-person${personFilter === p.id ? " active" : ""}`}
              onClick={() => setPersonFilter(personFilter === p.id ? "" : p.id)}
              title="Filtrar el calendario por esta persona"
            >
              <Avatar person={p} color={color(p)} /> {p.name}
            </button>
          ))}
        </div>
      )}
    </section>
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
