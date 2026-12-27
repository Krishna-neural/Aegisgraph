"""Cross-platform one-command launcher for AegisGraph (Windows, macOS, Linux).

Uses only the Python standard library so it runs before any virtual environment
or pip install on a fresh clone.
"""

from __future__ import annotations

import hashlib
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent
BACKEND_HOST = "127.0.0.1"
BACKEND_PORT = 8000
FRONTEND_HOST = "localhost"
FRONTEND_PORT = 5173
DASHBOARD_URL = f"http://{FRONTEND_HOST}:{FRONTEND_PORT}"
MIN_PYTHON = (3, 11)
MIN_NODE_MAJOR = 20
REQ_MARKER_NAME = ".aegis_requirements.sha256"


def check_python_version(
    version_info: tuple[int, ...] | None = None,
) -> tuple[bool, str | None]:
    info = tuple(version_info if version_info is not None else sys.version_info[:3])
    if info[:2] < MIN_PYTHON:
        found = ".".join(str(x) for x in info[:3])
        return (
            False,
            f"Python {MIN_PYTHON[0]}.{MIN_PYTHON[1]} or newer is required (found {found}). "
            "Install a newer Python and try again.",
        )
    return True, None


def parse_node_major(raw: str) -> int | None:
    match = re.search(r"v?(\d+)\.\d+\.\d+", raw.strip())
    if not match:
        return None
    return int(match.group(1))


