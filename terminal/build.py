"""Build the public fictional dashboard and optionally install the browser modules."""

import argparse
import json
from pathlib import Path
import subprocess
import re

HERE = Path(__file__).resolve().parent
registry = json.loads((HERE / "modules.json").read_text())
ROOT = HERE.parent.parent
CORE = HERE.parent
STATIC = CORE / "bloom_infrastructure/static"
SRC = HERE / "src"


def read(path):
    return path.read_text(encoding="utf-8")


def checkout():
    """Clone absent pinned services. Never reset local changes."""
    for mid, spec in registry.items():
        if spec["phase"] != 1:
            continue
        name = spec["name"]
        if (
            not re.fullmatch("bloom-[a-z-]+", name)
            or spec["url"] != "https://github.com/Samapth-003/" + name
        ):
            raise ValueError(name)
        folder = ROOT / name
        if not folder.exists():
            subprocess.run(
                ["git", "clone", "--no-checkout", spec["url"] + ".git", str(folder)],
                check=True,
            )
            subprocess.run(
                ["git", "checkout", "--detach", spec["commit"]], cwd=folder, check=True
            )
        tree = subprocess.check_output(
            ["git", "rev-parse", "HEAD^{tree}"], text=True, cwd=folder
        ).strip()
        if tree != spec["tree"] or subprocess.check_output(
            ["git", "status", "--porcelain", "--untracked-files=no"], cwd=folder
        ):
            raise SystemExit(f"{name} has local differences. Preserved this checkout.")
        print("Verified", mid, name)


def literal(file):
    return json.dumps(
        json.loads(read(SRC / file)),
        separators=(",", ":"),
        ensure_ascii=True,
        allow_nan=False,
    ).replace("<", "\\u003c")


def build(local=()):
    snapshot = json.loads(read(SRC / "snapshot.json"))
    if not snapshot or not all(view.get("demo") is True for view in snapshot.values()):
        raise ValueError("Every public view must be marked as fictional")
    for mid, spec in registry.items():
        name = spec["name"]
        if not re.fullmatch("bloom-[a-z-]+", name) or (
            "url" in spec and spec["url"] != "https://github.com/Samapth-003/" + name
        ):
            raise ValueError("Unexpected repository for " + mid)
        if spec["phase"] >= 2 and spec["path"] != "packages/" + name:
            raise ValueError("Unexpected package directory for " + mid)
    branches = {i: v["branch"] for i, v in registry.items() if "branch" in v}
    if any(branch != registry[i]["name"] for i, branch in branches.items()):
        raise ValueError("Unexpected integration branch")
    bundle = [
        '"use strict";',
        "window.BloomBranches=" + json.dumps(branches, sort_keys=True),
    ]
    for mid, spec in registry.items():
        if spec["phase"] >= 2:
            source = HERE / spec["path"]
            if mid in local:
                source = ROOT / spec["name"]
                if not (source / "index.js").is_file():
                    raise SystemExit(f"Missing sibling {source.name}")
                subprocess.run(
                    ["node", "--test", "index.test.js"], cwd=source, check=True
                )
            bundle.append(read(source / "index.js"))
    bundle.extend(
        [
            "window.BloomSources="
            + json.dumps(
                {mid: spec["url"] for mid, spec in registry.items() if "url" in spec},
                sort_keys=True,
            ).replace("<", "\\u003c"),
            "window.BloomExamples=" + literal("demo-inputs.json"),
            "document.head.appendChild(document.createElement('style')).textContent="
            + json.dumps(read(SRC / "terminal.css")),
            read(SRC / "terminal.js"),
        ]
    )
    js = ";\n".join(bundle)
    html = read(STATIC / "index.html")
    for src, dst in [
        (
            '<link rel="stylesheet" href="/static/app.css" />',
            "<style>" + read(STATIC / "app.css") + "</style>",
        ),
        (
            '<script src="/terminal.js"></script>',
            "<script>window.SNAPSHOT="
            + literal("snapshot.json")
            + ";</script><script>"
            + js
            + "</script>",
        ),
        (
            '<script src="/static/app.js"></script>',
            "<script>" + read(STATIC / "app.js") + "</script>",
        ),
    ]:
        if html.count(src) != 1:
            raise ValueError("Incompatible dashboard template")
        html = html.replace(src, dst)
    return js, html


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--checkout",
        action="store_true",
        help="Fetch missing Phase 1 services from GitHub and verify the tracked trees",
    )
    ap.add_argument(
        "--install",
        action="store_true",
        help="Install the compiled bundle into the local gateway",
    )
    ap.add_argument(
        "--check",
        action="store_true",
        help="Fail if the committed demo differs from its sources",
    )
    ap.add_argument(
        "--test",
        action="store_true",
        help="Run all independent Node suites and the combined workflow",
    )
    ap.add_argument(
        "--local",
        nargs="+",
        default=[],
        choices=[i for i, v in registry.items() if v["phase"] >= 2],
        help="Test and install local sibling libraries without changing the public demo",
    )
    args = ap.parse_args()
    if args.local and (args.test or args.check):
        ap.error("Use --test or --check on the pinned release separately")
    if args.checkout:
        checkout()
    js, html = build(args.local)
    if args.local:
        (STATIC / "terminal.js").write_text(js, encoding="utf-8")
        print("Installed local modules", ", ".join(args.local))
        return
    page = HERE.parent / "docs/index.html"
    if args.check:
        if read(page) != html:
            raise SystemExit("Regenerate docs/index.html with build.py")
    else:
        page.parent.mkdir(exist_ok=True)
        page.write_text(html, encoding="utf-8")
    if args.install:
        (STATIC / "terminal.js").write_text(js, encoding="utf-8")
    if args.test:
        for spec in registry.values():
            if spec.get("path"):
                subprocess.run(
                    ["node", "--test", "index.test.js"],
                    cwd=HERE / spec["path"],
                    check=True,
                )
        subprocess.run(
            ["node", "--test", "tests/integration.test.js"], cwd=HERE, check=True
        )
    print("Verified", len(registry) - 1, "functions and the Bloom dashboard")


if __name__ == "__main__":
    main()
