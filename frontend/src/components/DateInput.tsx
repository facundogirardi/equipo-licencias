import { useEffect, useRef, useState } from "react";
import { formatDate } from "../dates";

/** Convierte "DD/MM/AAAA" a "AAAA-MM-DD" si es una fecha válida; si no, devuelve null. */
function parseDMY(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
  // años fuera de rango (ej: 0202 a medio tipear) harían cálculos enormes
  if (Number(yyyy) < 2000 || Number(yyyy) > 2100) return null;
  if (d.getFullYear() !== Number(yyyy) || d.getMonth() !== Number(mm) - 1 || d.getDate() !== Number(dd)) return null;
  return `${yyyy}-${mm}-${dd}`;
}

/** Aplica la máscara DD/MM/AAAA mientras se escribe. */
function mask(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

interface Props {
  /** valor en formato ISO AAAA-MM-DD ("" si está vacío) */
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  required?: boolean;
  id?: string;
}

/**
 * Campo de fecha que siempre muestra DD/MM/AAAA, sin importar el idioma del navegador.
 * Se puede escribir (con máscara) o elegir desde el calendario con el botón 📅.
 */
export function DateInput({ value, onChange, min, required, id }: Props) {
  const [text, setText] = useState(value ? formatDate(value) : "");
  const [invalid, setInvalid] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  // si el valor cambia desde afuera, actualizar el texto
  useEffect(() => {
    if (parseDMY(text) !== value) setText(value ? formatDate(value) : "");
  }, [value]);

  function handleText(raw: string) {
    const t = mask(raw);
    setText(t);
    const iso = parseDMY(t);
    if (iso && (!min || iso >= min)) {
      setInvalid(false);
      onChange(iso);
    } else if (t === "") {
      setInvalid(false);
      onChange("");
    }
  }

  function handleBlur() {
    const iso = parseDMY(text);
    setInvalid(text !== "" && (!iso || (!!min && iso < min)));
  }

  function openPicker() {
    const el = picker.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
    }
  }

  return (
    <span className={`date-input${invalid ? " invalid" : ""}`}>
      <input
        id={id}
        inputMode="numeric"
        placeholder="DD/MM/AAAA"
        value={text}
        required={required}
        onChange={(e) => handleText(e.target.value)}
        onBlur={handleBlur}
        title={invalid ? (min && parseDMY(text) ? `Debe ser igual o posterior a ${formatDate(min)}` : "Fecha inválida") : undefined}
      />
      <button type="button" className="date-btn" onClick={openPicker} aria-label="Abrir calendario" tabIndex={-1}>
        📅
      </button>
      <input
        ref={picker}
        type="date"
        className="date-native"
        tabIndex={-1}
        aria-hidden
        value={value}
        min={min}
        onChange={(e) => {
          if (e.target.value) {
            setInvalid(false);
            setText(formatDate(e.target.value));
            onChange(e.target.value);
          }
        }}
      />
    </span>
  );
}
