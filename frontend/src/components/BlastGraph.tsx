import { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileJson,
  Globe,
  KeyRound,
  Laptop,
  Lock,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  User,
  Wrench,
} from "lucide-react";
import type { GraphEdge, GraphNode, GraphResponse } from "../types/api";
import type { BlastAnalysis, FixViewMode } from "../lib/blastmapEngine";
import { ConfirmDialog } from "./ConfirmDialog";

export type GraphDisplayMode = "paths" | "full";

interface CustomNodeData {
  node: GraphNode;
  isSelected: boolean;
  isCompromised: boolean;
  isExposedAsset: boolean;
  isContainedAsset: boolean;
  onAttackPath: boolean;
  dimmed: boolean;
  [key: string]: unknown;
}

const NODE_ICON: Record<GraphNode["type"], typeof Bot> = {
  user: User,
  device: Laptop,
  agent: Bot,
  token: KeyRound,
  tool: Wrench,
  secret: Lock,
};

/** Calm, low-noise node card inspired by Wiz / Linear. Max one subtle status cue. */
function AegisNode({ data }: NodeProps<Node<CustomNodeData>>) {
  const {
    node,
    isSelected,
    isCompromised,
    isExposedAsset,
    isContainedAsset,
    onAttackPath,
    dimmed,
  } = data;

  const Icon = isExposedAsset
    ? ShieldAlert
    : isContainedAsset
      ? CheckCircle2
      : NODE_ICON[node.type];

  let containerClass = "border-white/[0.09] bg-[#121216]";
  let iconClass = "bg-white/[0.05] text-[#9E9EA9]";
  let statusDot: { color: string; label: string } | null = null;

  if (isExposedAsset || isCompromised) {
    containerClass =
      "border-[#EF4444]/70 bg-[#1B1013] shadow-[0_0_24px_rgba(239,68,68,0.16)]";
    iconClass = "bg-[#EF4444]/15 text-[#FCA5A5]";
    statusDot = {
      color: "bg-[#EF4444]",
      label: isCompromised ? "Compromised" : "Exposed",
    };
  } else if (isContainedAsset) {
    containerClass = "border-[#22C55E]/60 bg-[#0D1A15]";
    iconClass = "bg-[#22C55E]/15 text-[#86EFAC]";
    statusDot = { color: "bg-[#22C55E]", label: "Contained" };
  } else if (isSelected) {
    containerClass =
      "border-[#E2B96F]/80 bg-[#181612] shadow-[0_0_20px_rgba(226,185,111,0.12)]";
    iconClass = "bg-[#E2B96F]/15 text-[#E2B96F]";
  } else if (onAttackPath) {
    containerClass = "border-[#EF4444]/40 bg-[#161316]";
    iconClass = "bg-[#EF4444]/10 text-[#FCA5A5]";
  } else if (node.type === "secret" && node.sensitivity === "critical") {
    statusDot = { color: "bg-[#EF4444]/80", label: "Critical" };
  } else if (node.untrusted_input) {
    statusDot = { color: "bg-[#F59E0B]", label: "Untrusted" };
  } else if (node.external) {
    statusDot = { color: "bg-[#E2B96F]", label: "External" };
  }

  return (
    <div
      className={`w-[248px] rounded-xl border px-3.5 py-3 text-left transition-all duration-150 ${containerClass}${
        dimmed ? "opacity-60" : "opacity-100"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-[#09090B] !bg-[#3F3F46]"
      />

      <div className="flex items-center gap-2.5">
        <div
          className={`flex h-8 w-8 shrink-0 items-