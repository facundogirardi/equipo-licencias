import { useEffect, useMemo, useState } from "react";
import { checkWeek, minPresencial, workModeInfo, type AppData } from "../data";
import { addDays, currentWorkMonday, formatDate, isoWeekNumber, todayISO } from "../dates";
import { initials, personColor } from "../people";

const RANGE_OPTIONS = [
  { weeks: 1, label: "Esta semana (1 sem.)" },
  { weeks: 2, label: "Últimas 2 semanas" },
  { weeks: 4, label: "Últimas 4 semanas" },
  { weeks: 8, label: "Últimas 8 semanas" },
  { weeks: 12, label: "Últimas 12 semanas" },
];

/**
 * Vista de administrador: personas que no completaron sus días presenciales
 * y seguimiento de recuperación (preferiblemente en la misma semana, o compensando en otra).
 * Reutiliza `checkWeek`, así que feriados, licencias, HO general y excepciones con motivo ya quedan descontados.
 */
export function OwedDaysPage({ data }: { data: AppData }) {
  const { people, schedule, ensureYears } = data;
  const today = todayISO();
  const currentMonday = currentWorkMonday(today);
  const [weeksBack, setWeeksBack] = useState(4);

  const mondays = useMemo(() => {
    const out: string[] = [];
    for (let i = weeksBack - 1; i >= 0; i--) {
      out.push(addDays(currentMonday, -i * 7));
    }
    return out;
  }, [currentMonday, weeksBack]);

  useEffect(() => {
    const years = new Set<number>();
    for (const m of mondays) {
      years.add(Number(m.slice(0, 4)));
      years.add(Number(addDays(m, 4).slice(0, 4)));
    }
    ensureYears(...years);
  }, [mondays, ensureYears]);

  const ids = useMemo(() => people.map((p) => p.id), [people]);
  const trackedPeople = useMemo(() => people.filter((p) => minPresencial(p) > 0), [people]);

  const { summary, detail } = useMemo(() => {
    const det: {
      personId: string;
      name: string;
      monday: string;
      presencial: number;
      required: number;
      diff: number;
    }[] = [];

    const sum = trackedPeople.map((p) => {
      let owed = 0;
      let extra = 0;
      for (const m of mondays) {
        const c = checkWeek(p, m, schedule);
        const diff = c.presencial - c.required;
        if (diff < 0) {
          owed += -diff;
          det.push({ personId: p.id, name: p.name, monday: m, presencial: c.presencial, required: c.required, diff });
        } else if (diff > 0) {
          extra += diff;
          det.push({ personId: p.id, name: p.name, monday: m, presencial: c.presencial, required: c.required, diff });
        }
      }
      return { person: p, owed, extra, balance: extra - owed };
    });

    sum.sort((a, b) => a.balance - b.balance || a.person.name.localeCompare(b.person.name));
    det.sort((a, b) => b.monday.localeCompare(a.monday) || a.name.localeCompare(b.name));
    return { summary: sum, detail: det };
  }, [trackedPeople, mondays, schedule]);

  const debtorsCount = summary.filter((s) => s.balance < 0).length;

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>
            Deben días {debtorsCount > 0 && <span className="badge-count">{debtorsCount}</span>}
          </h1>
          <p className="muted">
            Seguimiento de días presenciales pendientes y recuperados. Lo ideal es recuperar el día{" "}
            <strong>en la misma semana</strong>; si no se puede, se compensa yendo un día extra en otra semana.
          </p>
        </div>
        <select value={weeksBack} onChange={(e) => setWeeksBack(Number(e.target.value))} aria-label="Rango de semanas">
          {RANGE_OPTIONS.map((opt) => (
            <option key={opt.weeks} value={opt.weeks}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {debtorsCount === 0 ? (
        <div className="ok-box" style={{ marginBottom: "1rem" }}>
          ✅ Nadie debe días presenciales en las últimas {weeksBack} semanas (descontando feriados, licencias, HO general y excepciones autorizadas).
        </div>
      ) : (
        <div className="capacity-note">
          ⚠ <strong>{debtorsCount}</strong> persona{debtorsCount === 1 ? "" : "s"} con saldo de días presenciales pendiente en el período analizado.
        </div>
      )}
      {data.settings.modeEffectiveFrom && (
        <p className="muted small hint" style={{ marginTop: "0.2rem" }}>
          📅 Se contabilizan los días presenciales a partir del <strong>{formatDate(data.settings.modeEffectiveFrom)}</strong>.
        </p>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Persona</th>
              <th>Modalidad</th>
              <th className="num">Debidos</th>
              <th className="num">Extra / recup.</th>
              <th className="center">Balance</th>
            </tr>
          </thead>
          <tbody>
            {summary.length === 0 && (
              <tr>
                <td colSpan={5} className="muted center">
                  No hay personas con mínimo presencial cargado.
                </td>
              </tr>
            )}
            {summary.map(({ person: p, owed, extra, balance }) => (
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
                <td className="num">{owed > 0 ? owed : "—"}</td>
                <td className="num">{extra > 0 ? `+${extra}` : "—"}</td>
                <td className="center">
                  {balance < 0 ? (
                    <span className="presencial bad">
                      Debe {Math.abs(balance)} día{Math.abs(balance) === 1 ? "" : "s"}
                    </span>
                  ) : balance > 0 ? (
                    <span className="pill pill-office">+{balance} a favor</span>
                  ) : (
                    <span className="presencial ok">Al día ✓</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="section-head">
        <h2>Detalle por semana</h2>
      </div>
      {detail.length === 0 ? (
        <p className="muted small">Todos cumplieron exactamente su mínimo presencial en cada semana del período.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Semana</th>
                <th>Persona</th>
                <th className="center">Presencial / Mín.</th>
                <th className="center">Estado</th>
              </tr>
            </thead>
            <tbody>
              {detail.map((r) => (
                <tr key={`${r.personId}_${r.monday}`}>
                  <td>
                    <span className="week-num-pill">Sem. {isoWeekNumber(r.monday)}</span>{" "}
                    <span className="muted small">del {formatDate(r.monday)}</span>
                  </td>
                  <td>
                    <div className="person-cell">
                      <span className="avatar avatar-sm" style={{ background: personColor(r.personId, ids) }}>
                        {initials(r.name)}
                      </span>
                      {r.name}
                    </div>
                  </td>
                  <td className="center">
                    {r.presencial} / {r.required}
                  </td>
                  <td className="center">
                    {r.diff < 0 ? (
                      <span className="presencial bad">
                        Debe {Math.abs(r.diff)} día{Math.abs(r.diff) === 1 ? "" : "s"}
                      </span>
                    ) : (
                      <span className="presencial ok">Recuperó +{r.diff}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
