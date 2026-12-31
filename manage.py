"""Run Bloom services from independent sibling checkouts."""

import argparse
import getpass
import json
import os
import secrets
import subprocess
import sys
import time
import webbrowser
from pathlib import Path
from urllib.request import urlopen

from bloom_infrastructure.app import REGISTRY, db, put_user, session, setup

HERE = Path(__file__).resolve().parent


def initialize(state, demo, ids, base):
    state.mkdir(parents=True, exist_ok=True, mode=0o700)
    config = state / "settings.json"
    if config.exists():
        keys = json.loads(config.read_text())
        if keys["demo"] != demo:
            raise ValueError("Separate demo and real data directories are required")
    else:
        keys = {"demo": demo, "services": {}}
    services = keys["services"]
    for mid in ids:
        services.setdefault(mid, {"key": secrets.token_urlsafe(40)})
        services[mid]["url"] = f"http://127.0.0.1:{base + int(mid)}"
    with config.open("w") as output:
        os.chmod(config, 0o600)
        json.dump(keys, output, indent=2)
    selected = {mid: services[mid] for mid in ids}
    local = state / "local.json"
    local.write_text(json.dumps({"demo": demo, "services": selected}))
    os.chmod(local, 0o600)
    central = state / "central.db"
    setup(central, demo)
    if demo:
        with db(central) as con:
            exists = con.execute("SELECT 1 FROM users WHERE name='demo'").fetchone()
        if not exists:
            put_user(central, "demo", secrets.token_urlsafe(32), "admin")
    return central, selected


def run(state, demo, ids, base, browser):
    for mid in ids:
        project = HERE.parent / REGISTRY[mid]["repository"]
        if not (project / REGISTRY[mid]["package"]).is_dir():
            raise SystemExit(
                f"Missing {project.name}. Check it out or use --only to select services."
            )
    central, services = initialize(state, demo, ids, base)
    children = {}
    local = f"http://127.0.0.1:{base}"
    try:
        for mid, service in services.items():
            spec = REGISTRY[mid]
            env = dict(
                os.environ,
                BIND="127.0.0.1",
                PORT=str(base + int(mid)),
                SERVICE_KEY=service["key"],
                DEMO=str(int(demo)),
                MODULE_DB=str(state / f"{mid}.db"),
            )
            children[mid] = subprocess.Popen(
                [sys.executable, "-m", spec["package"]],
                cwd=HERE.parent / spec["repository"],
                env=env,
            )
        children["00"] = subprocess.Popen(
            [sys.executable, "-m", "bloom_infrastructure.app"],
            cwd=HERE,
            env=dict(
                os.environ,
                BIND="127.0.0.1",
                PORT=str(base),
                CENTRAL_DB=str(central),
                SETTINGS=str(state / "local.json"),
            ),
        )
        remaining = set(children)
        until = time.monotonic() + 40
        while remaining and time.monotonic() < until:
            for mid in remaining.copy():
                if children[mid].poll() is not None:
                    raise RuntimeError(f"{mid} exited during startup. Check the ports.")
                url = local if mid == "00" else services[mid]["url"]
                try:
                    with urlopen(url + "/healthz", timeout=1) as resp:
                        body = json.load(resp)
                    if body.get("module", "00") == mid and body.get("demo") == demo:
                        remaining.remove(mid)
                except OSError:
                    pass
            time.sleep(0.15)
        if remaining or any(p.poll() is not None for p in children.values()):
            raise RuntimeError(f"Startup failed. Check ports and services {remaining}")
        link = local + "/"
        if demo:
            link += "#token=" + session(central, "demo")
            print(
                "Local demo only. Keep the temporary sign-in link private.", flush=True
            )
        print(link, flush=True)
        if browser:
            webbrowser.open(link)
        print("Press Ctrl+C to stop.", flush=True)
        running = set(children)
        while True:
            for mid in running.copy():
                if children[mid].poll() is not None:
                    running.remove(mid)
                    if mid == "00":
                        raise SystemExit("Gateway stopped")
                    print(
                        f"Module {mid} is offline. Other modules remain available.",
                        flush=True,
                    )
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        for child in children.values():
            if child.poll() is None:
                child.terminate()
        for child in children.values():
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["demo", "start", "user", "compose", "test"])
    parser.add_argument(
        "--only", nargs="+", choices=list(REGISTRY), default=list(REGISTRY)
    )
    parser.add_argument("--port", type=int, default=8300)
    parser.add_argument("--state", type=Path)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument(
        "--demo", action="store_true", help="Target demo state for user or compose"
    )
    parser.add_argument("--name", default="admin")
    parser.add_argument(
        "--role", choices=["reader", "editor", "admin"], default="admin"
    )
    args = parser.parse_args()
    demo = args.command == "demo" or (args.demo and args.command in ("user", "compose"))
    state = (
        args.state or HERE / ".state" / ("demo" if demo else "production")
    ).resolve()
    ids = list(dict.fromkeys(args.only))
    if args.command == "user":
        path = state / "central.db"
        setup(path, demo)
        password = getpass.getpass("Password (12+ characters): ")
        if password != getpass.getpass("Repeat password: "):
            raise SystemExit("Passwords differ")
        put_user(path, args.name, password, args.role)
        print("Account saved. Prior sessions revoked.")
    elif args.command == "compose":
        central, services = initialize(state, demo, ids, args.port)
        containers = {}
        for mid, cfg in services.items():
            folder = HERE.parent / REGISTRY[mid]["repository"]
            cfg["url"] = f"http://m{mid}:8300"
            containers["m" + mid] = {
                "build": str(folder),
                "restart": "unless-stopped",
                "environment": {
                    "BIND": "0.0.0.0",
                    "PORT": "8300",
                    "SERVICE_KEY": cfg["key"],
                    "MODULE_DB": f"/state/{mid}.db",
                    "DEMO": str(int(demo)),
                },
                "volumes": [f"data{mid}:/state"],
            }
        conf = state / "containers.json"
        conf.write_text(json.dumps({"demo": demo, "services": services}))
        os.chmod(conf, 0o600)
        containers["bloom_infrastructure"] = {
            "build": str(HERE),
            "ports": [f"127.0.0.1:{args.port}:8300"],
            "restart": "unless-stopped",
            "environment": {
                "BIND": "0.0.0.0",
                "PORT": "8300",
                "SETTINGS": "/state/containers.json",
                "CENTRAL_DB": "/state/central.db",
            },
            "user": f"{os.getuid()}:{os.getgid()}"
            if hasattr(os, "getuid")
            else "1000:1000",
            "volumes": [{"type": "bind", "source": str(state), "target": "/state"}],
        }
        file = state / "compose.json"
        file.write_text(
            json.dumps(
                dict(
                    name="bloom-demo" if demo else "bloom",
                    services=containers,
                    volumes={"data" + i: {} for i in ids},
                ),
                indent=2,
            )
        )
        os.chmod(file, 0o600)
        print(f'docker compose -f "{file}" up --build -d')
    elif args.command == "test":
        for folder in [HERE] + [HERE.parent / REGISTRY[i]["repository"] for i in ids]:
            print(folder.name, flush=True)
            subprocess.run(
                [sys.executable, "-m", "unittest", "discover", "-s", "tests"],
                cwd=folder,
                check=True,
            )
    else:
        if not demo:
            setup(state / "central.db", False)
            with db(state / "central.db") as con:
                if not con.execute("SELECT 1 FROM users WHERE role='admin'").fetchone():
                    raise SystemExit(
                        "First create an administrator with python manage.py user"
                    )
        run(state, demo, ids, args.port, not args.no_browser)


if __name__ == "__main__":
    main()