def check_node_and_npm() -> tuple[bool, str | None, str | None, str | None]:
    node_path = shutil.which("node")
    if not node_path:
        return (
            False,
            None,
            None,
            f"Node.js {MIN_NODE_MAJOR} or newer is required, but 'node' was not found. "
            "Install Node.js from https://nodejs.org/ and try again.",
        )

    npm_path = shutil.which("npm")
    if not npm_path:
        return (
            False,
            None,
            None,
            "npm was not found on your PATH. Reinstall Node.js from https://nodejs.org/ and try again.",
        )

    try:
        proc = subprocess.run(
            [node_path, "--version"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return False, None, None, f"Could not run 'node --version': {exc}"

    if proc.returncode != 0:
        return False, None, None, "Could not determine your Node.js version."

    major = parse_node_major(proc.stdout or proc.stderr)
    if major is None:
        return (
            False,
            None,
            None,
            f"Could not read your Node.js version from: {(proc.stdout or proc.stderr).strip()}",
        )
    if major < MIN_NODE_MAJOR:
        return (
            False,
            None,
            None,
            f"Node.js {MIN_NODE_MAJOR} or newer is required (found {proc.stdout.strip()}). "
            "Install a newer Node.js and try again.",
        )
    return True, node_path, npm_path, None


def venv_python_path(repo_root: Path, is_windows: bool | None = None) -> Path:
    win = (os.name == "nt") if is_windows is None else is_windows
    if win:
        return repo_root / ".venv" / "Scripts" / "python.exe"
    return repo_root / ".venv" / "bin" / "python"


def is_port_in_use(host: str, port: int, timeout: float = 0.4) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _frontend_port_in_use(port: int) -> bool:
    for host in ("127.0.0.1", "localhost", "::1"):
        if is_port_in_use(host, port):
            return True
    return False


def resolve_admin_token() -> str:
    if "AEGIS_ADMIN_TOKEN" not in os.environ:
        return secrets.token_urlsafe(32)
    token = os.environ["AEGIS_ADMIN_TOKEN"].strip()
    if not token:
        raise ValueError("AEGIS_ADMIN_TOKEN cannot be empty or blank.")
    return token


def format_ready_banner(dashboard_url: str, admin_token: str) -> str:
    clean = dashboard_url.rstrip("/")
    bar = "=" * 72
    return (
        f"\n{bar}\n"
        "AegisGraph is ready!\n\n"
        "Open this dashboard link in your browser:\n"
        f"  {clean}/#admin_token={admin_token}\n\n"
        "Press Ctrl+C to stop both servers.\n"
        f"{bar}\n"
    )


def _file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def ensure_backend_setup(repo_root: Path) -> tuple[bool, Path, str | None]:
    venv_dir = repo_root / ".venv"
    venv_py = venv_python_path(repo_root)
    req_file = repo_root / "requirements.txt"
    if not req_file.is_file():
        return False, venv_py, f"Missing {req_file}. Run this from the repository root."

    if not venv_py.is_file():
        print("Creating Python virtual environment (.venv)...", flush=True)
        res = subprocess.run(
            [sys.executable, "-m", "venv", str(venv_dir)],
            cwd=str(repo_root),
            check=False,
        )
        if res.returncode != 0 or not venv_py.is_file():
            return False, venv_py, "Failed to create Python virtual environment (.venv)."

    marker = venv_dir / REQ_MARKER_NAME
    req_hash = _file_sha256(req_file)
    already_synced = marker.is_file() and marker.read_text(encoding="utf-8").strip() == req_hash
    if already_synced:
        probe = subprocess.run(
            [str(venv_py), "-c", "import fastapi, uvicorn, networkx, httpx, pytest"],
            capture_output=True,
            check=False,
        )
        if probe.returncode == 0:
            return True, venv_py, None

    print("Installing Python packages from requirements.txt...", flush=True)
    res = subprocess.run(
        [str(venv_py), "-m", "pip", "install", "-r", str(req_file)],
        cwd=str(repo_root),
        check=False,
    )
    if res.returncode != 0:
        return False, venv_py, "Failed to install Python packages from requirements.txt."

    marker.write_text(req_hash + "\n", encoding="utf-8")
    return True, venv_py, None


def ensure_frontend_setup(repo_root: Path, npm_path: str) -> tuple[bool, str | None]:
    frontend_dir = repo_root / "frontend"
    pkg_json = frontend_dir / "package.json"
    if not pkg_json.is_file():
        return False, f"Missing {pkg_json}. Run this from the repository root."

    node_modules = frontend_dir / "node_modules"
    if node_modules.is_dir() and any(node_modules.iterdir()):
        return True, None

    print("Installing frontend packages (npm install)...", flush=True)
    res = subprocess.run(
        [npm_path, "--prefix", str(frontend_dir), "install"],
        cwd=str(repo_root),
        check=False,
    )
    if res.returncode != 0:
        return False, "Failed to install frontend packages with npm install."
    return True, None


def _spawn_process(
    cmd: list[str],
    *,
    cwd: Path,
    env: dict[str, str],
) -> subprocess.Popen[str]:
    kwargs: dict[str, object] = {
        "cwd": str(cwd),
        "env": env,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.STDOUT,
        "text": True,
        "bufsize": 1,
    }
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    return subprocess.Popen(cmd, **kwargs)  # type: ignore[arg-type,return-value]


def _stream_output(
    proc: subprocess.Popen[str],
    prefix: str,
    last_output_at: list[float],
    lock: threading.Lock,
) -> None:
    if proc.stdout is None:
        return
    try:
        for line in proc.stdout:
            text = line.rstrip("\r\n")
            if not text:
                continue
            # Avoid printing the token twice; start.py prints one clear banner at the end.
            if prefix == "backend" and "AegisGraph dashboard URL:" in text:
                continue
            with lock:
                last_output_at[0] = time.monotonic()
            print(f"[{prefix}] {text}", flush=True)
    except (OSError, ValueError):
        pass


def _http_ready(url: str, timeout: float = 0.7) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            return 200 <= resp.status < 400
    except (urllib.error.URLError, OSError, TimeoutError):
        return False


def wait_for_servers(
    *,
    backend_proc: subprocess.Popen[str],
    frontend_proc: subprocess.Popen[str],
    backend_port: int = BACKEND_PORT,
    frontend_port: int = FRONTEND_PORT,
    timeout: float = 60.0,
) -> tuple[bool, str | None]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        b_rc = backend_proc.poll()
        if b_rc is not None:
            return False, f"The backend server exited early (code {b_rc})."
        f_rc = frontend_proc.poll()
        if f_rc is not None:
            return False, f"The frontend server exited early (code {f_rc})."

        backend_ok = _http_ready(f"http://{BACKEND_HOST}:{backend_port}/guard")
        frontend_ok = _frontend_port_in_use(frontend_port)
        if backend_ok and frontend_ok:
            return True, None
        time.sleep(0.25)
    return (
        False,
        f"Timed out waiting for servers on ports {backend_port} and {frontend_port}.",
    )


def stop_process_tree(proc: subprocess.Popen[str] | None) -> None:
    """Stop only a child process tree started by this launcher."""
    if proc is None or proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/T", "/F", "/PID", str(proc.pid)],
                capture_output=True,
                timeout=10,
                check=False,
            )
        else:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except (OSError, subprocess.SubprocessError, ProcessLookupError):
        try:
            proc.terminate()
        except OSError:
            pass
    try:
        proc.wait(timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        try:
            proc.kill()
            proc.wait(timeout=3)
        except (OSError, subprocess.TimeoutExpired):
            pass


def main(_argv: list[str] | None = None) -> int:
    py_ok, py_err = check_python_version()
    if not py_ok:
        print(f"Cannot start AegisGraph: {py_err}", flush=True)
        return 1

    node_ok, _node_path, npm_path, node_err = check_node_and_npm()
    if not node_ok or npm_path is None:
        print(f"Cannot start AegisGraph: {node_err}", flush=True)
        return 1

    if is_port_in_use(BACKEND_HOST, BACKEND_PORT):
        print(
            f"Cannot start AegisGraph: port {BACKEND_PORT} is already in use. "
            "Stop the program using it and try again.",
            flush=True,
        )
        return 1

    if _frontend_port_in_use(FRONTEND_PORT):
        print(
            f"Cannot start AegisGraph: port {FRONTEND_PORT} is already in use. "
            "Stop the program using it and try again.",
            flush=True,
        )
        return 1

    try:
        admin_token = resolve_admin_token()
    except ValueError as exc:
        print(f"Cannot start AegisGraph: {exc}", flush=True)
        return 1

    backend_ok, venv_py, backend_err = ensure_backend_setup(REPO_ROOT)
    if not backend_ok:
        print(f"Cannot start AegisGraph: {backend_err}", flush=True)
        return 1

    frontend_ok, frontend_err = ensure_frontend_setup(REPO_ROOT, npm_path)
    if not frontend_ok:
        print(f"Cannot start AegisGraph: {frontend_err}", flush=True)
        return 1

    child_env = dict(os.environ)
    child_env["AEGIS_ADMIN_TOKEN"] = admin_token
    child_env["AEGIS_DASHBOARD_URL"] = DASHBOARD_URL
    child_env["PYTHONUNBUFFERED"] = "1"

    backend_cmd = [
        str(venv_py),
        "-m",
        "uvicorn",
        "backend.main:app",
        "--host",
        BACKEND_HOST,
        "--port",
        str(BACKEND_PORT),
    ]
    frontend_cmd = [
        npm_path,
        "--prefix",
        str(REPO_ROOT / "frontend"),
        "run",
        "dev",
        "--",
        "--host",
        FRONTEND_HOST,
        "--port",
        str(FRONTEND_PORT),
    ]

    backend_proc: subprocess.Popen[str] | None = None
    frontend_proc: subprocess.Popen[str] | None = None
    last_output_at = [time.monotonic()]
    out_lock = threading.Lock()

    def _handle_sigterm(_signum: int, _frame: object) -> None:
        raise KeyboardInterrupt

    for sig_name in ("SIGTERM", "SIGBREAK"):
        sig = getattr(signal, sig_name, None)
        if sig is not None:
            try:
                signal.signal(sig, _handle_sigterm)
            except (ValueError, OSError):
                pass

    print("Starting AegisGraph backend and frontend...", flush=True)
    try:
        backend_proc = _spawn_process(backend_cmd, cwd=REPO_ROOT, env=child_env)
        frontend_proc = _spawn_process(frontend_cmd, cwd=REPO_ROOT, env=child_env)

        t_back = threading.Thread(
            target=_stream_output,
            args=(backend_proc, "backend", last_output_at, out_lock),
            daemon=True,
        )
        t_front = threading.Thread(
            target=_stream_output,
            args=(frontend_proc, "frontend", last_output_at, out_lock),
            daemon=True,
        )
        t_back.start()
        t_front.start()

        ready, ready_err = wait_for_servers(
            backend_proc=backend_proc,
            frontend_proc=frontend_proc,
        )
        if not ready:
            print(f"\nCannot start AegisGraph: {ready_err}", flush=True)
            return 1

        # Wait briefly until startup output settles so the banner prints last.
        settle_deadline = time.monotonic() + 2.0
        while time.monotonic() < settle_deadline:
            with out_lock:
                quiet_for = time.monotonic() - last_output_at[0]
            if quiet_for >= 0.6:
                break
            time.sleep(0.1)

        print(format_ready_banner(DASHBOARD_URL, admin_token), flush=True)

        while True:
            b_rc = backend_proc.poll()
            if b_rc is not None:
                print(
                    f"\nThe backend server stopped unexpectedly (code {b_rc}). "
                    "Stopping frontend...",
                    flush=True,
                )
                return 1
            f_rc = frontend_proc.poll()
            if f_rc is not None:
                print(
                    f"\nThe frontend server stopped unexpectedly (code {f_rc}). "
                    "Stopping backend...",
                    flush=True,
                )
                return 1
            time.sleep(0.25)
    except KeyboardInterrupt:
        print("\nStopping AegisGraph servers...", flush=True)
        return 0
    finally:
        stop_process_tree(frontend_proc)
        stop_process_tree(backend_proc)
        # Wait briefly for ports to be released by the OS.
        release_deadline = time.monotonic() + 3.0
        while time.monotonic() < release_deadline:
            if not is_port_in_use(BACKEND_HOST, BACKEND_PORT) and not _frontend_port_in_use(
                FRONTEND_PORT
            ):
                break
            time.sleep(0.1)
        print("Both servers stopped.", flush=True)


if __name__ == "__main__":
    raise SystemExit(main())
