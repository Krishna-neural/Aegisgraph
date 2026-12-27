"""Deterministic synthetic mock database for Organisation Studio simulations.

Completely separate from AegisGraph's operational SQLite audit database.
No real databases, customer records, credentials, or external connections.
"""

from __future__ import annotations

import copy
import hashlib
import json
from datetime import datetime, timezone
from typing import Any

SYNTHETIC_RESOURCE_CATALOG: dict[str, dict[str, Any]] = {
    "res_customer_db": {
        "resource_id": "res_customer_db",
        "label": "Customer Database (Synthetic)",
        "sensitivity": "critical",
        "synthetic_secret_ref": "FAKE_NEXORA_CUST_DB_KEY_001",
        "records": [
            {
                "record_id": "cust-syn-001",
                "account_name": "Northwind Demo Co",
                "tier": "enterprise",
                "contact_token": "FAKE_NEXORA_CUST_CONTACT_001",
            },
            {
                "record_id": "cust-syn-002",
                "account_name": "Contoso Sandbox Ltd",
                "tier": "standard",
                "contact_token": "FAKE_NEXORA_CUST_CONTACT_002",
            },
        ],
    },
    "res_payroll_db": {
        "resource_id": "res_payroll_db",
        "label": "Payroll Database (Synthetic)",
        "sensitivity": "critical",
        "synthetic_secret_ref": "FAKE_NEXORA_PAYROLL_KEY_001",
        "records": [
            {
                "record_id": "pay-syn-001",
                "cost_center": "FIN-DEMO",
                "batch_token": "FAKE_NEXORA_PAYROLL_BATCH_001",
            }
        ],
    },
    "res_prod_db": {
        "resource_id": "res_prod_db",
        "label": "Production Database (Synthetic)",
        "sensitivity": "critical",
        "synthetic_secret_ref": "FAKE_NEXORA_PROD_DB_KEY_001",
        "records": [
            {
                "record_id": "prod-syn-001",
                "service": "core-demo-api",
                "credential_token": "FAKE_NEXORA_PROD_CRED_001",
            }
        ],
    },
    "res_internal_api_cred": {
        "resource_id": "res_internal_api_cred",
        "label": "Internal API Credential (Synthetic)",
        "sensitivity": "medium",
        "synthetic_secret_ref": "FAKE_NEXORA_INTERNAL_CRED_001",
        "records": [
            {
                "record_id": "cfg-syn-001",
                "service": "config-demo",
                "api_token": "FAKE_NEXORA_CFG_TOKEN_001",
            }
        ],
    },
}


def compute_state_hash(snapshot: dict[str, Any]) -> str:
    """Return a deterministic SHA-256 hex digest of a mock resource snapshot."""
    canonical = json.dumps(
        snapshot,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def build_initial_snapshot(resource_ids: list[str] | None = None) -> dict[str, Any]:
    """Create a deterministic initial synthetic database snapshot for selected resources."""
    keys = sorted(set(resource_ids)) if resource_ids is not None else sorted(SYNTHETIC_RESOURCE_CATALOG)
    resources: dict[str, dict[str, Any]] = {}
    for rid in keys:
        if rid in SYNTHETIC_RESOURCE_CATALOG:
            resources[rid] = copy.deepcopy(SYNTHETIC_RESOURCE_CATALOG[rid])
        else:
            resources[rid] = {
                "resource_id": rid,
                "label": f"{rid} (Synthetic)",
                "sensitivity": "unknown",
                "synthetic_secret_ref": f"FAKE_SYNTHETIC_{rid.upper()}_001",
                "records": [
                    {
                        "record_id": f"{rid}-syn-001",
                        "value": f"FAKE_SYNTHETIC_RECORD_{rid.upper()}_001",
                    }
                ],
            }
    return {
        "resources": resources,
        "access_log": [],
        "synthetic_only": True,
    }


class MockResourceStore:
    """Isolated in-memory synthetic resource database with snapshots and hashes."""

    def __init__(self, initial_snapshot: dict[str, Any] | None = None) -> None:
        base = initial_snapshot if initial_snapshot is not None else build_initial_snapshot()
        self._baseline: dict[str, Any] = copy.deepcopy(base)
        self._state: dict[str, Any] = copy.deepcopy(base)

    def snapshot(self) -> dict[str, Any]:
        """Return a defensive deep copy of the current mock resource state."""
        return copy.deepcopy(self._state)

    def state_hash(self) -> str:
        """Return the canonical SHA-256 hash of the current mock state."""
        return compute_state_hash(self._state)

    def clone(self) -> "MockResourceStore":
        """Create a completely isolated clone from the current state."""
        return MockResourceStore(self._state)

    def reset(self) -> dict[str, Any]:
        """Restore the initial baseline synthetic snapshot."""
        self._state = copy.deepcopy(self._baseline)
        return self.snapshot()

    def read_resource(
        self,
        resource_id: str,
        *,
        actor: str,
        mode: str,
    ) -> dict[str, Any]:
        """Read a synthetic resource record and append an access marker in this snapshot."""
        res = self._state["resources"].get(resource_id)
        if res is None:
            raise KeyError(f"Synthetic resource not found: '{resource_id}'")
        entry = {
            "resource_id": resource_id,
            "actor": actor,
            "mode": mode,
            "action": "READ_SYNTHETIC_RECORD",
            "time": datetime.now(timezone.utc).isoformat(),
        }
        self._state["access_log"].append(entry)
        return {
            "resource_id": resource_id,
            "label": res["label"],
            "synthetic_only": True,
            "value": res["synthetic_secret_ref"],
            "records": copy.deepcopy(res["records"]),
        }
