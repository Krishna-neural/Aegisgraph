import { AlertTriangle, Loader2 } from "lucide-react";
import type { CutImpactResponse } from "../types/api";

interface CutImpactListProps {
  impact: CutImpactResponse | null;
  loading?: boolean;
  error?: string | null;
}

export function CutImpactList({
  impact,
  loading = false,
  error = null,
}: CutImpactListProps) {
  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-[#25252B] bg-[#09090B] px-3 py-2.5 text-[12px] text-[#9E9EA9]">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E2B96F]" />
        Calculating which nodes lose access…
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-[#EF4444]/50 bg-[#2C1116] px-3 py-2.5 text-[12px] text-[#FCA5A5]"
      >
        Could not preview impact: {error}
      </div>
    );
  }

  if (!impact) return null;

  return (
    <div className="space-y-3 text-[12px]">
      {impact.required_warnings.length > 0 && (
        <div
          role="alert"
          className="space-y-1 rounded-lg border border-[#F59E0B]/60 bg-[#2B1F0B] p-3 text-[#FCD34D]"
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#F59E0B]" />
            Required edge warning
          </div>
          {impact.required_warnings.map((warning, idx) => (
            <p key={idx} className="text-[11px] leading-4 text-[#FDE68A]">
              {warning}
            </p>
          ))}
        </div>
      )}

      <div className="space-y-1.5 rounded-lg border border-white/[0.08] bg-[#09090B] p-3">
        <div className="text-[11px] font-medium uppercase tracking-wider text-[#9E9EA9]">
          Nodes losing access to a tool or secret ({impact.affected_nodes.length})
        </div>
        {impact.affected_nodes.length === 0 ? (
          <p className="text-[12px] text-[#86EFAC]">
            No node loses access to any tool or secret.
          </p>
        ) : (
          <ul className="max-h-48 space-y-2 overflow-y-auto pr-1">
            {impact.affected_nodes.map((item) => (
              <li
                key={item.node}
                className="rounded border border-[#25252B] bg-[#16161A] px-2.5 py-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-medium text-[#FAFAFA]">
                    {item.label}{" "}
                    <span className="font-mono text-[11px] font-normal text-[#E2B96F]">
                      ({item.node})
                    </span>
                  </span>
                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#9E9EA9]">
                    {item.type}
                  </span>
                </div>
                <div className="mt-1 break-words font-mono text-[11px] text-[#FCA5A5]">
                  Loses: {item.loses.join(", ")}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
