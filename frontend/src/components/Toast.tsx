import { useEffect, useState } from "react";

type ToastKind = "error" | "ok" | "info";
interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

const EVENT = "app-toast";
let nextId = 1;

/** Muestra una notificación flotante liviana sin depender de alert(). */
export function toast(message: string, kind: ToastKind = "info") {
  window.dispatchEvent(new CustomEvent<ToastItem>(EVENT, { detail: { id: nextId++, message, kind } }));
}

/** Contenedor global de toasts; se monta una sola vez en App. */
export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onToast = (e: Event) => {
      const item = (e as CustomEvent<ToastItem>).detail;
      setItems((prev) => [...prev, item]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((x) => x.id !== item.id));
      }, 3600);
    };
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);

  if (items.length === 0) return null;
  return (
    <div className="toast-host" aria-live="polite" role="status">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => setItems((prev) => prev.filter((x) => x.id !== t.id))}>
          {t.kind === "error" ? "⚠ " : t.kind === "ok" ? "✓ " : ""}
          {t.message}
        </div>
      ))}
    </div>
  );
}
