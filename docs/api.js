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
  /** One connection per function, closed while the tab is hidden so other tabs keep working. */
  stream(id, callback) {
    let source = null;
    const open = () => { source ??= new EventSource(`api/v2/${id}/stream`); source.onmessage = null; source.addEventListener("change", callback); };
    const sync = () => { if (document.hidden) { source?.close(); source = null; } else if (!source) { open(); } };
    const seen = () => { sync(); if (!document.hidden) callback(); };
    sync();
    document.addEventListener("visibilitychange", seen);
    return () => { document.removeEventListener("visibilitychange", seen); source?.close(); source = null; };
  },
};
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
