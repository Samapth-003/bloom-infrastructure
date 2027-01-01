/** Talks to the gateway. Falls back to the built-in sample when the page is hosted without one. */
import { BloomError } from "./shared/bloom-core.js";

async function request(path, body) {
  let res;
  try {
    res = await fetch(`api/v2${path}`, {
      method: body === undefined ? "GET" : "POST", credentials: "same-origin",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000),
    });
  } catch { throw new BloomError("UNAVAILABLE", "Bloom cannot be reached. Check your connection"); }
  let data = null;
  try { data = await res.json(); } catch { /* handled below */ }
  if (res.ok && data !== null) return data;
  const e = data?.error;
  if (res.status === 401 && path !== "/login") dispatchEvent(new Event("bloom:signed-out"));
  throw e ? new BloomError(e.code, e.message, e.details) : new BloomError("UNAVAILABLE", "Bloom sent an unreadable answer");
}
const remote = {
  static: false,
  get: (path) => request(path),
  post: (path, body = {}) => request(path, body),
  /**
   * Calls back after each change in a function, with { changed, subjects } when that is known.
   * Everything on screen shares one connection, because a browser allows only about six to one address.
   * It closes while the tab is hidden, so other tabs keep working.
   */
  stream(id, callback) {
    (listeners.get(id) ?? listeners.set(id, new Set()).get(id)).add(callback);
    retune();
    return () => { const set = listeners.get(id); set?.delete(callback); if (!set?.size) listeners.delete(id); retune(); };
  },
};
const listeners = new Map();
let source = null, tuned = "", planned = null, missed = false;
const tell = (id, detail) => { for (const f of [...listeners.get(id) ?? []]) f(detail); };
const tellAll = () => { for (const id of [...listeners.keys()]) tell(id, {}); };

/*
 * Several open tabs share one connection too: one visible tab holds it and passes on what it hears.
 * The browser hands the job to another tab when that one is hidden or closed.
 */
const browser = typeof document !== "undefined";
const room = browser && navigator.locks && typeof BroadcastChannel === "function" ? new BroadcastChannel("bloom-live") : null;
const me = browser ? Math.random().toString(36).slice(2) : "", others = new Map();
let asking = null, letGo = null, said = "";
const own = () => (document.hidden ? [] : [...listeners.keys()].sort());
const say = (again) => { const ids = own(), now = ids.join(); if (again || now !== said) { said = now; room.postMessage({ from: me, ids }); } };
function lead() {
  if (own().length && !asking) {
    asking = new AbortController();
    const mine = asking;
    navigator.locks.request("bloom-live", { signal: mine.signal }, () => new Promise((done) => {
      if (mine.signal.aborted) { done(); return; }
      // Changes between two holders were not heard by anyone.
      letGo = () => { letGo = null; done(); }; others.clear(); missed = true;
      room.postMessage({ from: me, who: true }); retune();
    })).catch((e) => { if (e.name !== "AbortError") console.error(e); });
  } else if (!own().length && asking) { asking.abort(); asking = null; letGo?.(); }
}
if (room) {
  room.addEventListener("message", ({ data: m }) => {
    if (m.ids) { if (m.ids.length) others.set(m.from, m.ids); else others.delete(m.from); if (letGo) retune(); }
    else if (m.who) say(true);
    else if (m.change) tell(m.change.id, m.change);
    else if (m.all) tellAll();
  });
  addEventListener("pagehide", () => room.postMessage({ from: me, ids: [] }));
  // A page kept by the Back button must say again what it shows.
  addEventListener("pageshow", (e) => { if (e.persisted) { said = ""; missed = true; retune(); } });
}
function tune() {
  planned = null;
  if (room) { say(); lead(); }
  const wanted = room ? (letGo ? [...new Set([...own(), ...[...others.values()].flat()])].sort().join(",") : "") : own().join(",");
  if (wanted === tuned) return;
  source?.close(); source = null; tuned = wanted;
  if (!wanted) return;
  source = new EventSource(`api/v2/stream?ids=${wanted}`);
  source.addEventListener("change", (e) => { let d = {}; try { d = JSON.parse(e.data); } catch { /* treated as unknown */ } tell(d.id, d); if (d.id) room?.postMessage({ change: d }); });
  source.addEventListener("error", () => { missed = true; });
  // Changes made while the connection was down were not heard.
  source.addEventListener("open", () => { if (missed) { missed = false; tellAll(); room?.postMessage({ all: true }); } });
}
/** Screens add and remove several functions at once, so the connection changes once, just after. */
const retune = () => { planned ??= setTimeout(tune, 0); };
if (browser) document.addEventListener("visibilitychange", () => { if (document.hidden) missed = true; retune(); });
export async function connect() {
  const load = async (path) => (await fetch(path)).json();
  let hello = null, answered = false;
  try {
    const res = await fetch("api/v2/hello", { credentials: "same-origin", signal: AbortSignal.timeout(8000) });
    answered = res.ok || res.status >= 500;
    if (res.ok && /json/.test(res.headers.get("content-type") ?? "")) hello = await res.json();
  } catch {
    // A page that once had a gateway must not turn into sample data when the connection drops.
    let had = false;
    try { had = localStorage.getItem("bloom.gateway") === "true"; } catch { /* storage blocked */ }
    if (had) throw new BloomError("UNAVAILABLE", "Bloom cannot be reached. Check that it is running and try again");
  }
  if (hello?.product === "Bloom") {
    try { localStorage.setItem("bloom.gateway", "true"); } catch { /* storage blocked */ }
    return { api: remote, hello };
  }
  if (answered && !hello) throw new BloomError("UNAVAILABLE", "Bloom is starting. Try again in a moment");
  const { createDemo } = await import("./demo.js");
  return { api: await createDemo(load), hello: { mode: "sample", signedIn: true, needsSetup: false } };
}
