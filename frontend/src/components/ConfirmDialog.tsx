import { useEffect, type ReactNode } from "react";
import { AlertTriangle, X } from "lucide-react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmTone?: "cyan" | "gold" | "amber" | "rose";
  busy?: boolean;
  children?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}

const CONFIRM_CLASS = {
  cyan: "bg-[#22D3EE] text-[#050914] hover:bg-[#67E8F9] shadow-[0_0_20px_-6px_rgba(34,211,238,0.65)]",
  gold: "bg-[#22D3EE] text-[#050914] hover:bg-[#67E8F9] shadow-[0_0_20px_-6px_rgba(34,211,238,0.65)]",
  amber: "bg-[#F59E0B] text-[#1C1003] hover:bg-[#FBBF24]",
  rose: "bg-[#EF4444] text-[#FFFFFF] hover:bg-[#F87171]",
};

const ICON_CONTAINER_CLASS = {
  cyan: "bg-[#083344]/80 border-[#22D3EE]/50 text-[#22D3EE]",
  gold: "bg-[#083344]/80 border-[#22D3EE]/50 text-[#22D3EE]",
  amber: "bg-[#2D1A06]/90 border-[#F59E0B]/50 text-[#F59E0B]",
  rose: "bg-[#2C0F14]/90 border-[#EF4444]/50 text-[#EF4444]",
};

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmTone = "cyan",
  busy = false,
  children,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
    >
      <button
        type="button"
        aria-label="Close confirmation dialog"
        onClick={onCancel}
        disabled={busy}
        className="fixed inset-0 bg-[#050914]/80 backdrop-blur-sm"
      />
      <div className="animate-modal-in aegis-panel-glass relative z-10 w-full max-w-md rounded-2xl p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${ICON_CONTAINER_CLASS[confirmTone]}`}
            >
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="confirm-dialog-title"
                className="aegis-heading-font text-[18px] font-semibold leading-6 tracking-[-0.02em] text-[#F1F5F9]"
              >
                {title}
              </h3>
              <p className="mt-1.5 text-[13px] leading-5 text-[#94A3B8]">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-[#0F172A] text-[#94A3B8] transition-colors hover:border-[#334155] hover:text-[#F1F5F9]"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {children && <div className="mt-5">{children}</div>}

        <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-[#1E293B] pt-4">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-[#334155]/70 bg-[#0F172A] px-4 py-2 text-[13px] font-medium text-[#E2E8F0] transition-colors hover:bg-[#172033]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[13px] font-semibold transition-all duration-150 disabled:opacity-50 ${CONFIRM_CLASS[confirmTone]}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
