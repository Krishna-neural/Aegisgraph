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
  gold: "bg-[#E2B96F] text-[#140F05] hover:opacity-90 focus-visible:ring-[#E2B96F]",
  cyan: "bg-[#E2B96F] text-[#140F05] hover:opacity-90 focus-visible:ring-[#E2B96F]",
  amber: "bg-[#F59E0B] text-[#2A1800] hover:opacity-90 focus-visible:ring-[#F59E0B]",
  rose: "bg-[#EF4444] text-[#FAFAFA] hover:opacity-90 focus-visible:ring-[#EF4444]",
};

const ICON_CONTAINER_CLASS = {
  gold: "bg-[#261F12] border-[#E2B96F] text-[#E2B96F]",
  cyan: "bg-[#261F12] border-[#E2B96F] text-[#E2B96F]",
  amber: "bg-[#2B1F0B] border-[#F59E0B] text-[#F59E0B]",
  rose: "bg-[#2C1116] border-[#EF4444] text-[#EF4444]",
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/75 p-6 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-xl border border-[#52525E] bg-[#101013] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${ICON_CONTAINER_CLASS[confirmTone]}`}
            >
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="confirm-dialog-title"
                className="text-[20px] font-semibold leading-7 tracking-[-0.2px] text-[#F4F4F5]"
              >
                {title}
              </h3>
              <p className="mt-1.5 text-[13px] leading-5 text-[#9E9EA9]">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#25252B] bg-[#16161A] text-[#9E9EA9] transition-colors duration-150 hover:bg-[#1E1E24] hover:text-[#F4F4F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {children && <div className="mt-5">{children}</div>}

        <div className="mt-6 flex items-center justify-end gap-2 border-t border-[#25252B] pt-4">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[#25252B] bg-[#16161A] px-4 py-2 text-[14px] font-medium text-[#F4F4F5] transition-colors duration-150 hover:bg-[#1E1E24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[14px] font-medium transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 disabled:opacity-50 ${CONFIRM_CLASS[confirmTone]}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
