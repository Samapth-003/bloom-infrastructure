/** The Bloom gateway: sign-in, roles, company directory and one door to every connected function. */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { API, BloomError, isInstrument, parseManifest, parseTime } from "../docs/shared/bloom-core.js";
import { HANDLED, PAGE_CSP, bearer, createApp, reply, sameSecret, staticFiles } from "../docs/shared/bloom-service.js";
import { SESSION_MS } from "./store.js";

const WEB = join(import.meta.dirname, "..", "docs");
const CATALOG = JSON.parse(readFileSync(join(WEB, "catalog.json"), "utf8"));
const COOKIE = "bloom_session";
const RANK = { reader: 0, editor: 1, admin: 2 };
const MESSAGES = "19";
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Options: store, setupCode (first administrator), secure (HTTPS cookie), proxyHops, log, fetcher, timeout. */
export function createGateway({ store, setupCode = null, secure = false, proxy = false, log = () => {}, fetcher = fetch, timeout = 6000, now = Date.now }) {
  const { users, sessions, instruments, functions, snapshots, audit, mode } = store;
  const about = { api: API, product: "Bloom", version: "2.0.0", mode };
  let connected = new Map(functions.list().map((f) => [f.id, f]));
  const health = new Map();

  /* ---- who is asking ---- */
  const cookie = (req) => new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{20,100})(?:;|$)`).exec(req.headers.cookie ?? "")?.[1] ?? null;
  const identify = (req) => {
    const token = bearer(req);
    if (token) return { token, user: sessions.find(token) };
    const saved = cookie(req);
    // A browser sends cookies by itself, so a write must come from this page.
    if (saved && req.method !== "GET" && req.method !== "HEAD" && req.headers["sec-fetch-site"] !== "same-origin") {
      let same = false;
      try { same = new URL(req.headers.origin).host === req.headers.host; } catch { /* no usable origin */ }
      if (!same) throw new BloomError("FORBIDDEN", "This request did not come from the Bloom page");
    }
    return { token: saved, user: sessions.find(saved) };
  };
  const as = (role, handler) => (ctx) => {
    const { token, user } = identify(ctx.req);
    if (!user) throw new BloomError("UNAUTHENTICATED", "Sign in to continue");
    if (RANK[user.role] < RANK[role]) throw new BloomError("FORBIDDEN", role === "admin" ? "Only an administrator can do this" : "Your account can read but not change data");
    return handler({ ...ctx, user, token });
  };
  const signIn = (user, withCookie) => {
    const { token, expires } = sessions.create(user.name);
    const body = { user, expiresAt: new Date(expires).toISOString(), ...(withCookie ? {} : { token }) };
    return reply(body, { headers: withCookie ? { "Set-Cookie": `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${secure ? "; Secure" : ""}` } : {} });
  };
  const failures = new Map();
  const address = ({ req, ip }) => (proxy && String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1).trim()) || ip;
  const attempt = (ids) => {
    const t = now();
    if (failures.size > 5000) for (const [k, list] of failures) if (list.at(-1) < t - 60000) failures.delete(k);
    for (const id of ids) {
      const recent = (failures.get(id) ?? []).filter((x) => x > t - 60000);
      if (recent.length >= 8) throw new BloomError("RATE_LIMITED", "Too many attempts. Wait a minute and try again");
      failures.set(id, [...recent, t]);
    }
  };
  const fields = async (ctx, names) => {
    const body = await ctx.json();
    if (!isObject(body)) throw new BloomError("INVALID_INPUT", "Send an object");
    for (const k of Object.keys(body)) if (!names.includes(k)) throw new BloomError("INVALID_INPUT", `Unknown field ${k}`, { field: k });
    return body;
  };

  /* ---- talking to a function ---- */
  const target = (id) => {
    const f = connected.get(id);
    if (f) return f;
    if (!CATALOG.some((c) => c.id === id)) throw new BloomError("NOT_FOUND", "There is no such function");
    throw new BloomError("UNAVAILABLE", `${CATALOG.find((c) => c.id === id).title} is not connected`, { reason: "not-connected" });
  };
  const call = async (f, path, { body, signal, raw = false, wait = timeout, auth = true, plain = false } = {}) => {
    let res;
    try {
      res = await fetcher(f.url + path, {
        method: body === undefined ? "GET" : "POST", redirect: "error",
        headers: { ...(auth && { Authorization: `Bearer ${f.key}` }), ...(body !== undefined && { "Content-Type": "application/json" }), ...(plain && { "Accept-Encoding": "identity" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(wait),
      });
      if (raw) return res;
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch { throw new BloomError("UPSTREAM_INVALID", "The function sent an unreadable answer"); }
      if (res.ok) return data;
      const e = data?.error;
      if (res.status === 401 || res.status === 403) throw new BloomError("UPSTREAM_INVALID", "The function rejected its key. An administrator should reconnect it");
      if (e && ["INVALID_INPUT", "OUT_OF_RANGE", "CONFLICT", "TOO_LARGE", "NOT_FOUND"].includes(e.code)) throw new BloomError(e.code, String(e.message).slice(0, 300), e.details);
      throw new BloomError("UNAVAILABLE", "The function could not answer");
    } catch (err) {
      if (err instanceof BloomError) throw err;
      if (err?.name === "TimeoutError") throw new BloomError("TIMEOUT", "The function took too long to answer");
      throw new BloomError("UNAVAILABLE", "The function is not responding");
    }
  };
  const verify = (data, id) => {
    if (data?.id !== id || data.api !== API || data.mode !== mode) throw new BloomError("UPSTREAM_INVALID", "The address answers as a different function, version or data mode");
    return data;
  };
  const check = async (f) => {
    const old = health.get(f.id);
    if (old && now() - old.at < 10000) return old.state;
    let state = "online";
    try { verify(await call(f, "/healthz", { wait: 2000, auth: false }), f.id); } catch (e) { state = e.code === "UPSTREAM_INVALID" ? "mismatch" : "offline"; }
    health.set(f.id, { state, at: now() });
    return state;
  };
  const connect = async ({ url, key }) => {
    let base;
    try { base = new URL(url); } catch { throw new BloomError("INVALID_INPUT", "Enter the function's address, such as http://127.0.0.1:8301", { field: "url" }); }
    if (!/^https?:$/.test(base.protocol) || base.username || base.search || base.hash) throw new BloomError("INVALID_INPUT", "Use a plain http or https address", { field: "url" });
    if (typeof key !== "string" || !/^[\x21-\x7e]{32,512}$/.test(key)) throw new BloomError("INVALID_INPUT", "Enter the function's service key", { field: "key" });
    const f = { url: base.href.replace(/\/+$/, ""), key };
    const manifest = parseManifest(await call(f, "/bloom.json", { auth: false }));
    if (!CATALOG.some((c) => c.id === manifest.id)) throw new BloomError("INVALID_INPUT", `Function ${manifest.id} is not in the Bloom list`);
    verify(await call(f, "/healthz", { auth: false }), manifest.id);
    // Prove the key now, so a typing mistake shows here and not on someone's first visit.
    if (manifest.kind === "data") await call(f, "/v2/schema");
    else if ((await call(f, "/v2/run", { body: [], raw: true })).status === 401) throw new BloomError("UPSTREAM_INVALID", "The function rejected this key");
    const entry = { id: manifest.id, ...f, manifest };
    functions.put(entry);
    snapshots.clear(entry.id);
    connected = new Map(functions.list().map((x) => [x.id, x]));
    health.delete(entry.id);
    return manifest;
  };

  /* ---- data ---- */
  const viewQuery = (f, query) => {
    const out = new URLSearchParams();
    for (const k of [...query.keys()].sort()) {
      const v = query.get(k);
      if (!["instrument", "country", "limit", "offset", "after", "from", "to"].includes(k)) throw new BloomError("INVALID_INPUT", `Unknown filter ${k}`);
      if (k === "instrument" && !isInstrument(v)) throw new BloomError("INVALID_INPUT", "Use an instrument such as NSE:INFY", { field: k });
      if (k === "from" || k === "to") parseTime(v);
      out.set(k, v);
    }
    return out.toString();
  };
  const view = async ({ params: { id }, query }) => {
    const f = target(id), q = viewQuery(f, query);
    if (f.manifest.kind !== "data") throw new BloomError("INVALID_INPUT", "This function analyses data. Use run");
    if (query.has("after")) {
      // Later pages of a long list go straight through, so a whole market loads in seconds.
      const up = await call(f, `/v2/view?${q}`, { raw: true, wait: 20000, plain: true });
      if (!up.ok) return call(f, `/v2/view?${q}`);
      return reply(Buffer.from(await up.arrayBuffer()), { headers: { "Content-Type": "application/json; charset=utf-8" } });
    }
    // Only whole, current pages are worth keeping. Messages never are: an old copy could mislead a discussion.
    const keep = id !== MESSAGES && !query.has("offset") && !query.has("from") && !query.has("to");
    try {
      const data = verify(await call(f, `/v2/view${q && "?" + q}`), id);
      if (!Array.isArray(data.records)) throw new BloomError("UPSTREAM_INVALID", "The function sent an unreadable answer");
      if (keep) snapshots.put(id, q, JSON.stringify(data));
      return { ...data, stale: false };
    } catch (e) {
      const saved = keep && e.retryable ? snapshots.get(id, q) : null;
      if (!saved) throw e;
      return { ...JSON.parse(saved.body), stale: true, savedAt: saved.at };
    }
  };
  const known = (key, index) => {
    if (!isInstrument(key) || !instruments.directory.resolve(key)) throw new BloomError("INVALID_INPUT", `Record ${index + 1}: add ${typeof key === "string" ? key.slice(0, 60) : "this company"} to the company list first`, { field: "instrument", index });
  };
  const write = async (id, rows, user) => {
    const f = target(id);
    if (f.manifest.kind !== "data") throw new BloomError("INVALID_INPUT", "This function does not store records");
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 5000) throw new BloomError("INVALID_INPUT", "Send a list of 1 to 5,000 records");
    rows.forEach((r, i) => {
      if (!isObject(r)) throw new BloomError("INVALID_INPUT", `Record ${i + 1} must be an object`, { index: i });
      if (f.manifest.subject === "instrument") known(r.instrument, i);
      if (r.customer !== undefined) known(r.customer, i);
    });
    const result = await call(f, "/v2/ingest", { body: rows, wait: 20000 });
    if (result.changed) snapshots.clear(id);
    audit(user.name, "data", `${f.manifest.title}: ${result.changed} changed`);
    return { received: result.received, changed: result.changed };
  };
  const stream = async ({ req, res, params: { id }, query }) => {
    const f = target(id), q = viewQuery(f, query), stop = new AbortController();
    res.on("close", () => stop.abort());
    const first = setTimeout(() => stop.abort(), timeout);
    const up = await call(f, `/v2/stream${q && "?" + q}`, { raw: true, signal: stop.signal });
    clearTimeout(first);
    if (!up.ok || !/^text\/event-stream/.test(up.headers.get("content-type") ?? "")) { stop.abort(); throw new BloomError("UPSTREAM_INVALID", "Live updates are not available"); }
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no", "X-Content-Type-Options": "nosniff" });
    if (req.method === "HEAD") { res.end(); return HANDLED; }
    Readable.fromWeb(up.body).on("error", () => res.end()).pipe(res);
    return HANDLED;
  };
  /** One live connection for several functions. Each change names its function. A function that stops is tried again. */
  const streams = async ({ req, res, query }) => {
    const ids = [...new Set((query.get("ids") ?? "").split(","))];
    if ([...query.keys()].some((k) => k !== "ids") || !ids.length || ids.length > 30 || ids.some((id) => !/^\d{2}$/.test(id))) throw new BloomError("INVALID_INPUT", "List functions such as ids=01,02", { field: "ids" });
    ids.forEach(target);
    const stop = new AbortController();
    res.on("close", () => stop.abort());
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no", "X-Content-Type-Options": "nosniff" });
    res.write("retry: 3000\n\n");
    if (req.method === "HEAD") { res.end(); return HANDLED; }
    const beat = setInterval(() => res.write(": keep\n\n"), 25000);
    beat.unref();
    stop.signal.addEventListener("abort", () => clearInterval(beat));
    const say = (id, detail) => { if (!stop.signal.aborted) res.write(`event: change\ndata: ${JSON.stringify({ ...detail, id })}\n\n`); };
    const follow = async (id) => {
      for (let wait = 1000, again = false; !stop.signal.aborted; wait = Math.min(wait * 2, 30000), again = true) {
        try {
          const up = await call(target(id), "/v2/stream", { raw: true, signal: stop.signal });
          if (!up.ok || !/^text\/event-stream/.test(up.headers.get("content-type") ?? "")) { await up.body?.cancel(); throw new BloomError("UPSTREAM_INVALID", "Live updates are not available"); }
          if (again) say(id, {});
          wait = 1000;
          let text = "";
          for await (const part of up.body.pipeThrough(new TextDecoderStream())) {
            const blocks = (text + part).split("\n\n");
            text = blocks.pop();
            for (const block of blocks) {
              if (!/^event: change$/m.test(block)) continue;
              let detail = {};
              try { detail = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "{}"); } catch { /* still a change */ }
              say(id, isObject(detail) ? detail : {});
            }
          }
        } catch { /* tried again below */ }
        await new Promise((done) => {
          const timer = setTimeout(finish, wait);
          function finish() { clearTimeout(timer); stop.signal.removeEventListener("abort", finish); done(); }
          stop.signal.addEventListener("abort", finish);
        });
      }
    };
    ids.forEach((id) => void follow(id));
    return HANDLED;
  };
  /** A function's own page. It runs with an opaque origin, so it can never use the person's session. */
  /** A sandboxed page has no origin, so Safari matches 'self' with nothing and blocks the page's own scripts. Its address is named instead. */
  const pageRules = (req) => {
    const host = String(req.headers.host ?? "");
    return /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::\d{1,5})?$/.test(host) ? PAGE_CSP.replaceAll("'self'", `'self' http://${host} https://${host}`) : PAGE_CSP;
  };
  const page = async ({ req, params: { id, rest } }) => {
    const f = target(id), name = rest || f.manifest.page || "index.html";
    if (!/^(?:(?:src|shared)\/)?(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(html|js|css|json|svg|png|webmanifest)$/.test(name)) throw new BloomError("NOT_FOUND", "There is nothing at this address");
    const up = await call(f, "/" + name, { raw: true, auth: false });
    if (!up.ok) { await up.body?.cancel(); throw new BloomError("NOT_FOUND", "There is nothing at this address"); }
    const data = Buffer.from(await up.arrayBuffer()), type = up.headers.get("content-type") ?? "";
    return reply(data, { headers: {
      "Content-Type": type, "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache",
      "Content-Security-Policy": `${pageRules(req)}; sandbox allow-scripts allow-downloads allow-forms allow-modals`,
    } });
  };

  const preferences = (raw) => {
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k === "watchlist" && Array.isArray(v) && v.length <= 200 && v.every(isInstrument)) out.watchlist = [...new Set(v)];
      else if (k === "theme" && ["light", "dark", "auto"].includes(v)) out.theme = v;
      else if (k === "lang" && /^[a-z]{2}$/.test(v)) out.lang = v;
      else throw new BloomError("INVALID_INPUT", `Invalid setting ${k}`, { field: k });
    }
    return out;
  };
  const ownPassword = async (ctx) => {
    const { current, password } = await fields(ctx, ["current", "password"]);
    attempt([`pw:${ctx.user.name}`]);
    if (!(await users.check(ctx.user.name, current))) throw new BloomError("FORBIDDEN", "The current password is not right", { field: "current" });
    await users.put(ctx.user.name, password, ctx.user.role);
    audit(ctx.user.name, "password", "changed own password");
    return signIn(ctx.user, !bearer(ctx.req));
  };

  const server = createApp([
    ["GET", "/healthz", () => about],
    ["GET", "/api/v2/hello", ({ req }) => ({ ...about, needsSetup: users.count() === 0, signedIn: Boolean(identify(req).user) })],
    ["POST", "/api/v2/setup", async (ctx) => {
      const { code, name, password } = await fields(ctx, ["code", "name", "password"]);
      attempt([`setup:${address(ctx)}`]);
      if (users.count() || !setupCode) throw new BloomError("CONFLICT", "Bloom is already set up. Sign in instead");
      if (!sameSecret(code ?? "", setupCode)) throw new BloomError("FORBIDDEN", "Open the setup link shown where Bloom was started", { field: "code" });
      await users.put(name, password, "admin");
      audit(name, "setup", "created the first administrator");
      return signIn({ name, role: "admin" }, true);
    }],
    ["POST", "/api/v2/login", async (ctx) => {
      const { name, password, cookie: withCookie = false } = await fields(ctx, ["name", "password", "cookie"]);
      const ids = [`ip:${address(ctx)}`, `name:${String(name).toLowerCase().slice(0, 40)}`];
      attempt(ids);
      const user = await users.check(name, password);
      if (!user) throw new BloomError("UNAUTHENTICATED", "The name or password is not right");
      ids.forEach((id) => failures.delete(id));
      return signIn(user, withCookie === true);
    }],
    ["POST", "/api/v2/logout", as("reader", ({ token }) => {
      sessions.end(token);
      return reply({ ok: true }, { headers: { "Set-Cookie": `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` } });
    })],
    ["GET", "/api/v2/workspace", as("reader", async ({ user }) => {
      const states = new Map(await Promise.all([...connected.values()].map(async (f) => [f.id, await check(f)])));
      return {
        ...about, user, preferences: users.prefs(user.name), instruments: instruments.directory.list,
        functions: CATALOG.map((c) => {
          const f = connected.get(c.id);
          if (!f) return { ...c, state: "not-connected" };
          const { title, description, version, kind, page: p, inputs, subject } = f.manifest;
          return { ...c, title, description, version, kind, inputs, subject, page: p ? `f/${c.id}/${p}` : null, state: states.get(c.id) };
        }),
      };
    })],
    ["POST", "/api/v2/preferences", as("reader", async (ctx) => {
      const body = await ctx.json();
      if (!isObject(body)) throw new BloomError("INVALID_INPUT", "Send an object");
      const next = { ...users.prefs(ctx.user.name), ...preferences(body) };
      users.setPrefs(ctx.user.name, next);
      return next;
    })],
    ["POST", "/api/v2/password", as("reader", ownPassword)],

    ["POST", "/api/v2/instruments", as("editor", async (ctx) => {
      const saved = instruments.put(await ctx.json());
      audit(ctx.user.name, "companies", `saved ${saved}`);
      return { saved };
    })],
    ["POST", "/api/v2/instruments/remove", as("admin", async (ctx) => {
      const { key } = await fields(ctx, ["key"]);
      instruments.remove(String(key));
      audit(ctx.user.name, "companies", `removed ${key}`);
      return { ok: true };
    })],
    ["GET", "/api/v2/users", as("admin", () => users.list())],
    ["POST", "/api/v2/users", as("admin", async (ctx) => {
      const { name, password, role } = await fields(ctx, ["name", "password", "role"]);
      await users.put(name, password, role);
      audit(ctx.user.name, "team", `saved ${name} as ${role}`);
      return users.list();
    })],
    ["POST", "/api/v2/users/remove", as("admin", async (ctx) => {
      const { name } = await fields(ctx, ["name"]);
      users.remove(String(name));
      audit(ctx.user.name, "team", `removed ${name}`);
      return users.list();
    })],
    ["GET", "/api/v2/audit", as("admin", () => store.auditLog())],
    ["GET", "/api/v2/functions", as("admin", () => [...connected.values()].map(({ id, url, manifest }) => ({ id, url, version: manifest.version })))],
    ["POST", "/api/v2/functions", as("admin", async (ctx) => {
      const m = await connect(await fields(ctx, ["url", "key"]));
      audit(ctx.user.name, "functions", `connected ${m.id} ${m.title}`);
      return { id: m.id, title: m.title, version: m.version };
    })],
    ["POST", "/api/v2/functions/remove", as("admin", async (ctx) => {
      const { id } = await fields(ctx, ["id"]);
      if (!functions.remove(String(id))) throw new BloomError("NOT_FOUND", "That function is not connected");
      connected.delete(id);
      audit(ctx.user.name, "functions", `disconnected ${id}`);
      return { ok: true };
    })],

    ["POST", "/api/v2/messages", as("editor", async (ctx) => {
      const { instrument, text, replyTo } = await fields(ctx, ["instrument", "text", "replyTo"]);
      const record = {
        uid: randomBytes(12).toString("hex"), instrument, at: new Date(now()).toISOString(), source: { name: "Team" },
        quality: mode === "sample" ? "sample" : "user", author: ctx.user.name, text, ...(replyTo ? { replyTo } : {}),
      };
      await write(MESSAGES, [record], ctx.user);
      return record;
    })],
    ["GET", "/api/v2/stream", as("reader", streams)],
    ["GET", "/api/v2/:id/schema", as("reader", ({ params: { id } }) => call(target(id), "/v2/schema"))],
    ["GET", "/api/v2/:id/view", as("reader", view)],
    ["GET", "/api/v2/:id/stream", as("reader", stream)],
    ["POST", "/api/v2/:id/run", as("reader", async (ctx) => verify(await call(target(ctx.params.id), "/v2/run", { body: await ctx.json(), wait: 20000 }), ctx.params.id))],
    ["POST", "/api/v2/:id/ingest", as("editor", async (ctx) => {
      if (ctx.params.id === MESSAGES) throw new BloomError("FORBIDDEN", "Post messages through the messages address, so the author is certain");
      return write(ctx.params.id, await ctx.json(), ctx.user);
    })],
    ["GET", "/f/:id/*", page],
    ["GET", "/*", staticFiles(WEB, () => true)],
  ], { log });
  return { server, connect, connected: () => [...connected.values()] };
}
