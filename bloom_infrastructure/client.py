"""Ingest provider-normalized JSON or NDJSON and query module views."""

import argparse
import getpass
import json
import os
import sys
from urllib.parse import urlparse

import httpx


class Client:
    def __init__(self, base="http://127.0.0.1:8300", token=None):
        url = urlparse(base)
        if url.scheme != "https" and not (
            url.scheme == "http" and url.hostname in ("127.0.0.1", "localhost", "::1")
        ):
            raise ValueError("Use an HTTPS gateway or a loopback HTTP address")
        self.http = httpx.Client(
            base_url=base.rstrip("/") + "/api/v1/", timeout=15, trust_env=False
        )
        if token:
            self._set_token(token)

    def _set_token(self, token):
        self.http.headers["Authorization"] = "Bearer " + token

    def login(self, name, password):
        data = (
            self.http.post("login", json=dict(name=name, password=password))
            .raise_for_status()
            .json()
        )
        self._set_token(data["token"])

    def view(self, mid, **params):
        return self.http.get(mid + "/view", params=params).raise_for_status().json()

    def ingest(self, mid, rows):
        return self.http.post(mid + "/ingest", json=rows).raise_for_status().json()

    def company(self, **fields):
        return self.http.post("companies", json=fields).raise_for_status().json()

    def logout(self):
        self.http.post("logout", json={}).raise_for_status()
        self.http.headers.pop("Authorization", None)

    def close(self):
        self.http.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("module", choices=["01", "02", "03", "09", "10", "11", "16", "17"])
    ap.add_argument("--base", default="http://127.0.0.1:8300")
    ap.add_argument("--user", default="admin")
    ap.add_argument(
        "--jsonl",
        action="store_true",
        help="Each line is a record or an array. Flush on each line.",
    )
    args = ap.parse_args()
    token = os.getenv("BLOOM_TOKEN")
    client = Client(args.base, token)
    try:
        if not token:
            client.login(args.user, getpass.getpass())
        payloads = (
            (json.loads(line) for line in sys.stdin if line.strip())
            if args.jsonl
            else [json.load(sys.stdin)]
        )
        for rows in payloads:
            print(
                json.dumps(
                    client.ingest(
                        args.module, rows if isinstance(rows, list) else [rows]
                    )
                ),
                flush=True,
            )
        if not token:
            client.logout()
    except httpx.HTTPStatusError as exc:
        raise SystemExit(
            f"Import stopped. HTTP {exc.response.status_code}. Check the account, IDs and module schema."
        ) from exc
    finally:
        client.close()


if __name__ == "__main__":
    main()
