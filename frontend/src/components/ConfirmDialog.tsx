import { useEffect, type ReactNode } from "react";
import { AlertTriangle, X } from "lucide-react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmTone?: "blue" | "cyan" | "gold" | "amber" | "rose";
  busy?: boolean;
  children?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}

const CONFIRM_CLASS = {
  blue: "bg-[#354BFF] text-[#FFFFFF] hover:bg-[#2438E0]",
  cyan: "bg-[#354BFF] text-[#FFFFFF] hover:bg-[#2438E0]",
  gold: "bg-[#171717] text-[#F7F7F2] hover:bg-[#354BFF]",
  amber: "bg-[#171717] text-[#D7F36A] hover:bg-[#2B2B2B]",
  rose: "bg-[#C92A2A] text-[#FFFFFF] hover:bg-[#A61E1E]",
};

const ICON_CLASS = {
  blue: "bg-[#EAEDFF] text-[#354BFF] border-[#354BFF]/35",
  cyan: "bg-[#EAEDFF] text-[#354BFF] border-[#354BFF]/35",
  gold: "bg-[#D7F36A] text-[#171717] border-[#171717]",
  amber: "bg-[#FEF3C7] text-[#9A5800] border-[#9A5800]/35",
  rose: "bg-[#FDECEC] text-[#C92A2A] border-[#C92A2A]/35",
};

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmTone = "blue",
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
        className="fixed inset-0 bg-[#171717]/40 backdrop-blur-[2px]"
      />
      <div className="animate-modal-in relative z-10 w-full max-w-md rounded-sm border border-[#171717] bg-[#FFFFFF] p-6 shadow-[8px_8px_0_rgba(23,23,23,0.12)]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border ${ICON_CLASS[confirmTone]}`}
            >
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="confirm-dialog-title"
                className="neo-display text-[20px] font-bold leading-6 text-[#171717]"
              >
                {title}
              </h3>
              <p className="mt-1.5 text-[13px] leading-5 text-[#52524E]">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-[#171717]/20 text-[#52524E] transition-colors hover:border-[#171717] hover:text-[#171717]"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {children && <div className="mt-5">{children}</div>}

        <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-[#171717]/15 pt-4">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-sm border border-[#171717]/25 bg-[#F7F7F2] px-4 py-2 text-[13px] font-medium text-[#171717] transition-colors hover:border-[#171717]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-2 rounded-sm px-4 py-2 text-[13px] font-semibold transition-colors disabled:opacity-50 ${CONFIRM_CLASS[confirmTone]}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
