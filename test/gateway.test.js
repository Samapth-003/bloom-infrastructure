import test from "node:test";
import assert from "node:assert/strict";
import { createGateway } from "../gateway/app.js";
import { openStore } from "../gateway/store.js";
import { createService, listen } from "../docs/shared/bloom-service.js";
import { defineRecord, f } from "../docs/shared/bloom-core.js";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const is = assert.equal, KEY = "s".repeat(40), PW = "long-enough-1";
const sampleList = JSON.parse(readFileSync(new URL("../docs/shared/sample-instruments.json", import.meta.url)));
const rec = (uid, more = {}) => ({ uid, instrument: "SAMPLE:TRIVA", at: "2026-12-30T10:00:00Z", source: { name: "S" }, quality: "sample", ...more });
const manifest = (id, more = {}) => ({ api: 2, id, name: "Bloom T", title: "Test " + id, description: "x", repository: "bloom-t", version: "2.0.0", phase: 1, kind: "data", ...more });

async function world(t, { mode = "sample", timeout = 1500 } = {}) {
  const store = await openStore(":memory:", mode);
  let clock = Date.now();
  const g = createGateway({ store, log: (e) => console.error(e), setupCode: "setup-code", timeout, now: () => clock });
  const url = `http://127.0.0.1:${await listen(g.server, 0)}`;
  t.after(() => new Promise((done) => { g.server.close(() => { store.close(); done(); }); g.server.closeAllConnections(); }));
  const call = async (path, { body, token, headers } = {}) => {
    const r = await fetch(url + path, { method: body === undefined ? "GET" : "POST", body: body === undefined ? undefined : JSON.stringify(body), headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }), ...headers } });
    const text = await r.text();
    return { status: r.status, headers: r.headers, text, json: /json/.test(r.headers.get("content-type") ?? "") ? JSON.parse(text) : null };
  };
  const token = {};
  for (const role of ["admin", "editor", "reader"]) { await store.users.put(role, PW, role); token[role] = store.sessions.create(role).token; }
  if (mode === "sample") store.instruments.put(sampleList);
  const service = async (m, rules, extra = {}) => {
    const s = await createService({ manifest: m, rules, key: KEY, mode, ...extra });
    const at = `http://127.0.0.1:${await listen(s.server, 0)}`;
    let stopped = false;
    const stop = async () => { if (!stopped) { stopped = true; s.server.closeAllConnections(); await s.stop(); } };
    t.after(stop);
    return { url: at, stop };
  };
  return { call, url, store, token, service, g, tick: (ms) => { clock += ms; } };
}
const quotes = { record: defineRecord({ price: f.positive() }), summarize: (r) => ({ n: r.length }) };
const chat = { record: defineRecord({ author: f.text(60), text: f.text(1800), replyTo: f.optional(f.text(96)) }), summarize: () => ({}) };

