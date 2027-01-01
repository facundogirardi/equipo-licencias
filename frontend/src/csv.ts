import { businessDays, formatDate } from "./dates.ts";
import type { Leave } from "./types.ts";

const escCSV = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** Genera el contenido CSV (UTF-8 con BOM y separador ";") para las licencias indicadas. */
export function buildLeavesCSV(
  leaves: Leave[],
  personName: (personId: string) => string,
  holidaySet: Set<string>,
): string {
  const lines = [
    ["Persona", "Tipo", "Estado", "Desde", "Hasta", "Días hábiles", "Notas"].join(";"),
    ...leaves.map((l) => {
      const days = l.from && l.to && l.from <= l.to ? businessDays(l.from, l.to, holidaySet) : 0;
      return [
        escCSV(personName(l.personId)),
        escCSV(l.type),
        l.unofficial ? "No confirmada/estimada" : "Oficial",
        formatDate(l.from),
        formatDate(l.to),
        days,
        escCSV(l.notes),
      ].join(";");
    }),
  ];
  return "\uFEFF" + lines.join("\r\n");
}

/** Dispara la descarga en el navegador del archivo CSV con las licencias indicadas. */
export function downloadLeavesCSV(
  leaves: Leave[],
  personName: (personId: string) => string,
  holidaySet: Set<string>,
  filename: string,
): void {
  const csv = buildLeavesCSV(leaves, personName, holidaySet);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
