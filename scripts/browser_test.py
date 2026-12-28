"""Start an isolated API and exercise all three builds with headless Edge."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def run():
    with tempfile.TemporaryDirectory() as directory:
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = str(listener.getsockname()[1])
        env = {k: v for k, v in os.environ.items() if k.upper() in {
            "SYSTEMROOT", "PATH", "TEMP", "TMP", "HOME", "USERPROFILE", "PYTHONPATH",
        }}
        env.update(DB_PATH=str(Path(directory) / "qa.db"), PYTHONUTF8="1",
                   TEST_OTP_NUMBERS="9876543201:123456,9876543210:123456",
                   ADMIN_PASSWORD="qa-local-only")
        server = subprocess.Popen([
            sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1",
            "--port", port, "--lifespan", "off", "--no-access-log",
        ], cwd=ROOT / "server", env=env)
        try:
            for _ in range(120):
                if server.poll() is not None:
                    raise RuntimeError("Test API stopped")
                try:
                    with urlopen("http://127.0.0.1:" + port + "/api/health", timeout=1):
                        break
                except OSError:
                    time.sleep(0.5)
            else:
                raise TimeoutError("Test API failed to start")
            subprocess.run(["node", "tests/workflows.cjs"], cwd=ROOT / "amruni-app",
                           env={**os.environ, "QA_PORT": port}, check=True, timeout=180)
        finally:
            server.terminate()
            server.wait(timeout=15)


if __name__ == "__main__":
    run()
