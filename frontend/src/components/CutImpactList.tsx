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
      <div className="flex items-center gap-2 rounded-md border border-[#30363D] bg-[#0D1117] px-3 py-2.5 text-[12px] text-[#8B949E]">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#58A6FF]" />
        Calculating which nodes lose access…
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-md border border-[#F85149]/55 bg-[#DA3633]/15 px-3 py-2.5 text-[12px] text-[#FFA198]"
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
          className="space-y-1 rounded-md border border-[#D29922]/60 bg-[#BB8009]/15 p-3 text-[#E3B341]"
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#D29922]" />
            Required edge warning
          </div>
          {impact.required_warnings.map((warning, idx) => (
            <p key={idx} className="text-[11px] leading-4 text-[#F2CC60]">
              {warning}
            </p>
          ))}
        </div>
      )}

      <div className="space-y-1.5 rounded-md border border-[#30363D] bg-[#0D1117] p-3">
        <div className="text-[11px] font-medium uppercase tracking-wider text-[#8B949E]">
          Nodes losing access to a tool or secret ({impact.affected_nodes.length})
        </div>
        {impact.affected_nodes.length === 0 ? (
          <p className="text-[12px] text-[#7EE787]">
            No node loses access to any tool or secret.
          </p>
        ) : (
          <ul className="max-h-48 space-y-2 overflow-y-auto pr-1">
            {impact.affected_nodes.map((item) => (
              <li
                key={item.node}
                className="rounded-md border border-[#30363D] bg-[#161B22] px-2.5 py-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-medium text-[#E6EDF3]">
                    {item.label}{" "}
                    <span className="font-mono text-[11px] font-normal text-[#58A6FF]">
                      ({item.node})
                    </span>
                  </span>
                  <span className="rounded bg-[#21262D] px-1.5 py-0.5 font-mono text-[10px] text-[#8B949E]">
                    {item.type}
                  </span>
                </div>
                <div className="mt-1 break-words font-mono text-[11px] text-[#FFA198]">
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
