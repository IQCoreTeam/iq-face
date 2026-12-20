import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CheckIcon, CloseIcon } from "./Icons.tsx";

export type ToastTone = "success" | "error" | "info";

interface ToastItem {
  readonly id: number;
  readonly message: string;
  readonly tone: ToastTone;
}

interface ToastApi {
  notify(message: string, tone?: ToastTone): void;
  /** Copy text and toast the result. Resolves true when the clipboard write succeeded. */
  copy(text: string, label: string): Promise<boolean>;
}

const ToastContext = createContext<ToastApi | null>(null);

export async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the selection based fallback (e.g. insecure origins).
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<readonly ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastTone = "success") => {
      const id = nextId.current++;
      setItems((prev) => [...prev.slice(-3), { id, message, tone }]);
      timers.current.set(id, window.setTimeout(() => dismiss(id), tone === "error" ? 6000 : 2600));
    },
    [dismiss],
  );

  const copy = useCallback(
    async (text: string, label: string) => {
      const ok = await writeClipboard(text);
      notify(ok ? `Copied ${label}` : `Could not copy ${label}. Select and copy it manually.`, ok ? "success" : "error");
      return ok;
    },
    [notify],
  );

  useEffect(() => {
    const map = timers.current;
    return () => {
      for (const timer of map.values()) window.clearTimeout(timer);
      map.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ notify, copy }}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast toast-${item.tone}`}>
            {item.tone === "success" && <CheckIcon size={14} />}
            <span className="toast-text">{item.message}</span>
            <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(item.id)}>
              <CloseIcon size={12} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}

/** Per-button "Copied" state on top of the toast API. */
export function useCopyState(resetMs = 1800) {
  const { copy } = useToast();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);
  const copyWithKey = useCallback(
    async (key: string, text: string, label: string) => {
      const ok = await copy(text, label);
      if (!ok) return;
      setCopiedKey(key);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopiedKey(null), resetMs);
    },
    [copy, resetMs],
  );
  return { copiedKey, copy: copyWithKey };
}
