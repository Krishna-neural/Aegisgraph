"""Graph loading, validation, reachability, minimum-cut, revocation, and reset."""

from __future__ import annotations

import copy
import hashlib
import json
from collections import deque
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

import networkx as nx

VALID_NODE_TYPES: frozenset[str] = frozenset(
    {"user", "device", "agent", "token", "tool", "secret"}
)
VALID_SENSITIVITIES: frozenset[str] = frozenset(
    {"critical", "high", "medium", "low"}
)
EXPOSURE_SOURCE_TYPES: frozenset[str] = frozenset({"agent", "user", "device"})


def _require_non_empty_str(value: Any, field: str, context: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{context}: '{field}' must be a non-empty string")
    return value


def _validate_target_ids(targets: Iterable[str]) -> list[str]:
    if isinstance(targets, (str, bytes)):
        raise ValueError("'targets' must be an iterable of node IDs, not a string")
    result: list[str] = []
    for item in targets:
        result.append(_require_non_empty_str(item, "target", "targets"))
    return sorted(set(result))


def build_graph(raw: Any) -> nx.DiGraph:
    """Validate a raw JSON graph object and build a NetworkX DiGraph."""
    if not isinstance(raw, dict):
        raise ValueError("Graph JSON must be an object with 'nodes' and 'edges' lists")
    if "nodes" not in raw or "edges" not in raw:
        raise ValueError("Graph JSON must contain both 'nodes' and 'edges'")

    nodes = raw["nodes"]
    edges = raw["edges"]
    if not isinstance(nodes, list):
        raise ValueError("'nodes' must be a list")
    if not isinstance(edges, list):
        raise ValueError("'edges' must be a list")

    graph = nx.DiGraph()
    seen_ids: set[str] = set()
    tool_flag_errors: list[str] = []

    for idx, node in enumerate(nodes):
        ctx = f"node[{idx}]"
        if not isinstance(node, dict):
            raise ValueError(f"{ctx} must be an object")

        node_id = _require_non_empty_str(node.get("id"), "id", ctx)
        if node_id in seen_ids:
            raise ValueError(f"Duplicate node id: '{node_id}'")
        seen_ids.add(node_id)

        node_type = _require_non_empty_str(node.get("type"), "type", f"node '{node_id}'")
        if node_type not in VALID_NODE_TYPES:
            raise ValueError(
                f"node '{node_id}': unknown type '{node_type}' "
                f"(allowed: {sorted(VALID_NODE_TYPES)})"
            )

        attrs: dict[str, Any] = {"type": node_type}

        if "label" in node:
            attrs["label"] = _require_non_empty_str(
                node["label"], "label", f"node '{node_id}'"
            )
        else:
            attrs["label"] = node_id

        if "sensitivity" in node:
            sensitivity = node["sensitivity"]
            if (
                not isinstance(sensitivity, str)
                or sensitivity not in VALID_SENSITIVITIES
            ):
                raise ValueError(
                    f"node '{node_id}': invalid 'sensitivity' value {sensitivity!r} "
                    f"(allowed: {sorted(VALID_SENSITIVITIES)})"
                )
            attrs["sensitivity"] = sensitivity

        if node_type == "tool":
            missing_flags: list[str] = []
            for bool_field in ("untrusted_input", "external", "private_data"):
                if bool_field not in node:
                    missing_flags.append(bool_field)
                elif not isinstance(node[bool_field], bool):
                    tool_flag_errors.append(
                        f"node '{node_id}': '{bool_field}' must be a boolean"
                    )
                else:
                    attrs[bool_field] = node[bool_field]
            if missing_flags:
                fields_text = ", ".join(f"'{field}'" for field in missing_flags)
                tool_flag_errors.append(
                    f"node '{node_id}': missing required boolean {fields_text}"
                )
            for opt_bool in ("scoped_to_sender", "reply_to_sender"):
                if opt_bool in node:
                    val = node[opt_bool]
                    if not isinstance(val, bool):
                        tool_flag_errors.append(
                            f"node '{node_id}': '{opt_bool}' must be a boolean"
                        )
                    else:
                        attrs[opt_bool] = val
            if (
                attrs.get("scoped_to_sender") is True
                and attrs.get("private_data") is False
            ):
                tool_flag_errors.append(
                    f"node '{node_id}': 'scoped_to_sender' requires 'private_data' to be true"
                )
            if (
                attrs.get("reply_to_sender") is True
                and attrs.get("external") is False
            ):
                tool_flag_errors.append(
                    f"node '{node_id}': 'reply_to_sender' requires 'external' to be true"
                )
        else:
            for bool_field in (
                "untrusted_input",
                "external",
                "private_data",
                "scoped_to_sender",
                "reply_to_sender",
            ):
                if bool_field in node:
                    val = node[bool_field]
                    if not isinstance(val, bool):
                        raise ValueError(
                            f"node '{node_id}': '{bool_field}' must be a boolean"
                        )
                    attrs[bool_field] = val

        if "allow" in node:
            allow = node["allow"]
            if not isinstance(allow, list) or not all(
                isinstance(item, str) and bool(item.strip()) for item in allow
            ):
                raise ValueError(
                    f"node '{node_id}': 'allow' must be a list of non-empty strings"
                )
            attrs["allow"] = list(allow)

        graph.add_node(node_id, **attrs)

    if tool_flag_errors:
        raise ValueError("; ".join(tool_flag_errors))

    seen_edges: set[tuple[str, str]] = set()
    for idx, edge in enumerate(edges):
        ctx = f"edge[{idx}]"
        if not isinstance(edge, dict):
            raise ValueError(f"{ctx} must be an object")

        source = _require_non_empty_str(edge.get("source"), "source", ctx)
        target = _require_non_empty_str(edge.get("target"), "target", ctx)

        if source not in graph:
            raise ValueError(f"{ctx}: unknown source node '{source}'")
        if target not in graph:
            raise ValueError(f"{ctx}: unknown target node '{target}'")

        pair = (source, target)
        if pair in seen_edges:
            raise ValueError(f"Duplicate edge: '{source}' -> '{target}'")
        seen_edges.add(pair)

        revocable = edge.get("revocable", True)
        if not isinstance(revocable, bool):
            raise ValueError(
                f"{ctx} ('{source}' -> '{target}'): 'revocable' must be a boolean"
            )

        edge_attrs: dict[str, Any] = {"revocable": revocable}
        if "required" in edge:
            required = edge["required"]
            if not isinstance(required, bool):
                raise ValueError(
                    f"{ctx} ('{source}' -> '{target}'): 'required' must be a boolean"
                )
            if required:
                edge_attrs["required"] = True

        graph.add_edge(source, target, **edge_attrs)

    return graph


def load_graph(path: str | Path) -> nx.DiGraph:
    """Load and validate a graph JSON file from disk."""
    graph_path = Path(path)
    try:
        with graph_path.open("r", encoding="utf-8") as handle:
            raw = json.load(handle)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Malformed graph JSON in '{graph_path}': {exc}") from exc
    return build_graph(raw)


def serialize_graph(graph: nx.DiGraph) -> dict[str, list[dict[str, Any]]]:
    """Serialize a NetworkX DiGraph deterministically to the API JSON format."""
    nodes = [
        {"id": node_id, **graph.nodes[node_id]}
        for node_id in sorted(graph.nodes)
    ]
    edges = [
        {
            "source": source,
            "target": target,
            "revocable": bool(graph.edges[source, target].get("revocable", True)),
            **(
                {"required": True}
                if bool(graph.edges[source, target].get("required", False))
                else {}
            ),
        }
        for source, target in sorted(graph.edges)
    ]
    return {"nodes": nodes, "edges": edges}


def canonical_graph_payload(graph: nx.DiGraph) -> dict[str, list[dict[str, Any]]]:
    """Return a deterministic canonical representation of security-relevant graph state."""
    nodes: list[dict[str, Any]] = []
    for node_id in sorted(graph.nodes):
        data = graph.nodes[node_id]
        entry: dict[str, Any] = {
            "id": node_id,
            "type": data.get("type"),
            "label": data.get("label", node_id),
            "untrusted_input": bool(data.get("untrusted_input", False)),
            "external": bool(data.get("external", False)),
            "private_data": bool(data.get("private_data", False)),
            "scoped_to_sender": bool(data.get("scoped_to_sender", False)),
            "reply_to_sender": bool(data.get("reply_to_sender", False)),
            "allow": sorted(set(data.get("allow", []))),
        }
        if "sensitivity" in data:
            entry["sensitivity"] = data["sensitivity"]
        nodes.append(entry)
    edges = [
        {
            "source": source,
            "target": target,
            "revocable": bool(graph.edges[source, target].get("revocable", True)),
            "required": bool(graph.edges[source, target].get("required", False)),
        }
        for source, target in sorted(graph.edges)
    ]
    return {"nodes": nodes, "edges": edges}


def compute_graph_hash(graph: nx.DiGraph) -> str:
    """Return the deterministic SHA-256 hex digest of a canonical graph."""
    canonical_json = json.dumps(
        canonical_graph_payload(graph),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    return hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()


def tool_reaches_secret(graph: nx.DiGraph, tool: str) -> bool:
    """Return True if a secret is reachable from the tool at any depth."""
    if tool not in graph:
        return False
    return any(
        graph.nodes[node].get("type") == "secret"
        for node in nx.descendants(graph, tool)
    )


def tool_grants_resource(graph: nx.DiGraph, tool: str, resource: str) -> bool:
    """Direct edge, or a secret the tool reaches through intermediate nodes."""
    if resource not in graph or resource == tool:
        return False
    if graph.has_edge(tool, resource):
        return True
    return graph.nodes[resource].get("type") == "secret" and nx.has_path(
        graph, tool, resource
    )


def reachable_critical(graph: nx.DiGraph, node_id: str) -> list[str]:
    """Return sorted IDs of critical secrets reachable from node_id.

    Uses arbitrary-depth directed reachability (nx.descendants), which excludes
    node_id itself. Raises KeyError if node_id is not in graph.
    """
    if node_id not in graph:
        raise KeyError(f"Unknown node: '{node_id}'")
    return sorted(
        node
        for node in nx.descendants(graph, node_id)
        if graph.nodes[node].get("type") == "secret"
        and graph.nodes[node].get("sensitivity") == "critical"
    )


def shortest_path(graph: nx.DiGraph, source: str, target: str) -> list[str] | None:
    """Return the shortest directed path from source to target, or None if unreachable.

    Tie-breaking: BFS explores outgoing neighbors in sorted (lexicographical)
    order, so when multiple shortest paths exist the lexicographically smallest
    node-ID sequence is returned deterministically.
    """
    if source not in graph:
        raise KeyError(f"Unknown node: '{source}'")
    if target not in graph:
        raise KeyError(f"Unknown node: '{target}'")
    if source == target:
        return [source]

    queue: deque[str] = deque([source])
    parent: dict[str, str | None] = {source: None}

    while queue:
        current = queue.popleft()
        for neighbor in sorted(graph.successors(current)):
            if neighbor in parent:
                continue
            parent[neighbor] = current
            if neighbor == target:
                path: list[str] = []
                cursor: str | None = target
                while cursor is not None:
                    path.append(cursor)
                    cursor = parent[cursor]
                path.reverse()
                return path
            queue.append(neighbor)

    return None


def node_reach(graph: nx.DiGraph, node_id: str) -> dict[str, Any]:
    """Return full downstream and upstream reachability for node_id.

    The selected node has depth 0 and is excluded from both node arrays.
    All active edges whose endpoints both belong to {node_id} + side nodes are
    included (not only shortest-path edges). Nodes sort by (depth, id); edges
    sort by (source, target).
    """
    if node_id not in graph:
        raise KeyError(f"Unknown node: '{node_id}'")

    def _side(directed: nx.DiGraph) -> tuple[dict[str, int], list[tuple[str, str]]]:
        depths = dict(nx.single_source_shortest_path_length(directed, node_id))
        depths.pop(node_id, None)
        keep = set(depths) | {node_id}
        edges = [(u, v) for u, v in directed.edges if u in keep and v in keep]
        return depths, edges

    down_depths, down_pairs = _side(graph)
    up_depths, up_rev_pairs = _side(graph.reverse(copy=False))
    up_pairs = [(v, u) for u, v in up_rev_pairs]

    down_nodes = [
        {"id": nid, "depth": depth}
        for nid, depth in sorted(
            down_depths.items(), key=lambda item: (item[1], item[0])
        )
    ]
    up_nodes = [
        {"id": nid, "depth": depth}
        for nid, depth in sorted(
            up_depths.items(), key=lambda item: (item[1], item[0])
        )
    ]
    down_edges = [
        {
            "source": u,
            "target": v,
            "revocable": bool(graph.edges[u, v].get("revocable", True)),
        }
        for u, v in sorted(down_pairs)
    ]
    up_edges = [
        {
            "source": u,
            "target": v,
            "revocable": bool(graph.edges[u, v].get("revocable", True)),
        }
        for u, v in sorted(up_pairs)
    ]
    both = sorted(set(down_depths) & set(up_depths))
    critical_downstream = sorted(
        nid
        for nid in down_depths
        if graph.nodes[nid].get("sensitivity") == "critical"
    )
    return {
        "node_id": node_id,
        "downstream": {"nodes": down_nodes, "edges": down_edges},
        "upstream": {"nodes": up_nodes, "edges": up_edges},
        "both": both,
        "critical_downstream": critical_downstream,
        "counts": {
            "downstream_nodes": len(down_nodes),
            "upstream_nodes": len(up_nodes),
            "downstream_edges": len(down_edges),
            "upstream_edges": len(up_edges),
        },
    }


def paths_to_node(
    graph: nx.DiGraph,
    node_id: str,
    limit: int = 10,
) -> dict[str, Any]:
    """Return upstream origin nodes and shortest directed paths reaching node_id."""
    if node_id not in graph:
        raise KeyError(f"Unknown node: '{node_id}'")
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1 or limit > 50:
        raise ValueError("limit must be an integer between 1 and 50")

    origins = sorted(
        node
        for node in nx.ancestors(graph, node_id)
        if graph.nodes[node].get("type") in EXPOSURE_SOURCE_TYPES
    )
    all_paths: list[list[str]] = []
    for origin in origins:
        path = shortest_path(graph, origin, node_id)
        if path is not None:
            all_paths.append(path)
    all_paths.sort(key=lambda p: (len(p), p))

    bounded = all_paths[:limit]
    return {
        "target": node_id,
        "limit": limit,
        "total_origins": len(all_paths),
        "truncated": len(all_paths) > limit,
        "direct_predecessors": sorted(graph.predecessors(node_id)),
        "paths": [
            {
                "origin": path[0],
                "origin_type": graph.nodes[path[0]].get("type"),
                "hops": len(path) - 1,
                "direct": len(path) == 2,
                "path": path,
            }
            for path in bounded
        ],
    }


def compute_path(
    graph: nx.DiGraph,
    agent: str,
    tool: str,
    resource: str | None = None,
) -> list[str]:
    """Return deterministic shortest agent -> tool (optionally -> resource) path, or []."""
    if agent not in graph or tool not in graph:
        return []
    path = shortest_path(graph, agent, tool)
    if path is None:
        return []
    if resource and tool_grants_resource(graph, tool, resource):
        path.extend(shortest_path(graph, tool, resource)[1:])
    return path


def _is_protected_edge(data: dict[str, Any]) -> bool:
    """Return True if automated min-cut must never recommend removing this edge."""
    return (not data.get("revocable", True)) or bool(data.get("required", False))


def _build_protected_subgraph(graph: nx.DiGraph) -> nx.DiGraph:
    """Return a subgraph containing only non-revocable and required edges."""
    protected = nx.DiGraph()
    protected.add_nodes_from(graph.nodes)
    for u, v, data in graph.edges(data=True):
        if _is_protected_edge(data):
            protected.add_edge(u, v)
    return protected


def _blocking_paths_message(
    protected_graph: nx.DiGraph,
    sources: Iterable[str],
    uncuttable: Sequence[str],
    cuttable: Sequence[str] = (),
) -> str:
    """Build a message naming uncuttable targets and their shortest blocking paths."""
    src_list = sorted(set(sources))
    blocking_paths: list[str] = []
    for target in uncuttable:
        candidates: list[list[str]] = []
        for src in src_list:
            path = shortest_path(protected_graph, src, target)
            if path is not None:
                candidates.append(path)
        if candidates:
            best = min(candidates, key=lambda p: (len(p), p))
            blocking_paths.append(" -> ".join(best))
    msg = f"No revocable cut exists for: {', '.join(uncuttable)}."
    if blocking_paths:
        msg += f" Blocking path(s): {'; '.join(blocking_paths)}."
    if cuttable:
        msg += (
            " Computed minimum revocations for remaining target(s): "
            f"{', '.join(cuttable)}."
        )
    return msg


def _non_revocable_reachable(graph: nx.DiGraph, source: str) -> set[str]:
    """Return nodes reachable from source using only non-revocable or required edges."""
    protected = _build_protected_subgraph(graph)
    return {source, *nx.descendants(protected, source)}


def _unique_sink_id(graph: nx.DiGraph) -> str:
    return _unique_temp_id(graph, "_SINK")


def _unique_temp_id(graph: nx.DiGraph, base: str, avoid: set[str] | None = None) -> str:
    reserved = avoid or set()
    candidate = base
    while candidate in graph or candidate in reserved:
        candidate = f"_{candidate}"
    return candidate


def _multi_source_min_revocations(
    graph: nx.DiGraph,
    sources: Iterable[str],
    targets: Iterable[str],
) -> tuple[list[tuple[str, str]], str | None]:
    """Compute a combined revocable edge cut per (source, target) pair.

    For each target secret, sources that already have a protected path
    (strictly along non-revocable or required edges) to that target are
    excluded from that target's cut so they never drop the secret for other
    sources. Each target's minimum cut is computed against its remaining
    cuttable sources (cutting closest to those sources), then unioned.

    Note: because per-target cuts are computed independently and unioned, the
    combined result is NOT guaranteed to be the single smallest global cut when
    multiple secrets share alternative revocable edges. Required and
    non-revocable edges are never recommended.
    """
    unique_sources = sorted(set(sources))
    unique_targets = _validate_target_ids(targets)
    for src in unique_sources:
        if src not in graph:
            raise KeyError(f"Unknown node: '{src}'")
    for target in unique_targets:
        if target not in graph:
            raise KeyError(f"Unknown node: '{target}'")

    if not unique_sources or not unique_targets:
        return [], None

    protected = _build_protected_subgraph(graph)
    combined_revocations: set[tuple[str, str]] = set()
    protected_messages: list[str] = []
    fully_cuttable_targets: list[str] = []

    for target in unique_targets:
        protected_sources: list[str] = []
        blocking_paths: list[str] = []
        cuttable_sources: list[str] = []

        for src in unique_sources:
            if src == target or nx.has_path(protected, src, target):
                protected_sources.append(src)
                path = shortest_path(protected, src, target)
                if path is not None:
                    blocking_paths.append(" -> ".join(path))
            elif nx.has_path(graph, src, target):
                cuttable_sources.append(src)

        if cuttable_sources:
            flow_graph = nx.DiGraph()
            flow_graph.add_nodes_from(graph.nodes)
            for u, v, data in graph.edges(data=True):
                if _is_protected_edge(data):
                    flow_graph.add_edge(u, v)  # uncapacitated = never recommended
                else:
                    flow_graph.add_edge(u, v, capacity=1)

            super_source = _unique_temp_id(graph, "_SOURCE")
            for src in cuttable_sources:
                flow_graph.add_edge(super_source, src)  # uncapacitated

            try:
                # Cut the reversed graph so equal-size cuts stay closest to the
                # cuttable sources and leave shared downstream access intact.
                _, (_, part_a) = nx.minimum_cut(
                    flow_graph.reverse(copy=True), target, super_source
                )
                part_b = set(flow_graph) - part_a
                target_cut = [
                    (u, v)
                    for u, v in graph.edges()
                    if u in part_a
                    and v in part_b
                    and not _is_protected_edge(graph.edges[u, v])
                ]
                combined_revocations.update(target_cut)
            except nx.NetworkXUnbounded:
                protected_messages.append(
                    _blocking_paths_message(protected, cuttable_sources, [target])
                )
                continue

        if protected_sources:
            part = (
                f"No revocable cut exists for: {target} from "
                f"{', '.join(protected_sources)}."
            )
            if blocking_paths:
                part += f" Blocking path(s): {'; '.join(blocking_paths)}."
            if cuttable_sources:
                part += (
                    " Recommended cut removes access for remaining source(s): "
                    f"{', '.join(cuttable_sources)}."
                )
            protected_messages.append(part)
        elif cuttable_sources:
            fully_cuttable_targets.append(target)

    message: str | None = None
    if protected_messages:
        if fully_cuttable_targets:
            protected_messages.append(
                "Computed revocable cut for remaining target(s): "
                f"{', '.join(fully_cuttable_targets)}."
            )
        message = " ".join(protected_messages)

    return sorted(combined_revocations), message


def min_revocations(
    graph: nx.DiGraph,
    source: str,
    targets: Iterable[str],
) -> tuple[list[tuple[str, str]], str | None]:
    """Compute a single minimum-cardinality revocable edge cut to a virtual super-sink.

    Every revocable edge has unit capacity (1); non-revocable edges are
    uncapacitated (infinite capacity). Targets that cannot be disconnected by
    any revocable edge are reported in the returned message while a single cut
    is still computed for the remaining targets.
    """
    if source not in graph:
        raise KeyError(f"Unknown node: '{source}'")

    unique_targets = _validate_target_ids(targets)
    for target in unique_targets:
        if target not in graph:
            raise KeyError(f"Unknown node: '{target}'")

    if not unique_targets:
        return [], None

    # A target has no finite revocable cut iff it is reachable from source
    # strictly along non-revocable or required edges (including target == source).
    protected = _build_protected_subgraph(graph)
    unbounded_nodes = {source, *nx.descendants(protected, source)}
    uncuttable = [t for t in unique_targets if t in unbounded_nodes]
    cuttable = [t for t in unique_targets if t not in unbounded_nodes]

    if not cuttable:
        return [], _blocking_paths_message(protected, [source], uncuttable)

    flow_graph = nx.DiGraph()
    flow_graph.add_nodes_from(graph.nodes)
    for u, v, data in graph.edges(data=True):
        if _is_protected_edge(data):
            flow_graph.add_edge(u, v)  # uncapacitated = never recommended for cut
        else:
            flow_graph.add_edge(u, v, capacity=1)

    sink = _unique_sink_id(graph)
    for target in cuttable:
        flow_graph.add_edge(target, sink)  # uncapacitated virtual super-sink edge

    try:
        # Cut the reversed graph so that, among equally small cuts, we get the one
        # closest to the compromised node: other people keep their access.
        _, (_, part_a) = nx.minimum_cut(flow_graph.reverse(copy=True), sink, source)
        part_b = set(flow_graph) - part_a
    except nx.NetworkXUnbounded:
        all_targets = sorted(uncuttable + cuttable)
        return [], _blocking_paths_message(protected, [source], all_targets)

    revocations = sorted(
        (u, v) for u, v in graph.edges() if u in part_a and v in part_b
    )

    message: str | None = None
    if uncuttable:
        message = _blocking_paths_message(protected, [source], uncuttable, cuttable)
    return revocations, message


def compute_cut_impact(
    graph: nx.DiGraph,
    edge_pairs: Iterable[Sequence[str]],
) -> dict[str, Any]:
    """Compute every node losing access to any tool or secret, plus required-edge warnings."""
    edges = _validate_edge_pairs(edge_pairs)
    missing_edges: list[list[str]] = []
    non_revocable_edges: list[list[str]] = []
    required_edges: list[list[str]] = []
    required_warnings: list[str] = []
    removable: list[tuple[str, str]] = []

    for source, target in edges:
        if not graph.has_edge(source, target):
            missing_edges.append([source, target])
            continue
        data = graph.edges[source, target]
        if bool(data.get("required", False)):
            required_edges.append([source, target])
            required_warnings.append(
                f"Edge '{source}' -> '{target}' is marked required. "
                "Revoking it may break essential access."
            )
        if not data.get("revocable", True):
            non_revocable_edges.append([source, target])
        else:
            removable.append((source, target))

    after = graph.copy()
    after.remove_edges_from(removable)

    affected_nodes: list[dict[str, Any]] = []
    for node_id in sorted(graph.nodes):
        before_access = {
            target
            for target in nx.descendants(graph, node_id)
            if graph.nodes[target].get("type") in {"tool", "secret"}
        }
        after_access = {
            target
            for target in nx.descendants(after, node_id)
            if after.nodes[target].get("type") in {"tool", "secret"}
        }
        lost = sorted(before_access - after_access)
        if lost:
            affected_nodes.append(
                {
                    "node": node_id,
                    "label": graph.nodes[node_id].get("label", node_id),
                    "type": graph.nodes[node_id].get("type"),
                    "loses": lost,
                    "loses_tools": [
                        nid for nid in lost if graph.nodes[nid].get("type") == "tool"
                    ],
                    "loses_secrets": [
                        nid for nid in lost if graph.nodes[nid].get("type") == "secret"
                    ],
                }
            )

    return {
        "edges": [[u, v] for u, v in edges],
        "missing_edges": missing_edges,
        "non_revocable_edges": non_revocable_edges,
        "required_edges": required_edges,
        "required_warnings": required_warnings,
        "affected_nodes": affected_nodes,
    }


def _validate_edge_pairs(edge_pairs: Any) -> list[tuple[str, str]]:
    if isinstance(edge_pairs, (str, bytes, dict)) or not isinstance(
        edge_pairs, Iterable
    ):
        raise ValueError("edge_pairs must be a sequence of [source, target] pairs")

    validated: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for idx, pair in enumerate(edge_pairs):
        ctx = f"edge_pairs[{idx}]"
        if isinstance(pair, (str, bytes)) or not isinstance(pair, Sequence):
            raise ValueError(f"{ctx} must be a 2-element [source, target] pair")
        if len(pair) != 2:
            raise ValueError(f"{ctx} must contain exactly 2 node IDs")
        source = _require_non_empty_str(pair[0], "source", ctx)
        target = _require_non_empty_str(pair[1], "target", ctx)
        edge = (source, target)
        if edge not in seen:
            seen.add(edge)
            validated.append(edge)
    return validated


class GraphEngine:
    """Stateful permission graph engine shared by the simulator and runtime guard."""

    def __init__(self, graph: nx.DiGraph) -> None:
        self.imported = False
        self._baseline: nx.DiGraph = copy.deepcopy(graph)
        self.graph: nx.DiGraph = copy.deepcopy(graph)

    @classmethod
    def from_file(cls, path: str | Path) -> "GraphEngine":
        """Load a validated graph JSON file into a new GraphEngine."""
        return cls(load_graph(path))

    @classmethod
    def from_raw(cls, raw: Any) -> "GraphEngine":
        """Validate raw JSON graph data into a new GraphEngine."""
        return cls(build_graph(raw))

    @property
    def baseline(self) -> nx.DiGraph:
        """Return a defensive deep copy of the untouched baseline graph."""
        return copy.deepcopy(self._baseline)

    def serialize(self) -> dict[str, list[dict[str, Any]]]:
        """Serialize the active graph for API responses."""
        return serialize_graph(self.graph)

    def graph_hash(self) -> str:
        """Return the canonical SHA-256 digest of the active graph."""
        return compute_graph_hash(self.graph)

    def reachable_critical(self, node_id: str) -> list[str]:
        """Return sorted IDs of critical secrets reachable from node_id."""
        return reachable_critical(self.graph, node_id)

    def shortest_path(self, source: str, target: str) -> list[str] | None:
        """Return the deterministic shortest directed path from source to target."""
        return shortest_path(self.graph, source, target)

    def reverse_paths_to(self, node_id: str, limit: int = 10) -> dict[str, Any]:
        """Return upstream origin nodes and shortest paths reaching node_id."""
        return paths_to_node(self.graph, node_id, limit=limit)

    def reach(self, node_id: str) -> dict[str, Any]:
        """Return full downstream and upstream reachability for node_id."""
        return node_reach(self.graph, node_id)

    def min_revocations(
        self,
        source: str,
        targets: Iterable[str],
    ) -> tuple[list[tuple[str, str]], str | None]:
        """Compute minimum-cardinality revocable edge cut for source -> targets."""
        return min_revocations(self.graph, source, targets)

    def simulate_compromise(self, node_id: str) -> dict[str, Any]:
        """Return critical secrets, shortest paths, min revocations, and message."""
        critical = self.reachable_critical(node_id)
        paths: list[list[str]] = []
        for target in critical:
            path = self.shortest_path(node_id, target)
            if path is not None:
                paths.append(path)
        revocations, message = self.min_revocations(node_id, critical)
        # Who else loses critical access if these cuts are applied?
        after = self.graph.copy()
        after.remove_edges_from(revocations)
        also_affected = []
        for other, data in sorted(self.graph.nodes(data=True)):
            if other == node_id or data.get("type") not in EXPOSURE_SOURCE_TYPES:
                continue
            lost = sorted(
                set(reachable_critical(self.graph, other))
                - set(reachable_critical(after, other))
            )
            if lost:
                also_affected.append({"node": other, "loses": lost})
        return {
            "critical": critical,
            "paths": paths,
            **({"also_affected": also_affected} if also_affected else {}),
            "revocations": [[u, v] for u, v in revocations],
            "message": message,
        }

    def organization_exposure(self) -> dict[str, Any]:
        """Compute organization-wide exposure across all agent, user, and device nodes.

        Counts each reachable critical secret once, computes per-target revocable
        cuts excluding only sources with protected (non-revocable or required)
        paths to that target (unioned; not guaranteed globally fewest), and
        reports revoked edges derived from baseline minus active graph.
        """
        sources = sorted(
            node_id
            for node_id, data in self.graph.nodes(data=True)
            if data.get("type") in EXPOSURE_SOURCE_TYPES
        )
        critical_set: set[str] = set()
        high_set: set[str] = set()
        for src in sources:
            critical_set.update(self.reachable_critical(src))
            high_set.update(
                node
                for node in nx.descendants(self.graph, src)
                if self.graph.nodes[node].get("type") == "secret"
                and self.graph.nodes[node].get("sensitivity") == "high"
            )
        critical = sorted(critical_set)
        high = sorted(high_set)

        paths: list[list[str]] = []
        for target in critical:
            candidates: list[list[str]] = []
            for src in sources:
                path = self.shortest_path(src, target)
                if path is not None and len(path) > 1:
                    candidates.append(path)
            if candidates:
                best = min(candidates, key=lambda p: (len(p), p))
                paths.append(best)

        revocations, message = _multi_source_min_revocations(
            self.graph, sources, critical
        )
        revoked_edges = [
            [u, v]
            for u, v in sorted(set(self._baseline.edges()) - set(self.graph.edges()))
        ]
        return {
            "sources": sources,
            "critical": critical,
            "critical_count": len(critical),
            "high": high,
            "high_count": len(high),
            "paths": paths,
            "revocations": [[u, v] for u, v in revocations],
            "revoked_edges": revoked_edges,
            "message": message,
        }

    def remediation_report(
        self,
        *,
        graph_label: str = "unknown",
        graph_mode: str = "default",
    ) -> dict[str, Any]:
        """Generate evidence-based engineering remediation findings reusing min-cut.

        Never modifies edges or claims recommendations are applied unless backed
        by baseline-vs-active graph state.
        """
        exposure = self.organization_exposure()
        graph = self.graph
        agents = sorted(
            nid for nid, data in graph.nodes(data=True) if data.get("type") == "agent"
        )
        all_critical = sorted(
            nid
            for nid, data in graph.nodes(data=True)
            if data.get("type") == "secret" and data.get("sensitivity") == "critical"
        )

        # Build subgraph containing strictly non-revocable or required edges.
        non_rev = _build_protected_subgraph(graph)

        unfixable_paths: list[dict[str, Any]] = []
        revocable_paths: list[dict[str, Any]] = []

        for agent in agents:
            for target in all_critical:
                nr_path = shortest_path(non_rev, agent, target)
                if nr_path is not None and len(nr_path) > 1:
                    locked_edges = [
                        [nr_path[i], nr_path[i + 1]] for i in range(len(nr_path) - 1)
                    ]
                    required_on_path = [
                        [nr_path[i], nr_path[i + 1]]
                        for i in range(len(nr_path) - 1)
                        if bool(graph.edges[nr_path[i], nr_path[i + 1]].get("required", False))
                    ]
                    intermediate_tokens = [
                        n for n in nr_path[1:-1] if graph.nodes[n].get("type") == "token"
                    ]
                    intermediate_tools = [
                        n for n in nr_path[1:-1] if graph.nodes[n].get("type") == "tool"
                    ]
                    if required_on_path:
                        reason_text = (
                            "This path is protected by required or non-revocable edges, "
                            "so minimum-cut recommendations will not remove it automatically."
                        )
                        rec_text = (
                            f"Review required edge(s) {', '.join(f'{u}->{v}' for u, v in required_on_path)} "
                            f"or introduce an alternative revocable boundary along {' -> '.join(nr_path)}."
                        )
                    else:
                        reason_text = (
                            "Every edge along this path is marked revocable=false, "
                            "so minimum-cut revocation treats the path as infinite capacity "
                            "and cannot disconnect it automatically."
                        )
                        rec_text = (
                            f"Introduce a revocable authorization boundary or replace the "
                            f"static credential along {' -> '.join(nr_path)} "
                            f"(locked edges: {', '.join(f'{u}->{v}' for u, v in locked_edges)})."
                        )
                    unfixable_paths.append(
                        {
                            "agent": agent,
                            "intermediate_tokens": intermediate_tokens,
                            "intermediate_tools": intermediate_tools,
                            "target": target,
                            "path": nr_path,
                            "locked_edges": locked_edges,
                            "required_edges": required_on_path,
                            "reason": reason_text,
                            "recommendation": rec_text,
                            "status": "RECOMMENDED",
                        }
                    )
                    continue

                path = shortest_path(graph, agent, target)
                if path is not None and len(path) > 1:
                    path_revocable_edges = [
                        [path[i], path[i + 1]]
                        for i in range(len(path) - 1)
                        if graph.edges[path[i], path[i + 1]].get("revocable", True)
                    ]
                    revocable_paths.append(
                        {
                            "agent": agent,
                            "target": target,
                            "path": path,
                            "revocable_edges": path_revocable_edges,
                            "status": "RECOMMENDED",
                        }
                    )

        min_cut_recommendations = [
            {
                "edge": [u, v],
                "source": u,
                "target": v,
                "status": "RECOMMENDED",
                "reason": (
                    "Part of the recommended revocable cut disconnecting cuttable "
                    "access to reachable critical secrets (combined per-secret cuts; "
                    "not guaranteed to be the single fewest globally)."
                ),
            }
            for u, v in exposure["revocations"]
        ]

        applied_or_verified_cuts = [
            {
                "edge": [u, v],
                "source": u,
                "target": v,
                "status": "VERIFIED" if exposure["critical_count"] == 0 else "APPLIED",
                "reason": (
                    "Edge is removed from the active graph and no critical secrets remain reachable."
                    if exposure["critical_count"] == 0
                    else "Edge is removed from the active graph, though other critical exposure path(s) remain."
                ),
            }
            for u, v in exposure["revoked_edges"]
        ]

        engineering_recommendations: list[dict[str, Any]] = []

        # 1. Shared credentials reaching critical secrets.
        for nid, data in sorted(graph.nodes(data=True)):
            if data.get("type") != "token":
                continue
            preds = sorted(graph.predecessors(nid))
            crit_reach = reachable_critical(graph, nid)
            if len(preds) >= 2 and crit_reach:
                engineering_recommendations.append(
                    {
                        "category": "shared_credential",
                        "title": "Replace shared credentials with dedicated workload identities",
                        "status": "RECOMMENDED",
                        "affected_nodes": [nid, *preds[:6], *crit_reach[:4]],
                        "affected_edges": [[p, nid] for p in preds[:6]],
                        "evidence": (
                            f"Token '{nid}' is shared by {len(preds)} upstream principals "
                            f"and reaches critical secret(s): {', '.join(crit_reach)}."
                        ),
                    }
                )

        # 2. Non-revocable boundaries.
        if unfixable_paths:
            locked_set: list[list[str]] = []
            seen_locked: set[tuple[str, str]] = set()
            for item in unfixable_paths:
                for u, v in item["locked_edges"]:
                    if (u, v) not in seen_locked:
                        seen_locked.add((u, v))
                        locked_set.append([u, v])
            engineering_recommendations.append(
                {
                    "category": "non_revocable_boundary",
                    "title": "Introduce revocable authorization boundaries",
                    "status": "RECOMMENDED",
                    "affected_nodes": sorted(
                        {n for item in unfixable_paths for n in item["path"]}
                    ),
                    "affected_edges": locked_set,
                    "evidence": (
                        f"{len(unfixable_paths)} agent-to-critical path(s) rely solely on "
                        f"non-revocable edges and cannot be cut automatically."
                    ),
                }
            )

        # 3. Tools mixing critical access with general/untrusted capabilities.
        for nid, data in sorted(graph.nodes(data=True)):
            if data.get("type") != "tool":
                continue
            crit_reach = reachable_critical(graph, nid)
            if not crit_reach:
                continue
            non_crit = sorted(
                d
                for d in nx.descendants(graph, nid)
                if graph.nodes[d].get("type") == "secret"
                and graph.nodes[d].get("sensitivity") != "critical"
            )
            if data.get("untrusted_input") or non_crit:
                engineering_recommendations.append(
                    {
                        "category": "tool_separation",
                        "title": "Separate critical-resource access from general-purpose tools",
                        "status": "RECOMMENDED",
                        "affected_nodes": [nid, *crit_reach[:4], *non_crit[:4]],
                        "affected_edges": [[nid, s] for s in crit_reach[:4]],
                        "evidence": (
                            f"Tool '{nid}' reaches critical secret(s) ({', '.join(crit_reach)}) "
                            + (
                                "and accepts untrusted input."
                                if data.get("untrusted_input")
                                else f"and also reaches non-critical secret(s) ({', '.join(non_crit[:4])})."
                            )
                        ),
                    }
                )

        # 4. Overly broad external destination allowlists.
        for nid, data in sorted(graph.nodes(data=True)):
            if data.get("type") != "tool" or not data.get("external"):
                continue
            allow = data.get("allow", [])
            if len(allow) > 2 or any(a in ("*", "any") for a in allow):
                engineering_recommendations.append(
                    {
                        "category": "broad_allowlist",
                        "title": "Reduce overly broad external destination allowlists",
                        "status": "RECOMMENDED",
                        "affected_nodes": [nid],
                        "affected_edges": [],
                        "evidence": (
                            f"External tool '{nid}' allowlists {len(allow)} destination(s): "
                            f"{', '.join(allow[:6])}."
                        ),
                    }
                )

        # 5. Excessive agent-to-tool permissions.
        for agent in agents:
            reach_tools = sorted(
                d
                for d in nx.descendants(graph, agent)
                if graph.nodes[d].get("type") == "tool"
            )
            crit_reach = reachable_critical(graph, agent)
            if len(reach_tools) >= 4 and crit_reach:
                engineering_recommendations.append(
                    {
                        "category": "excessive_permissions",
                        "title": "Narrow excessive agent-to-tool permissions",
                        "status": "RECOMMENDED",
                        "affected_nodes": [agent, *crit_reach[:4]],
                        "affected_edges": [],
                        "evidence": (
                            f"Agent '{agent}' can reach {len(reach_tools)} tools "
                            f"and {len(crit_reach)} critical secret(s)."
                        ),
                    }
                )

        return {
            "graph_label": graph_label,
            "graph_hash": compute_graph_hash(graph),
            "graph_mode": graph_mode,
            "agents_examined": len(agents),
            "critical_resources_examined": len(all_critical),
            "reachable_critical_resources": exposure["critical"],
            "revocable_paths_count": len(revocable_paths),
            "unfixable_paths_count": len(unfixable_paths),
            "revocable_paths": revocable_paths,
            "unfixable_paths": unfixable_paths,
            "min_cut_recommendations": min_cut_recommendations,
            "applied_or_verified_cuts": applied_or_verified_cuts,
            "engineering_recommendations": engineering_recommendations,
            "message": exposure["message"],
        }

    def cut_impact(
        self,
        edge_pairs: Iterable[Sequence[str]],
    ) -> dict[str, Any]:
        """Preview every node losing tool or secret access and required-edge warnings."""
        return compute_cut_impact(self.graph, edge_pairs)

    def apply_revocations(
        self,
        edge_pairs: Iterable[Sequence[str]],
    ) -> dict[str, Any]:
        """Atomically validate and remove all requested revocable edges."""
        edges = _validate_edge_pairs(edge_pairs)
        required_warnings: list[str] = []

        for source, target in edges:
            if not self.graph.has_edge(source, target):
                raise ValueError(f"Edge does not exist: '{source}' -> '{target}'")
            edge_data = self.graph.edges[source, target]
            if not edge_data.get("revocable", True):
                raise ValueError(f"Edge is not revocable: '{source}' -> '{target}'")
            if bool(edge_data.get("required", False)):
                required_warnings.append(
                    f"Edge '{source}' -> '{target}' is marked required."
                )

        for source, target in edges:
            self.graph.remove_edge(source, target)

        return {
            "revoked": [[source, target] for source, target in edges],
            "count": len(edges),
            "required_warnings": required_warnings,
            "graph": self.serialize(),
        }

    def reset(self) -> dict[str, list[dict[str, Any]]]:
        """Restore the active graph from a deep copy of the baseline."""
        self.graph = copy.deepcopy(self._baseline)
        return self.serialize()