test("first setup needs the code and works once", async (t) => {
  const store = await openStore(":memory:", "live"), g = createGateway({ store, setupCode: "right" });
  const url = `http://127.0.0.1:${await listen(g.server, 0)}`; t.after(() => { g.server.closeAllConnections(); g.server.close(); });
  const setup = (code) => fetch(url + "/api/v2/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "sam", password: PW }) });
  is((await (await fetch(url + "/api/v2/hello")).json()).needsSetup, true);
  is((await setup("wrong")).status, 403);
  const ok = await setup("right"); is(ok.status, 200); assert.match(ok.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
  is((await setup("right")).status, 409);
});
test("sign in, cookie protection, expiry, throttling and password change", async (t) => {
  const { call, tick, store } = await world(t);
  is((await call("/api/v2/workspace")).json.error.code, "UNAUTHENTICATED");
  is((await call("/api/v2/login", { body: { name: "reader", password: "nope" } })).status, 401);
  const r = await call("/api/v2/login", { body: { name: "READER", password: PW, cookie: true } });
  is(r.json.token, undefined); const cookie = r.headers.get("set-cookie").split(";")[0];
  is((await call("/api/v2/workspace", { headers: { cookie } })).json.user.name, "reader");
  is((await call("/api/v2/preferences", { headers: { cookie }, body: { theme: "dark" } })).status, 403);
  is((await call("/api/v2/preferences", { headers: { cookie, origin: "https://evil.example" }, body: { theme: "dark" } })).status, 403);
  is((await call("/api/v2/preferences", { headers: { cookie, "sec-fetch-site": "same-origin" }, body: { theme: "dark", watchlist: ["SAMPLE:TRIVA"] } })).json.theme, "dark");
  is((await call("/api/v2/preferences", { headers: { cookie, "sec-fetch-site": "same-origin" }, body: { watchlist: ["bad"] } })).status, 422);
  const same = { cookie, "sec-fetch-site": "same-origin" };
  is((await call("/api/v2/password", { headers: same, body: { current: "x", password: "another-long-1" } })).status, 403);
  const changed = await call("/api/v2/password", { headers: same, body: { current: PW, password: "another-long-1" } });
  is(changed.status, 200); is((await call("/api/v2/workspace", { headers: { cookie } })).status, 401);
  const token = (await call("/api/v2/login", { body: { name: "reader", password: "another-long-1" } })).json.token;
  is((await call("/api/v2/logout", { token, body: {} })).status, 200); is((await call("/api/v2/workspace", { token })).status, 401);
  for (let i = 0; i < 8; i++) await call("/api/v2/login", { body: { name: "admin", password: "bad" } });
  is((await call("/api/v2/login", { body: { name: "admin", password: PW } })).status, 429);
  tick(61000); const late = (await call("/api/v2/login", { body: { name: "admin", password: PW } })); is(late.status, 200);
  assert.ok(store.sessions.find(late.json.token));
});
test("roles", async (t) => {
  const { call, token } = await world(t);
  const post = [["/api/v2/users", { name: "new", password: PW, role: "reader" }, "admin"], ["/api/v2/functions", {}, "admin"], ["/api/v2/functions/remove", { id: "01" }, "admin"], ["/api/v2/instruments/remove", { key: "SAMPLE:ARVEX" }, "admin"], ["/api/v2/instruments", [{ key: "SAMPLE:NEW", name: "New" }], "editor"], ["/api/v2/messages", {}, "editor"], ["/api/v2/01/ingest", [], "editor"]];
  const rank = ["reader", "editor", "admin"];
  for (const [path, body, need] of post) for (const role of rank) is((await call(path, { token: token[role], body })).status === 403, rank.indexOf(role) < rank.indexOf(need), `${role} ${path}`);
  for (const path of ["/api/v2/users", "/api/v2/audit", "/api/v2/functions"]) for (const role of rank) is((await call(path, { token: token[role] })).status, role === "admin" ? 200 : 403);
  is((await call("/api/v2/users/remove", { token: token.admin, body: { name: "admin" } })).status, 409);
  is((await call("/api/v2/users", { token: token.admin, body: { name: "Admin", password: PW, role: "reader" } })).status, 409);
  is((await call("/api/v2/users/remove", { token: token.admin, body: { name: "editor" } })).status, 200);
  is((await call("/api/v2/workspace", { token: token.editor })).status, 401);
});
test("company list", async (t) => {
  const { call, token } = await world(t, { mode: "live" });
  const save = (rows) => call("/api/v2/instruments", { token: token.editor, body: rows });
  is((await save([{ key: "NSE:INFY", isin: "INE009A01021", name: "Infosys", listings: ["BSE:500209"] }])).json.saved, 1);
  is((await save([{ key: "NSE:COPY", isin: "INE009A01021", name: "Copy" }])).status, 409);
  is((await save([{ key: "NSE:OK", name: "Fine" }, { key: "NSE:BAD", name: "" }])).json.error.details.index, 1);
  is((await save([{ key: "SAMPLE:X", name: "X" }])).status, 422);
  is((await call("/api/v2/workspace", { token: token.reader })).json.instruments.length, 1);
});
test("functions connect, serve, go stale, recover and stay separate", async (t) => {
  const { call, token, service } = await world(t);
  const connect = (url, key = KEY) => call("/api/v2/functions", { token: token.admin, body: { url, key } });
  const view = (id, q = "") => call(`/api/v2/${id}/view${q}`, { token: token.reader });
  is((await view("01")).json.error.details.reason, "not-connected"); is((await view("20")).status, 404);
  is((await connect("http://127.0.0.1:1")).status, 503); is((await connect("file:///etc/passwd")).status, 422);
  const one = await service(manifest("01"), quotes, { sample: [rec("a", { price: 5 })] });
  is((await connect(one.url, "x".repeat(40))).status, 502);
  is((await connect(one.url)).json.id, "01");
  const bad = await service(manifest("77"), quotes); is((await connect(bad.url)).status, 422);
  const calc = await service(manifest("04", { kind: "analysis", inputs: [{ name: "quotes", from: "01" }] }), { run: (i) => ({ summary: { n: i.quotes.length }, records: [] }) });
  is((await connect(calc.url, "x".repeat(40))).status, 502); is((await connect(calc.url)).status, 200);
  is((await call("/api/v2/04/run", { token: token.reader, body: { quotes: [1, 2] } })).json.summary.n, 2);
  let v = await view("01"); is(v.json.stale, false); is(v.json.total, 1);
  assert.ok(!(await call("/api/v2/workspace", { token: token.admin })).text.includes(KEY)); assert.ok(!(await call("/api/v2/functions", { token: token.admin })).text.includes(KEY));
  const send = (rows) => call("/api/v2/01/ingest", { token: token.editor, body: rows });
  is((await send([{ ...rec("b", { price: 6 }), instrument: "SAMPLE:NOPE" }])).status, 422);
  is((await send([rec("b", { price: -1 })])).json.error.details.field, "price"); is((await send([rec("b", { price: 6 })])).json.changed, 1);
  is((await view("01")).json.total, 2); is((await view("01", "?foo=1")).status, 422); is((await view("04")).status, 422);
  await one.stop();
  v = await view("01"); is(v.json.stale, true); is(v.json.total, 2); assert.ok(v.json.savedAt);
  is((await view("01", "?offset=1")).status, 503); is((await call("/api/v2/04/run", { token: token.reader, body: { quotes: [] } })).status, 200);
  const back = await service(manifest("01"), quotes, { sample: [rec("z", { price: 9 })] }); is((await connect(back.url)).status, 200);
  v = await view("01"); is(v.json.stale, false); is(v.json.records[0].price, 9);
  is((await call("/api/v2/functions/remove", { token: token.admin, body: { id: "01" } })).status, 200); is((await view("01")).status, 503);
});
test("a live workspace refuses a sample function", async (t) => {
  const { call, token } = await world(t, { mode: "live" });
  const s = await createService({ manifest: manifest("01"), rules: quotes, key: KEY, mode: "sample" }); const url = `http://127.0.0.1:${await listen(s.server, 0)}`;
  t.after(() => s.stop()); is((await call("/api/v2/functions", { token: token.admin, body: { url, key: KEY } })).status, 502);
});
test("messages carry the real author and are never shown from an old copy", async (t) => {
  const { call, token, service } = await world(t);
  const s = await service(manifest("19", { immutable: true }), chat);
  await call("/api/v2/functions", { token: token.admin, body: { url: s.url, key: KEY } });
  const say = (body, who = "editor") => call("/api/v2/messages", { token: token[who], body });
  is((await say({ instrument: "SAMPLE:TRIVA", text: "Hello", author: "admin" })).status, 422);
  is((await say({ instrument: "SAMPLE:TRIVA", text: "Hello" })).json.author, "editor"); is((await say({ instrument: "SAMPLE:TRIVA", text: " " })).status, 422);
  is((await call("/api/v2/19/ingest", { token: token.admin, body: [rec("x", { author: "fake", text: "x" })] })).status, 403);
  is((await call("/api/v2/19/view", { token: token.reader })).json.total, 1);
  await s.stop(); is((await call("/api/v2/19/view", { token: token.reader })).status, 503);
});
test("live updates pass through", async (t) => {
  const { call, token, service, url } = await world(t);
  const s = await service(manifest("01"), quotes); await call("/api/v2/functions", { token: token.admin, body: { url: s.url, key: KEY } });
  const r = await fetch(url + "/api/v2/01/stream", { headers: { authorization: `Bearer ${token.reader}` } }), reader = r.body.getReader();
  await call("/api/v2/01/ingest", { token: token.editor, body: [rec("n", { price: 2 })] });
  let text = ""; while (!text.includes("event: change")) text += new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
});
test("a function page is isolated", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "bloom-")); t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(root, "src")); writeFileSync(join(root, "index.html"), "<p>page"); writeFileSync(join(root, "src/x.js"), "1");
  const { call, token, service } = await world(t);
  const s = await service(manifest("01", { page: "index.html" }), quotes, { root }); await call("/api/v2/functions", { token: token.admin, body: { url: s.url, key: KEY } });
  const p = await call("/f/01/index.html"); is(p.status, 200); assert.match(p.headers.get("content-security-policy"), /sandbox allow-scripts/); assert.ok(!/allow-same-origin/.test(p.headers.get("content-security-policy")));
  // Safari matches 'self' with nothing in a sandboxed page, so its own address must be named
  assert.match(p.headers.get("content-security-policy"), /script-src 'self' http:\/\/127\.0\.0\.1:\d+ https/);
  is((await call("/f/01/src/x.js")).status, 200); for (const x of ["/f/01/v2/view", "/f/01/healthz", "/f/01/..%2f..%2fx.js", "/f/04/index.html"]) assert.ok((await call(x)).status >= 404, x);
});
test("one live connection carries several functions and survives a restart", async (t) => {
  const { call, url, token, service, g } = await world(t);
  const one = await service(manifest("01"), quotes), two = await service(manifest("03"), quotes);
  await g.connect({ url: one.url, key: KEY }); await g.connect({ url: two.url, key: KEY });
  const auth = { authorization: `Bearer ${token.editor}` };
  is((await fetch(url + "/api/v2/stream?ids=01")).status, 401);
  is((await call("/api/v2/stream?ids=zz", { token: token.reader })).status, 422); is((await call("/api/v2/stream?ids=05", { token: token.reader })).status, 503);
  const stop = new AbortController(), res = await fetch(url + "/api/v2/stream?ids=01,03", { headers: auth, signal: stop.signal }), reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  const until = async (re) => { while (!re.test(text)) { const { value, done } = await reader.read(); if (done) throw new Error("ended"); text += value; } };
  await new Promise((r) => setTimeout(r, 200));
  for (const id of ["01", "03"]) is((await call(`/api/v2/${id}/ingest`, { token: token.editor, body: [rec("a" + id, { price: 5 })] })).json.changed, 1);
  await until(/"id":"01"/); await until(/"id":"03"/); assert.match(text, /"subjects":\["SAMPLE:TRIVA"\]/);
  await one.stop(); text = "";
  is((await call("/api/v2/03/ingest", { token: token.editor, body: [rec("b", { price: 6 })] })).json.changed, 1); await until(/"id":"03"/);
  stop.abort();
});
