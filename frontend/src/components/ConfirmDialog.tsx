import type { ReactNode } from "react";
import { AlertTriangle, X } from "lucide-react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmTone?: "gold" | "cyan" | "amber" | "rose";
  busy?: boolean;
  children?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}

const CONFIRM_CLASS = {
  gold: "bg-[#1F6FEB] text-white hover:bg-[#388BFD] focus-visible:ring-[#2F81F7]",
  cyan: "bg-[#1F6FEB] text-white hover:bg-[#388BFD] focus-visible:ring-[#2F81F7]",
  amber: "bg-[#D29922] text-[#0D1117] hover:bg-[#E3B341] focus-visible:ring-[#D29922]",
  rose: "bg-[#DA3633] text-white hover:bg-[#F85149] focus-visible:ring-[#F85149]",
};

const ICON_CONTAINER_CLASS = {
  gold: "bg-[#1F6FEB]/15 border-[#2F81F7]/60 text-[#58A6FF]",
  cyan: "bg-[#1F6FEB]/15 border-[#2F81F7]/60 text-[#58A6FF]",
  amber: "bg-[#BB8009]/15 border-[#D29922]/60 text-[#E3B341]",
  rose: "bg-[#DA3633]/15 border-[#F85149]/60 text-[#FFA198]",
};

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmTone = "gold",
  busy = false,
  children,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#010409]/80 p-6 backdrop-blur-sm"
    >
      <div className="aegis-step-in w-full max-w-md rounded-md border border-[#30363D] bg-[#161B22] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md border ${ICON_CONTAINER_CLASS[confirmTone]}`}
            >
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="confirm-dialog-title"
                className="text-[18px] font-semibold leading-6 tracking-[-0.2px] text-[#E6EDF3]"
              >
                {title}
              </h3>
              <p className="mt-1.5 text-[13px] leading-5 text-[#8B949E]">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#30363D] bg-[#21262D] text-[#8B949E] transition-colors duration-150 hover:bg-[#30363D] hover:text-[#E6EDF3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {children && <div className="mt-5">{children}</div>}

        <div className="mt-6 flex items-center justify-end gap-2 border-t border-[#30363D] pt-4">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-[#30363D] bg-[#21262D] px-4 py-2 text-[13px] font-medium text-[#E6EDF3] transition-colors duration-150 hover:bg-[#30363D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 disabled:opacity-50 ${CONFIRM_CLASS[confirmTone]}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
