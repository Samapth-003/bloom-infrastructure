import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { defineRecord, f, BloomError } from "../docs/shared/bloom-core.js";
import { createService, listen } from "../docs/shared/bloom-service.js";

const key = "k".repeat(40), is = assert.equal;
const base = { api: 2, name: "Bloom X", title: "X", description: "x", repository: "bloom-x", version: "2.0.0", phase: 1 };
const rec = (uid, price = 5, more = {}) => ({ uid, instrument: "SAMPLE:TRIVA", at: "2026-12-30T10:00:00Z", source: { name: "S" }, quality: "sample", price, ...more });
const rules = { record: defineRecord({ price: f.positive() }), summarize: (r) => ({ n: r.length }) };
async function start(t, options) {
  const s = await createService({ manifest: { ...base, id: "01", kind: "data" }, rules, key, ...options });
  const url = `http://127.0.0.1:${await listen(s.server, 0)}`;
  t.after(() => s.stop());
  const call = async (path, { body, headers = {}, auth = key, ...o } = {}) => {
    const r = await fetch(url + path, { ...o, method: body === undefined ? "GET" : "POST", body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), headers: { ...(auth && { authorization: "Bearer " + auth }), ...(body !== undefined && { "content-type": "application/json" }), ...headers } });
    const text = await r.text();
    return { status: r.status, headers: r.headers, json: text && /json/.test(r.headers.get("content-type")) ? JSON.parse(text) : text };
  };
  return { call, url, s };
}
test("data service", async (t) => {
  const { call, url } = await start(t, { sample: [rec("a")] });
  is((await call("/healthz", { auth: null })).json.mode, "sample");
  for (const auth of [null, "wrong"]) is((await call("/v2/view", { auth })).json.error.code, "UNAUTHENTICATED");
  let v = await call("/v2/view?instrument=SAMPLE%3ATRIVA");
  is(v.json.total, 1); is(v.json.summary.n, 1);
  is((await call("/v2/view?instrument=SAMPLE%3ATRIVA", { headers: { "if-none-match": v.headers.get("etag") } })).status, 304);
  const events = await fetch(url + "/v2/stream", { headers: { authorization: "Bearer " + key } });
  const reader = events.body.getReader();
  assert.deepEqual((await call("/v2/ingest", { body: [rec("a"), rec("b")] })).json, { received: 2, changed: 1 });
  let seen = ""; while (!seen.includes("event: change")) seen += new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  is((await call("/v2/view")).json.total, 2);
  is((await call("/v2/ingest", { body: [rec("c"), rec("d", -1)] })).json.error.details.index, 1);
  is((await call("/v2/view?limit=1")).json.more, true); is((await call("/v2/view")).json.total, 2);
  is((await call("/v2/view?from=2026-12-31T00:00:00Z")).json.total, 0);
  is((await call("/v2/ingest", { body: [{ ...rec("e"), instrument: "NSE:INFY", quality: "eod" }] })).status, 422);
  for (const q of ["limit=0", "limit=x", "instrument=bad", "country=IN", "from=nope"]) is((await call("/v2/view?" + q)).status, 422, q);
  is((await call("/v2/ingest", { body: "{" })).status, 422); is((await call("/v2/ingest", { body: "[]", headers: { "content-type": "text/plain" } })).status, 422);
  is((await call("/v2/ingest", { body: JSON.stringify(["x".repeat(4.2e6)]) })).status, 413);
  is((await call("/v2/none")).status, 404);
});
test("immutable records and write rules", async (t) => {
  const { call } = await start(t, { manifest: { ...base, id: "19", kind: "data", immutable: true }, rules: {
    record: defineRecord({ price: f.positive(), replyTo: f.optional(f.text(90)) }), summarize: () => ({}),
    beforeWrite: (r, has) => { if (r.replyTo && !has(r.instrument, r.replyTo)) throw new BloomError("INVALID_INPUT", "No such message"); } } });
  is((await call("/v2/ingest", { body: [rec("z"), rec("b", 5, { replyTo: "z", at: "2026-12-30T11:00:00Z" })] })).json.changed, 2);
  is((await call("/v2/ingest", { body: [rec("z", 6)] })).status, 409);
  is((await call("/v2/ingest", { body: [rec("q", 5, { replyTo: "nope" })] })).status, 422);
});
test("storage survives a restart and refuses another mode", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bloom-")), dbPath = join(dir, "x.db");
  const o = { manifest: { ...base, id: "01", kind: "data" }, rules, key, dbPath };
  let s = await createService({ ...o, sample: [rec("a")] }); await listen(s.server, 0); await s.stop();
  await assert.rejects(createService({ ...o, mode: "live" }), /another function or mode/);
  s = await createService(o); const port = await listen(s.server, 0);
  is((await (await fetch(`http://127.0.0.1:${port}/v2/view`, { headers: { authorization: "Bearer " + key } })).json()).total, 1);
  await s.stop(); rmSync(dir, { recursive: true });
});
test("analysis service and hidden internal errors", async (t) => {
  const { call } = await start(t, { manifest: { ...base, id: "04", kind: "analysis" }, rules: { run: (i) => { if (i.boom) throw new Error("/secret"); return { summary: { x: i.x }, records: [] }; } } });
  is((await call("/v2/run", { body: { x: 3 } })).json.summary.x, 3);
  const r = await call("/v2/run", { body: { boom: 1 } }); is(r.status, 500); assert.ok(!JSON.stringify(r.json).includes("secret"));
  is((await call("/v2/run", { body: [] })).status, 422);
});
test("only public files are served", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "bloom-")); t.after(() => rmSync(root, { recursive: true }));
  for (const d of ["src", ".data"]) mkdirSync(join(root, d));
  writeFileSync(join(root, "index.html"), "<p>hi"); writeFileSync(join(root, "src/index.js"), "1"); writeFileSync(join(root, ".data/x.json"), "secret"); writeFileSync(join(root, "package.json"), "{}");
  const { call, url } = await start(t, { root });
  const page = await call("/", { auth: null }); is(page.status, 200); assert.match(page.headers.get("content-security-policy"), /script-src 'self'/);
  is((await call("/src/index.js", { auth: null })).status, 200);
  const raw = (path) => new Promise((ok) => request(url, { path }, (r) => { r.resume(); ok(r.statusCode); }).end());
  for (const p of ["/package.json", "/.data/x.json", "/src/..%2f.data/x.json", "/src/%2e%2e/.data/x.json", "/src/", "/src/%00.js", "/src/none.js"]) is(await raw(p), 404, p);
  is(await raw("/%"), 422);
});
test("following pages from where the last one ended gives every record once, in order", async (t) => {
  const keys = ["TRIVA", "NAVRA", "VEDIN", "KOSHI", "ARVEX"], rows = [];
  for (let d = 1; d <= 6; d++) for (const k of keys) for (const u of ["day", "tick"]) rows.push(rec(u, d + 1, { uid: `${u}-${d}`, instrument: "SAMPLE:" + k, at: `2026-12-0${d}T10:00:00Z` }));
  const { call } = await start(t, { sample: rows }), id = (r) => `${r.instrument} ${r.uid}`, whole = (await call("/v2/view?limit=5000")).json;
  is(whole.total, 60); is(whole.next, undefined);
  for (const limit of [1, 7, 30, 59, 60]) {
    let page = (await call(`/v2/view?limit=${limit}`)).json, got = [...page.records], rounds = 0;
    while (page.next) { page = (await call(`/v2/view?limit=${limit}&after=${page.next}`)).json; got.push(...page.records); if (++rounds > 70) throw new Error("endless"); }
    is(page.more, false); assert.deepEqual(got.map(id), whole.records.map(id));
  }
  const one = (await call("/v2/view?limit=5&instrument=SAMPLE%3ATRIVA")).json; is(one.total, 12);
  is((await call(`/v2/view?limit=20000&instrument=SAMPLE%3ATRIVA&after=${one.next}`)).json.records.length, 7);
  is((await call("/v2/view?limit=20000")).status, 422); is((await call("/v2/view?after=nonsense")).status, 422);
});
