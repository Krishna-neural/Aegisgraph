"""Unit tests for the cross-platform one-command launcher (start.py)."""

from __future__ import annotations

import socket
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

import start


def test_check_python_version_rejects_old_python() -> None:
    ok, msg = start.check_python_version((3, 10, 9))
    assert ok is False
    assert "3.11" in msg

    ok_good, msg_good = start.check_python_version((3, 11, 0))
    assert ok_good is True
    assert msg_good is None


def test_check_node_and_npm_missing_and_too_old(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(start.shutil, "which", lambda name: None)
    ok, node_path, npm_path, err = start.check_node_and_npm()
    assert ok is False
    assert node_path is None
    assert npm_path is None
    assert err is not None and "node" in err.lower()

    def only_node(name: str) -> str | None:
        return "/usr/bin/node" if name == "node" else None

    monkeypatch.setattr(start.shutil, "which", only_node)
    ok_no_npm, _, _, err_no_npm = start.check_node_and_npm()
    assert ok_no_npm is False
    assert err_no_npm is not None and "npm" in err_no_npm.lower()

    def node_and_npm(name: str) -> str | None:
        return f"/usr/bin/{name}"

    monkeypatch.setattr(start.shutil, "which", node_and_npm)
    monkeypatch.setattr(
        start.subprocess,
        "run",
        lambda *a, **k: subprocess.CompletedProcess(a[0], 0, stdout="v18.20.0\n", stderr=""),
    )
    ok_old, _, _, err_old = start.check_node_and_npm()
    assert ok_old is False
    assert err_old is not None and "20" in err_old

    monkeypatch.setattr(
        start.subprocess,
        "run",
        lambda *a, **k: subprocess.CompletedProcess(a[0], 0, stdout="v22.12.0\n", stderr=""),
    )
    ok_good, n_bin, npm_bin, err_good = start.check_node_and_npm()
    assert ok_good is True
    assert n_bin == "/usr/bin/node"
    assert npm_bin == "/usr/bin/npm"
    assert err_good is None


def test_venv_python_path_windows_and_posix(tmp_path: Path) -> None:
    win = start.venv_python_path(tmp_path, is_windows=True)
    assert win == tmp_path / ".venv" / "Scripts" / "python.exe"
    posix = start.venv_python_path(tmp_path, is_windows=False)
    assert posix == tmp_path / ".venv" / "bin" / "python"


def test_is_port_in_use_detects_bound_socket_without_killing_it() -> None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", 0))
    sock.listen(1)
    try:
        port = sock.getsockname()[1]
        assert start.is_port_in_use("127.0.0.1", port) is True
        # Confirm our own listener socket is untouched and still listening.
        assert sock.fileno() != -1
    finally:
        sock.close()
    assert start.is_port_in_use("127.0.0.1", port) is False


def test_main_exits_plainly_when_port_is_in_use(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(start, "check_python_version", lambda *a, **k: (True, None))
    monkeypatch.setattr(
        start, "check_node_and_npm", lambda *a, **k: (True, "node", "npm", None)
    )
    monkeypatch.setattr(
        start,
        "is_port_in_use",
        lambda host, port: port == 8000,
    )
    code = start.main([])
    assert code == 1
    out = capsys.readouterr().out
    assert "8000" in out
    assert "already in use" in out.lower()


def test_resolve_admin_token_generates_or_fails_closed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("AEGIS_ADMIN_TOKEN", raising=False)
    tok = start.resolve_admin_token()
    assert len(tok) >= 32

    monkeypatch.setenv("AEGIS_ADMIN_TOKEN", "FAKE_LAUNCHER_TOKEN_123")
    assert start.resolve_admin_token() == "FAKE_LAUNCHER_TOKEN_123"

    monkeypatch.setenv("AEGIS_ADMIN_TOKEN", "   ")
    with pytest.raises(ValueError, match="AEGIS_ADMIN_TOKEN"):
        start.resolve_admin_token()


def test_format_ready_banner_contains_dashboard_link() -> None:
    banner = start.format_ready_banner("http://localhost:5173", "FAKE_TOK_ABC")
    assert "http://localhost:5173/#admin_token=FAKE_TOK_ABC" in banner
    assert "Ctrl+C" in banner


def test_main_exits_plainly_when_python_too_old(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(
        start,
        "check_python_version",
        lambda *a, **k: (False, "Python 3.11 or newer is required."),
    )
    assert start.main([]) == 1
    assert "3.11" in capsys.readouterr().out


def test_start_py_uses_only_stdlib_imports() -> None:
    import ast

    src = Path(start.__file__).read_text(encoding="utf-8")
    tree = ast.parse(src)
    imported: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.update(alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module.split(".")[0])
    # Ensure start.py can run before any pip install on a fresh clone.
    for forbidden in ("httpx", "fastapi", "uvicorn", "networkx", "pydantic", "pytest"):
        assert forbidden not in imported


def test_wait_for_ports_checks_early_exit(monkeypatch: pytest.MonkeyPatch) -> None:
    class FakeProc:
        def __init__(self, rc: int | None) -> None:
            self._rc = rc

        def poll(self) -> int | None:
            return self._rc

    ok, msg = start.wait_for_servers(
        backend_proc=FakeProc(1),  # type: ignore[arg-type]
        frontend_proc=FakeProc(None),  # type: ignore[arg-type]
        backend_port=8000,
        frontend_port=5173,
        timeout=5.0,
    )
    assert ok is False
    assert msg is not None and "backend" in msg.lower()


def test_node_version_parser_handles_prefixes() -> None:
    assert start.parse_node_major("v20.11.1") == 20
    assert start.parse_node_major("22.0.0\n") == 22
    assert start.parse_node_major("garbage") is None
