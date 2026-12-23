import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Link2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { GraphEdge, GraphNode, GraphResponse, NodeType } from "../types/api";
import { VALID_NODE_TYPES } from "../lib/blastmapAdapter";

export type EditMapInitialTab = "nodes" | "edges";

interface EditMapModalProps {
  open: boolean;
  graph: GraphResponse;
  initialTab?: EditMapInitialTab;
  initialNodeId?: string | null;
  onClose: () => void;
  onChangeGraph: (nextGraph: GraphResponse) => void;
}

export function EditMapModal({
  open,
  graph,
  initialTab = "nodes",
  initialNodeId = null,
  onClose,
  onChangeGraph,
}: EditMapModalProps) {
  const [tab, setTab] = useState<EditMapInitialTab>(initialTab);

  // Node form state
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [nodeId, setNodeId] = useState("");
  const [nodeLabel, setNodeLabel] = useState("");
  const [nodeType, setNodeType] = useState<NodeType>("tool");
  const [nodeSensitivity, setNodeSensitivity] = useState("critical");
  const [nodeUntrusted, setNodeUntrusted] = useState(false);
  const [nodeExternal, setNodeExternal] = useState(false);
  const [nodeAllow, setNodeAllow] = useState("");
  const [nodeError, setNodeError] = useState<string | null>(null);

  // Edge form state
  const [edgeSource, setEdgeSource] = useState("");
  const [edgeTarget, setEdgeTarget] = useState("");
  const [edgeRevocable, setEdgeRevocable] = useState(true);
  const [edgeError, setEdgeError] = useState<string | null>(null);

  const loadNodeIntoForm = (node: GraphNode) => {
    setEditingNodeId(node.id);
    setNodeId(node.id);
    setNodeLabel(node.label);
    setNodeType(node.type);
    setNodeSensitivity(node.sensitivity ?? "medium");
    setNodeUntrusted(Boolean(node.untrusted_input));
    setNodeExternal(Boolean(node.external));
    setNodeAllow((node.allow ?? []).join(", "));
    setNodeError(null);
  };

  const resetNodeForm = () => {
    setEditingNodeId(null);
    setNodeId("");
    setNodeLabel("");
    setNodeType("tool");
    setNodeSensitivity("critical");
    setNodeUntrusted(false);
    setNodeExternal(false);
    setNodeAllow("");
    setNodeError(null);
  };

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setEdgeError(null);
    setNodeError(null);
    if (initialNodeId) {
      const found = graph.nodes.find((n) => n.id === initialNodeId);
      if (found) loadNodeIntoForm(found);
      else resetNodeForm();
    } else {
      resetNodeForm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab, initialNodeId]);

  useEffect(() => {
    if (!open) return;
    if (graph.nodes.length >= 2) {
      setEdgeSource((prev) =>
        graph.nodes.some((n) => n.id === prev) ? prev : graph.nodes[0].id,
      );
      setEdgeTarget((prev) =>
        graph.nodes.some((n) => n.id === prev) ? prev : graph.nodes[1].id,
      );
    } else if (graph.nodes.length === 1) {
      setEdgeSource(graph.nodes[0].id);
      setEdgeTarget(graph.nodes[0].id);
    } else {
      setEdgeSource("");
      setEdgeTarget("");
    }
  }, [open, graph.nodes]);

  if (!open) return null;

  const sortedNodes = [...graph.nodes].sort(
    (a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id),
  );
  const sortedEdges = [...graph.edges].sort(
    (a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target),
  );

  const handleSaveNode = (e: React.FormEvent) => {
    e.preventDefault();
    setNodeError(null);
    const cleanId = nodeId.trim();
    const cleanLabel = nodeLabel.trim();

    if (!cleanId) {
      setNodeError("Node ID is required.");
      return;
    }
    if (/\s/.test(cleanId)) {
      setNodeError("Node ID cannot contain spaces (use underscores, e.g. tool_mail).");
      return;
    }
    if (!cleanLabel) {
      setNodeError("Display label is required.");
      return;
    }
    if (!editingNodeId && graph.nodes.some((n) => n.id === cleanId)) {
      setNodeError(`A node with ID '${cleanId}' already exists.`);
      return;
    }

    const updated: GraphNode = {
      id: cleanId,
      label: cleanLabel,
      type: nodeType,
    };
    if (nodeType === "secret") {
      updated.sensitivity = nodeSensitivity.trim() || "medium";
    }
    if (nodeType === "tool") {
      updated.untrusted_input = nodeUntrusted;
      updated.external = nodeExternal;
      updated.allow = nodeAllow
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }

    const nextNodes = editingNodeId
      ? graph.nodes.map((n) => (n.id === editingNodeId ? updated : n))
      : [...graph.nodes, updated];

    onChangeGraph({ nodes: nextNodes, edges: graph.edges });
    resetNodeForm();
  };

  const handleDeleteNode = (id: string) => {
    const nextNodes = graph.nodes.filter((n) => n.id !== id);
    const nextEdges = graph.edges.filter((e) => e.source !== id && e.target !== id);
    if (editingNodeId === id) resetNodeForm();
    onChangeGraph({ nodes: nextNodes, edges: nextEdges });
  };

  const handleAddEdge = (e: React.FormEvent) => {
    e.preventDefault();
    setEdgeError(null);
    if (!edgeSource || !edgeTarget) {
      setEdgeError("Choose both source and target nodes.");
      return;
    }
    if (edgeSource === edgeTarget) {
      setEdgeError("Self-loop edges are not allowed.");
      return;
    }
    if (graph.edges.some((ed) => ed.source === edgeSource && ed.target === edgeTarget)) {
      setEdgeError(`Edge '${edgeSource}' -> '${edgeTarget}' already exists.`);
      return;
    }
    const nextEdges: GraphEdge[] = [
      ...graph.edges,
      { source: edgeSource, target: edgeTarget, revocable: edgeRevocable },
    ];
    onChangeGraph({ nodes: graph.nodes, edges: nextEdges });
  };

  const handleToggleEdgeRevocable = (source: string, target: string) => {
    const nextEdges = graph.edges.map((ed) =>
      ed.source === source && ed.target === target
        ? { ...ed, revocable: !ed.revocable }
        : ed,
    );
    onChangeGraph({ nodes: graph.nodes, edges: nextEdges });
  };

  const handleDeleteEdge = (source: string, target: string) => {
    const nextEdges = graph.edges.filter(
      (ed) => !(ed.source === source && ed.target === target),
    );
    onChangeGraph({ nodes: graph.nodes, edges: nextEdges });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-map-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/80 p-4 backdrop-blur-sm sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#52525E] bg-[#101013] shadow-2xl">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#25252B] px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2B96F]/70 bg-[#261F12] text-[#E2B96F]">
              <Pencil className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="edit-map-title"
                className="text-[18px] font-semibold tracking-[-0.2px] text-[#F4F4F5]"
              >
                Edit Map
              </h2>
              <p className="mt-0.5 text-[12px] text-[#9E9EA9]">
                Edits apply to a local sandbox copy only — the live backend permission graph
                and Runtime Guard are not modified.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit map modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#25252B] bg-[#16161A] text-[#9E9EA9] transition-colors hover:bg-[#1E1E24] hover:text-[#F4F4F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-[#25252B] px-6 pt-3">
          <button
            type="button"
            onClick={() => setTab("nodes")}
            className={`border-b-2 px-3 pb-2.5 text-[13px] font-medium transition-colors ${
              tab === "nodes"
                ? "border-[#E2B96F] text-[#F5DFB0]"
                : "border-transparent text-[#9E9EA9] hover:text-[#F4F4F5]"
            }`}
          >
            Nodes ({graph.nodes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("edges")}
            className={`border-b-2 px-3 pb-2.5 text-[13px] font-medium transition-colors ${
              tab === "edges"
                ? "border-[#E2B96F] text-[#F5DFB0]"
                : "border-transparent text-[#9E9EA9] hover:text-[#F4F4F5]"
            }`}
          >
            Edges ({graph.edges.length})
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {tab === "nodes" ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[300px_1fr]">
              {/* Add / Edit Node Form */}
              <form
                onSubmit={handleSaveNode}
                className="space-y-3 rounded-lg border border-[#25252B] bg-[#16161A]/70 p-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold text-[#F4F4F5]">
                    {editingNodeId ? `Edit '${editingNodeId}'` : "Add Node"}
                  </h3>
                  {editingNodeId && (
                    <button
                      type="button"
                      onClick={resetNodeForm}
                      className="text-[11px] font-medium text-[#E2B96F] hover:underline"
                    >
                      New node
                    </button>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#9E9EA9]">
                    Node ID
                  </label>
                  <input
                    type="text"
                    value={nodeId}
                    disabled={editingNodeId !== null}
                    onChange={(e) => setNodeId(e.target.value)}
                    placeholder="e.g. tool_slack"
                    className="w-full rounded-lg border border-[#25252B] bg-[#09090B] px-3 py-1.5 font-mono text-[12px] text-[#F4F4F5] placeholder-[#52525E] focus:border-[#E2B96F] focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#9E9EA9]">
                    Display Label
                  </label>
                  <input
                    type="text"
                    value={nodeLabel}
                    onChange={(e) => setNodeLabel(e.target.value)}
                    placeholder="e.g. Slack Notifier"
                    className="w-full rounded-lg border border-[#25252B] bg-[#09090B] px-3 py-1.5 text-[12px] text-[#F4F4F5] placeholder-[#52525E] focus:border-[#E2B96F] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#9E9EA9]">
                    Type
                  </label>
                  <select
                    value={nodeType}
                    onChange={(e) => setNodeType(e.target.value as NodeType)}
                    className="w-full rounded-lg border border-[#25252B] bg-[#09090B] px-3 py-1.5 text-[12px] text-[#F4F4F5] focus:border-[#E2B96F] focus:outline-none"
                  >
                    {VALID_NODE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                {nodeType === "secret" && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#9E9EA9]">
                      Sensitivity
                    </label>
                    <select
                      value={nodeSensitivity}
                      onChange={(e) => setNodeSensitivity(e.target.value)}
                      className="w-full rounded-lg border border-[#25252B] bg-[#09090B] px-3 py-1.5 text-[12px] text-[#F4F4F5] focus:border-[#E2B96F] focus:outline-none"
                    >
                      <option value="critical">critical</option>
                      <option value="high">high</option>
                      <option value="medium">medium</option>
                      <option value="low">low</option>
                    </select>
                  </div>
                )}

                {nodeType === "tool" && (
                  <div className="space-y-2 pt-1">
                    <label className="flex items-center gap-2 text-[12px] text-[#F4F4F5]">
                      <input
                        type="checkbox"
                        checked={nodeUntrusted}
                        onChange={(e) => setNodeUntrusted(e.target.checked)}
                        className="accent-[#E2B96F]"
                      />
                      Untrusted input source
                    </label>
                    <label className="flex items-center gap-2 text-[12px] text-[#F4F4F5]">
                      <input
                        type="checkbox"
                        checked={nodeExternal}
                        onChange={(e) => setNodeExternal(e.target.checked)}
                        className="accent-[#E2B96F]"
                      />
                      External outbound tool
                    </label>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#9E9EA9]">
                        Allowed destinations (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={nodeAllow}
                        onChange={(e) => setNodeAllow(e.target.value)}
                        placeholder="e.g. ticket_author, internal_hook"
                        className="w-full rounded-lg border border-[#25252B] bg-[#09090B] px-3 py-1.5 font-mono text-[11px] text-[#F4F4F5] placeholder-[#52525E] focus:border-[#E2B96F] focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {nodeError && (
                  <div className="flex items-start gap-1.5 rounded-lg border border-[#EF4444]/70 bg-[#2C1116] px-2.5 py-2 text-[11px] text-[#FCA5A5]">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                    <span>{nodeError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#E2B96F] px-3 py-2 text-[12px] font-medium text-[#140F05] transition-opacity hover:opacity-90"
                >
                  {editingNodeId ? (
                    <>
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Save Node Changes
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add Node
                    </>
                  )}
                </button>
              </form>

              {/* Node List */}
              <div className="space-y-2">
                {sortedNodes.map((node) => {
                  const incidentCount = graph.edges.filter(
                    (ed) => ed.source === node.id || ed.target === node.id,
                  ).length;
                  return (
                    <div
                      key={node.id}
                      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                        editingNodeId === node.id
                          ? "border-[#E2B96F] bg-[#261F12]/40"
                          : "border-[#25252B] bg-[#16161A]/60"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[13px] font-medium text-[#F4F4F5]">
                            {node.label}
                          </span>
                          <span className="rounded border border-[#25252B] bg-[#09090B] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[#9E9EA9]">
                            {node.type}
                          </span>
                          {node.sensitivity && (
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                                node.sensitivity === "critical"
                                  ? "border-[#EF4444]/60 bg-[#2C1116] text-[#FCA5A5]"
                                  : "border-[#52525E]/60 bg-[#1E1E24] text-[#9E9EA9]"
                              }`}
                            >
                              {node.sensitivity}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#9E9EA9]">
                          {node.id}
                          {incidentCount > 0 && (
                            <span className="ml-2 text-[#52525E]">
                              · {incidentCount} edge{incidentCount === 1 ? "" : "s"}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => loadNodeIntoForm(node)}
                          aria-label={`Edit ${node.id}`}
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-[#25252B] bg-[#101013] text-[#9E9EA9] hover:border-[#E2B96F] hover:text-[#F5DFB0]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteNode(node.id)}
                          aria-label={`Delete ${node.id}`}
                          title={
                            incidentCount > 0
                              ? `Delete node and ${incidentCount} connected edge(s)`
                              : "Delete node"
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-[#25252B] bg-[#101013] text-[#9E9EA9] hover:border-[#EF4444] hover:bg-[#2C1116] hover:text-[#FCA5A5]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {sortedNodes.length === 0 && (
                  <div className="rounded-lg border border-dashed border-[#25252B] p-6 text-center text-[12px] text-[#9E9EA9]">
                    No nodes yet. Add your first node on the left.
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Add Edge Form */}
              <form
                onSubmit={handleAddEdge}
                className="flex flex-wrap items-end gap-3 rounded-lg border border-[#25252B] bg-[#16161A]/70 p-4"
              >
                <div className="min-w-[180px] flex-1">
                  <label className="mb-1 block text-[11px] font-medium text-[#9E9EA9]">
                    Source node
                  </label>
                  <select
                    value={edgeSource}
                    onChange={(e) => setEdgeSource(e.target.value)}
                    disabled={sortedNodes.length === 0}
                    className="w-full rounded-lg border border-[#25252B] bg-[#09090B] px-3 py-1.5 font-mono text-[12px] text-[#F4F4F5] focus:border-[#E2B96F] focus:outline-none disabled:opacity-50"
                  >
                    {sortedNodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.id} ({n.type})
                      </option>
                    ))}
                  </select>
                </div>

                <ArrowRight className="mb-2 h-4 w-4 shrink-0 text-[#52525E]" />

                <div className="min-w-[180px] flex-1">
                  <label className="mb-1 block text-[11px] font-medium text-[#9E9EA9]">
                    Target node
                  </label>
                  <select
                    value={edgeTarget}
                    onChange={(e) => setEdgeTarget(e.target.value)}
                    disabled={sortedNodes.length === 0}
                    className="w-full rounded-lg border border-[#25252B] bg-[#09090B] px-3 py-1.5 font-mono text-[12px] text-[#F4F4F5] focus:border-[#E2B96F] focus:outline-none disabled:opacity-50"
                  >
                    {sortedNodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.id} ({n.type})
                      </option>
                    ))}
                  </select>
                </div>

                <label className="mb-2 flex items-center gap-2 text-[12px] text-[#F4F4F5]">
                  <input
                    type="checkbox"
                    checked={edgeRevocable}
                    onChange={(e) => setEdgeRevocable(e.target.checked)}
                    className="accent-[#E2B96F]"
                  />
                  Revocable
                </label>

                <button
                  type="submit"
                  disabled={sortedNodes.length < 2}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#E2B96F] px-3.5 py-1.5 text-[12px] font-medium text-[#140F05] transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Edge
                </button>

                {edgeError && (
                  <div className="flex w-full items-center gap-1.5 rounded-lg border border-[#EF4444]/70 bg-[#2C1116] px-2.5 py-1.5 text-[11px] text-[#FCA5A5]">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                    <span>{edgeError}</span>
                  </div>
                )}
              </form>

              {/* Edge List */}
              <div className="space-y-2">
                {sortedEdges.map((edge) => (
                  <div
                    key={`${edge.source}->${edge.target}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#25252B] bg-[#16161A]/60 px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2 font-mono text-[12px] text-[#F4F4F5]">
                      <span className="truncate">{edge.source}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#52525E]" />
                      <span className="truncate">{edge.target}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleEdgeRevocable(edge.source, edge.target)
                        }
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                          edge.revocable
                            ? "border-[#E2B96F]/70 bg-[#261F12] text-[#F5DFB0] hover:bg-[#332917]"
                            : "border-[#52525E] bg-[#1E1E24] text-[#9E9EA9] hover:text-[#F4F4F5]"
                        }`}
                      >
                        {edge.revocable ? "Revocable" : "Locked"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteEdge(edge.source, edge.target)}
                        aria-label={`Delete edge ${edge.source} to ${edge.target}`}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-[#25252B] bg-[#101013] text-[#9E9EA9] hover:border-[#EF4444] hover:bg-[#2C1116] hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                {sortedEdges.length === 0 && (
                  <div className="rounded-lg border border-dashed border-[#25252B] p-6 text-center text-[12px] text-[#9E9EA9]">
                    No edges yet. Connect two nodes above.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-end border-t border-[#25252B] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#25252B] bg-[#16161A] px-4 py-2 text-[13px] font-medium text-[#F4F4F5] transition-colors hover:bg-[#1E1E24]"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}
