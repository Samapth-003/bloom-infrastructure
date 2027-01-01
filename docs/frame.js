/** Shows a function's own page inside the dashboard: gives it data, keeps what it saves and passes on its results. */
import { BloomError } from "./shared/bloom-core.js";
import { clear, errorText, h, notice, storage } from "./shared/bloom-ui.js";
import { createFeed } from "./feed.js";
import { getLang, t } from "./i18n.js";

/* A phone runs out of memory long before a computer does. */
const ROOM = () => (matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 700 ? 150000 : 750000);
const KEY = /^[\w.:-]{1,120}$/;

/** What one person keeps in one function, in this browser. Sample and real workspaces never mix. */
export function shelf(mode, user, id) {
  const start = `bloom.kept/${mode}/${encodeURIComponent(user)}/${id}/`;
  return {
    all() {
      const out = {};
      try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(start)) out[k.slice(start.length)] = localStorage.getItem(k); } } catch { /* storage blocked */ }
      return out;
    },
    /** text is JSON, or null to remove. Returns false when it could not be kept. */
    put(key, text) {
      if (!KEY.test(key) || !(text === null || typeof text === "string")) return false;
      try { if (text === null) localStorage.removeItem(start + key); else localStorage.setItem(start + key, text); return true; } catch { return false; }
    },
  };
}
const read = (text) => { try { return JSON.parse(text); } catch { return null; } };
/** Results a function gave, such as Portfolio's positions. */
const results = (mode, user, id) => Object.fromEntries(Object.entries(shelf(mode, user, `${id}-out`).all()).map(([k, v]) => [k, read(v)]).filter(([, v]) => Array.isArray(v)));

const symbolOf = (key) => key.slice(key.indexOf(":") + 1);

