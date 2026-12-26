import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export type ToastTone = "success" | "error" | "info";

export interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  detail?: string;
}

const STYLES: Record<ToastTone, { container: string; icon: typeof Info; iconClass: string }> = {
  success: {
    container: "border-[#171717] bg-[#D7F36A] text-[#171717]",
    icon: CheckCircle2,
    iconClass: "text-[#171717]",
  },
  error: {
    container: "border-[#C92A2A] bg-[#FDECEC] text-[#7F1D1D]",
    icon: AlertCircle,
    iconClass: "text-[#C92A2A]",
  },
  info: {
    container: "border-[#171717] bg-[#FFFFFF] text-[#171717]",
    icon: Info,
    iconClass: "text-[#354BFF]",
  },
};

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
    >
      {toasts.map((toast) => {
        const meta = STYLES[toast.tone];
        const Icon = meta.icon;
        return (
          <div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            className={`animate-toast-in pointer-events-auto flex items-start gap-2.5 rounded-sm border px-4 py-3 text-[13px] shadow-[0_8px_24px_rgba(23,23,23,0.12)] ${meta.container}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${meta.iconClass}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold leading-5">{toast.title}</div>
              {toast.detail && (
                <div className="mt-0.5 break-words font-mono text-[11px] opacity-80">
                  {toast.detail}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-sm p-0.5 opacity-70 transition-opacity hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
