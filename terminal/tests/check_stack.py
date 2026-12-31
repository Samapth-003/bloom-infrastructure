"""Exercise the ten services with temporary databases. Run after installing infrastructure requirements."""

import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import time
import uuid

import httpx

TERMINAL = Path(__file__).resolve().parents[1]
ROOT = TERMINAL.parent.parent
CORE = TERMINAL.parent
sys.path.insert(0, str(CORE))
from bloom_infrastructure.app import REGISTRY, setup, put_user
from bloom_infrastructure.client import Client


def wait(url, proc):
    for _ in range(100):
        if proc.poll() is not None:
            raise RuntimeError("Service exited. Check local ports 8600–8619.")
        try:
            with httpx.Client(trust_env=False, timeout=1) as c:
                return c.get(url + "/healthz").raise_for_status().json()
        except httpx.ConnectError:
            time.sleep(0.1)
    raise RuntimeError("Startup timed out")


def check(state):
    children = {}
    configs = {}

    def start(mid):
        spec = REGISTRY[mid]
        settings = configs[mid]
        children[mid] = subprocess.Popen(
            [sys.executable, "-m", spec["package"]],
            env=dict(
                os.environ,
                BIND="127.0.0.1",
                DEMO="0",
                PORT=str(8600 + int(mid)),
                MODULE_DB=str(state / (mid + ".db")),
                SERVICE_KEY=settings["key"],
            ),
            cwd=ROOT / spec["repository"],
        )

    url = "http://127.0.0.1:8600"
    client = Client(url)
    try:
        for mid in REGISTRY:
            configs[mid] = dict(
                url=f"http://127.0.0.1:{8600 + int(mid)}", key=secrets.token_urlsafe(40)
            )
            start(mid)
        settings = state / "settings.json"
        settings.write_text(json.dumps({"demo": False, "services": configs}))
        path = state / "central.db"
        setup(path, False)
        password = secrets.token_urlsafe(32)
        put_user(path, "tester", password, "admin")
        children["00"] = subprocess.Popen(
            [sys.executable, "-m", "bloom_infrastructure.app"],
            cwd=CORE,
            env=dict(
                os.environ,
                BIND="127.0.0.1",
                PORT="8600",
                CENTRAL_DB=str(path),
                SETTINGS=str(settings),
            ),
        )
        for mid, cfg in configs.items():
            assert wait(cfg["url"], children[mid])["module"] == mid
        assert not wait(url, children["00"])["demo"]
        client.login("tester", password)
        for company in json.loads(
            (CORE / "bloom_infrastructure/companies.json").read_text()
        ):
            client.company(**company)
        for mid, spec in REGISTRY.items():
            assert client.view(mid)["total"] == 0
            if mid == "19":
                msg = client.http.post(
                    "messages",
                    json={"entity": "IN-0001", "text": "Message " + str(uuid.uuid4())},
                )
                assert msg.raise_for_status().json()["author"] == "tester"
            else:
                sample = ROOT / spec["repository"] / spec["package"] / "sample.json"
                rows = json.loads(sample.read_text(encoding="utf8"))
                assert client.ingest(mid, rows)["changed"] == len(rows)
                assert client.ingest(mid, rows)["changed"] == 0
            assert client.view(mid)["summary"]
            print(f"{mid} ingestion and view OK")
        children["01"].terminate()
        children["01"].wait(timeout=10)
        assert client.view("01")["stale"]
        assert client.view("02")["total"] > 0
        start("01")
        wait(configs["01"]["url"], children["01"])
        recovered = client.view("01")
        assert not recovered["stale"] and recovered["total"] == 756
        client.logout()
        print("Outage isolation, persistence and recovery OK")
    finally:
        client.close()
        for proc in children.values():
            if proc.poll() is None:
                proc.terminate()
        for proc in children.values():
            try:
                proc.wait(timeout=6)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O")
    with tempfile.TemporaryDirectory() as temp:
        check(Path(temp))
