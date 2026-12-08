// Colores e íconos para que el calendario sea fácil de leer de un vistazo.

const PALETTE = [
  "#2563eb", "#db2777", "#059669", "#d97706", "#7c3aed",
  "#0891b2", "#dc2626", "#65a30d", "#c026d3", "#0d9488",
  "#ea580c", "#4f46e5",
];

/** Color estable por persona, según su posición en la lista del equipo. */
export function personColor(id: string, allIds: string[]): string {
  const i = allIds.indexOf(id);
  if (i >= 0) return PALETTE[i % PALETTE.length];
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

const LEAVE_ICONS: Record<string, string> = {
  Vacaciones: "🌴",
  Enfermedad: "🤒",
  "Estudio / Examen": "📚",
  "Trámite personal": "📋",
  "Maternidad / Paternidad": "👶",
  Mudanza: "📦",
  Casamiento: "💍",
  "Fallecimiento familiar": "🕊️",
  "Día de cumpleaños": "🎂",
};

export const leaveIcon = (type: string) => LEAVE_ICONS[type] ?? "📌";