export function functionScreen(id, { state, fn, view, onLeave, finder, nameOf, canWrite, refreshWorkspace }) {
  const f = fn(id);
  if (!f?.page) return [h("h1", {}, f ? t(f.title) : "Not found"), h("p", { class: "notice warn" }, f ? t("{title} is not connected, so this part is empty.", { title: t(f.title) }) : "There is no such function."), h("p", {}, h("a", { href: "#/functions" }, t("All functions")))];
  const { mode, user } = state.ws, kept = shelf(mode, user.name, id), given = shelf(mode, user.name, `${id}-out`);
  const uses = f.kind === "analysis" ? f.inputs : [], isData = f.kind === "data";
  const fromTools = [...new Set(uses.map((u) => u.from).filter((x) => fn(x)?.kind === "analysis"))];
  const sources = isData ? [id] : [...new Set(uses.map((u) => u.from).filter((x) => x !== "00" && !fromTools.includes(x)))];
  const about = h("div", { "aria-live": "polite" }), unsaved = h("div", { role: "status" });
  const frame = h("iframe", { class: "frame", title: f.title, name: `bloom:store:${JSON.stringify(kept.all())}`, src: f.page, sandbox: "allow-scripts allow-downloads allow-forms allow-modals", referrerpolicy: "no-referrer" });
  let instrument = state.directory.resolve(storage.get("chosen"))?.key ?? state.watchlist[0] ?? state.directory.list[0]?.key ?? null;
  // Until the real data arrives the page would show its own sample, so it stays out of sight.
  frame.style.visibility = "hidden"; clear(about, h("p", { class: "muted" }, t("Loading…")));
  let run = 0, ready = false, timer = null, pace = 800, gone = false;

  /* ---- data in ---- */
  const feeds = new Map(), room = ROOM();
  const feed = (source, only, limit) => {
    const key = `${source} ${only ?? ""}`;
    if (!feeds.has(key)) feeds.set(key, { source, only, ...createFeed((q) => view(source, { ...q, ...(only ? { instrument: only } : {}) }), { limit, progress: (n, total) => { if (!gone && total > 20000) clear(about, notice(`Loading ${n.toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")} records…`)); } }) });
    return feeds.get(key);
  };
  const held = () => {
    const own = [...(results(mode, user.name, id).positions ?? []), ...fromTools.flatMap((x) => results(mode, user.name, x).positions ?? [])];
    return [...new Set([...own.map((p) => p?.instrument).filter((k) => state.directory.resolve(k)), ...state.directory.list.filter((i) => i.kind === "index").map((i) => i.key), instrument].filter(Boolean))];
  };
  /** The newest records of everyone, and the full history of the companies this function looks at closely. */
  const gatherOne = async (source) => {
    const scope = f.scope?.[source] ?? f.scope?.most, most = Number.isInteger(scope) ? Math.min(scope, room) : room;
    const named = typeof scope === "string", first = await feed(source, null, named ? 5000 : most).load();
    if (!named || !first.cut || first.stale) return { ...first, cut: named ? false : first.cut };
    const names = scope === "company" ? [instrument].filter(Boolean) : held(), extra = [], left = [...names];
    const worker = async () => { for (let k; (k = left.shift());) extra.push((await feed(source, k, room).load()).records); };
    await Promise.all(Array.from({ length: 4 }, worker));
    const whole = new Set(names);
    return { ...first, records: [...first.records.filter((r) => !whole.has(r.instrument)), ...extra.flat()], cut: false };
  };
  const gather = async () => {
    const mine = ++run, began = performance.now(), input = {}, missing = [], stale = [], cut = [], got = new Map();
    await Promise.all(sources.map(async (source) => {
      try {
        const all = await gatherOne(source);
        if (all.stale) stale.push(source);
        if (all.cut) cut.push(`${t(fn(source).title)}: the newest ${all.records.length.toLocaleString("en-IN")} of ${all.total.toLocaleString("en-IN")} records are used here${all.stale ? "." : f.scope?.most ? ", the most this page can take." : ", because this device cannot hold them all."}`);
        got.set(source, all);
      } catch (e) { if (!(e instanceof BloomError)) console.error(e); missing.push(source); }
    }));
    if (mine !== run || gone || !frame.contentWindow) return;
    if (isData) { const d = got.get(id); if (d) Object.assign(input, { records: d.records, summary: d.summary }); }
    else for (const u of uses) { if (u.from === "00") input[u.name] = state.directory.list; else if (got.has(u.from)) input[u.name] = got.get(u.from).records; }
    const empty = [];
    for (const x of fromTools) {
      const made = results(mode, user.name, x), names = uses.filter((u) => u.from === x).map((u) => u.name);
      if (names.some((n) => made[n]?.length)) Object.assign(input, Object.fromEntries(Object.entries(made).filter(([, v]) => v.length)));
      else empty.push(x);
    }
    clear(about,
      missing.length ? notice(`No data from ${missing.map((m) => fn(m)?.title ?? m).join(", ")}. Connect or restart it to fill this in.`, "warn") : null,
      stale.length ? notice(`${stale.map((m) => fn(m)?.title ?? m).join(", ")} is not responding, so saved data is used.`, "warn") : null,
      cut.map((c) => notice(c, "warn")),
      empty.map((x) => h("p", { class: "notice" }, `Nothing has come from ${fn(x).title} yet. `, h("a", { href: `#/f/${x}` }, `Open ${fn(x).title}`), " and add your records, then return here.")));
    // The frame has no origin of its own, so "*" is the only possible target. Only this frame receives it.
    frame.contentWindow.postMessage({ type: "bloom:input", input, context: { instrument, theme: document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"), lang: getLang(), mode, canSave: isData && id !== "19" && canWrite(), missing: uses.filter((u) => missing.includes(u.from)).map((u) => u.name) } }, "*");
    setTimeout(() => { frame.style.visibility = ""; }, 60);
    // A very large market takes seconds to read, so it is refreshed less often.
    pace = Math.max(800, Math.min(60000, (performance.now() - began) * 4));
  };
  const later = () => { if (ready && !gone) timer ??= setTimeout(() => { timer = null; gather(); }, pace); };
  const changed = (source, { changed: count, subjects } = {}) => {
    const known = Number.isFinite(count) && Array.isArray(subjects);
    for (const x of feeds.values()) {
      if (x.source !== source) continue;
      if (!x.only) x.changed(known ? count : undefined);
      else if (!known || subjects.length >= 200 || subjects.includes(x.only)) x.changed();
    }
    later();
  };

  /* ---- what the page sends back ---- */
  /** Saves records the person imported on the page. Companies that are new to Bloom join the list first. */
  const save = async (records) => {
    if (!isData || id === "19" || !canWrite()) throw new BloomError("FORBIDDEN", "Your account can read but not change data");
    if (!Array.isArray(records) || !records.length || records.length > 500000) throw new BloomError("INVALID_INPUT", "There is nothing to add");
    let companies = 0;
    if (f.subject !== "country" && mode === "live") {
      const wanted = new Set(records.flatMap((r) => [r?.instrument, r?.customer]).filter((k) => typeof k === "string" && !k.startsWith("SAMPLE:") && !state.directory.resolve(k)));
      const fresh = [...wanted].map((key) => ({ key, name: symbolOf(key) }));
      for (let i = 0; i < fresh.length; i += 4000) { await state.api.post("/instruments", fresh.slice(i, i + 4000)); companies += Math.min(4000, fresh.length - i); }
      if (companies) await refreshWorkspace();
    }
    const total = { received: 0, changed: 0, companies };
    for (let i = 0; i < records.length; i += 2000) {
      try { const r = await state.api.post(`/${id}/ingest`, records.slice(i, i + 2000)); total.received += r.received; total.changed += r.changed; }
      catch (e) { throw i ? new BloomError(e.code ?? "UNAVAILABLE", `The first ${i.toLocaleString("en-IN")} records were saved. After that: ${errorText(e)}`) : e; }
    }
    changed(id); return total;
  };
  const hear = async (e) => {
    if (e.source !== frame.contentWindow || !e.data) return;
    const m = e.data;
    if (m.type === "bloom:ready") { ready = true; gather(); }
    else if (m.type === "bloom:height" && Number.isFinite(m.height)) frame.style.height = `${Math.min(30000, Math.max(420, Math.ceil(m.height) + 4))}px`;
    else if (m.type === "bloom:store") {
      if (kept.put(m.key, m.value)) clear(unsaved);
      else clear(unsaved, notice("This browser has no room to keep your latest change. It lasts until you leave this page, so download a copy if you need it.", "warn"));
    } else if (m.type === "bloom:output" && Array.isArray(m.records)) {
      const before = held().join();
      given.put(m.name, JSON.stringify(m.records));
      if (f.scope && held().join() !== before) later();
    } else if (m.type === "bloom:save") {
      const answer = { type: "bloom:saved", ask: m.ask };
      try { answer.result = await save(m.records); } catch (x) { if (!(x instanceof BloomError)) console.error(x); answer.error = { code: x.code ?? "INTERNAL", message: errorText(x) }; }
      if (!gone) frame.contentWindow?.postMessage(answer, "*");
    }
  };
  addEventListener("message", hear);
  onLeave(() => { gone = true; clearTimeout(timer); removeEventListener("message", hear); });
  for (const s of sources) if (fn(s)?.state === "online") onLeave(state.api.stream(s, (d) => changed(s, d)));

  const picker = state.directory.list.length && f.subject !== "country" ? h("label", { style: { width: "min(100%, 280px)" } }, t("Company"), finder((i) => { instrument = i.key; storage.set("chosen", i.key); gather(); }, { value: instrument ? nameOf(instrument) : "", keep: true })) : null;
  return [h("div", { class: "row", style: { "justify-content": "space-between", "align-items": "end" } }, h("div", {}, h("a", { href: "#/functions", class: "small" }, t("All functions")), h("h1", {}, t(f.title))), picker), unsaved, about, frame];
}
