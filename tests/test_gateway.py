import tempfile
import unittest
from pathlib import Path

import httpx
from fastapi.testclient import TestClient
from bloom_infrastructure.app import build, db, put_user, session, setup


class Gateway(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "central.db"
        self.offline = False
        self.wrong = False

        def mock(request):
            if self.offline:
                raise httpx.ConnectError("disconnected")
            mid = request.url.host[1:]
            self.assertEqual(request.headers["authorization"], "Bearer " + mid * 20)
            return httpx.Response(
                200,
                json={
                    "api": 1,
                    "module": "00" if self.wrong else mid,
                    "demo": True,
                    "records": [],
                    "changed": 1,
                },
            )

        client = httpx.Client(transport=httpx.MockTransport(mock))
        self.addCleanup(client.close)
        self.c = TestClient(
            build(
                self.path,
                {i: dict(url="http://m" + i, key=i * 20) for i in ["01", "19"]},
                True,
                client,
            )
        )
        self.addCleanup(self.c.close)
        put_user(self.path, "team", "temporary-pass", "editor")
        self.auth = {"Authorization": "Bearer " + session(self.path, "team")}

    def test_sign_in_and_out(self):
        self.assertEqual(self.c.get("/api/v1/workspace").status_code, 401)
        r = self.c.post("/api/v1/login", json={"name": "team", "password": "wrong"})
        self.assertEqual(r.status_code, 401)
        r = self.c.post(
            "/api/v1/login", json={"name": "team", "password": "temporary-pass"}
        )
        headers = {"Authorization": "Bearer " + r.json()["token"]}
        self.assertEqual(
            self.c.get("/api/v1/workspace", headers=headers).status_code, 200
        )
        self.c.post("/api/v1/logout", headers=headers, json={})
        self.assertEqual(
            self.c.get("/api/v1/workspace", headers=headers).status_code, 401
        )
        with db(self.path) as con:
            con.execute("UPDATE sessions SET expires=1")
        self.assertEqual(
            self.c.get("/api/v1/workspace", headers=self.auth).status_code, 401
        )

    def test_permissions(self):
        self.assertEqual(
            self.c.get("/api/v1/audit", headers=self.auth).status_code, 403
        )
        put_user(self.path, "team", "replaced-pass", "reader")
        self.assertEqual(
            self.c.get("/api/v1/workspace", headers=self.auth).status_code, 401
        )
        h = {"Authorization": "Bearer " + session(self.path, "team")}
        self.assertEqual(
            self.c.post("/api/v1/01/ingest", headers=h, json=[{}]).status_code, 403
        )
        self.assertEqual(
            self.c.post(
                "/api/v1/messages", headers=h, json={"entity": "IN-0001", "text": "Hi"}
            ).status_code,
            403,
        )
        self.assertEqual(self.c.get("/api/v1/01/view", headers=h).status_code, 200)

    def test_registry_and_cache(self):
        def get(s):
            return self.c.get("/api/v1/" + s + "/view", headers=self.auth)

        self.assertEqual(get("20").status_code, 404)
        self.assertEqual(get("16").status_code, 503)
        self.assertFalse(get("01").json()["stale"])
        self.assertEqual(get("19").status_code, 200)
        self.wrong = True
        self.assertEqual(get("01").status_code, 502)
        self.offline = True
        self.assertTrue(get("01").json()["stale"])
        self.assertEqual(get("19").status_code, 503)

    def test_company_and_messages(self):
        self.assertEqual(
            self.c.post(
                "/api/v1/01/ingest", headers=self.auth, json=[dict(entity="UNKNOWN")]
            ).status_code,
            422,
        )
        msg = dict(entity="IN-0001", text="Hello")
        self.assertEqual(
            self.c.post("/api/v1/19/ingest", headers=self.auth, json=[msg]).status_code,
            403,
        )
        self.assertEqual(
            self.c.post(
                "/api/v1/messages", headers=self.auth, json=dict(msg, author="other")
            ).status_code,
            422,
        )
        self.assertEqual(
            self.c.post("/api/v1/messages", headers=self.auth, json=msg).json()[
                "author"
            ],
            "team",
        )
        put_user(self.path, "admin", "another-test-pass", "admin")
        h = {"Authorization": "Bearer " + session(self.path, "admin")}
        self.assertEqual(len(self.c.get("/api/v1/audit", headers=h).json()), 1)
        company = dict(id="IN-9999", symbol="ZZZZ", name="Fiction", sector="Test")
        self.assertEqual(
            self.c.post("/api/v1/companies", headers=h, json=company).status_code, 200
        )
        self.assertEqual(
            self.c.post(
                "/api/v1/companies", headers=h, json=dict(company, id="IN-9998")
            ).status_code,
            409,
        )
        with self.assertRaises(ValueError):
            setup(self.path, False)
