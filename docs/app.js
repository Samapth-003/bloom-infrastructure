import { BloomError, FRESHNESS, createDirectory, formatINR, formatINRCompact, formatNumber, formatPercent, formatQuarter, freshness, istDate, marketStatus, nextTradingDay, safeUrl, sessionFor, HOLIDAYS, SPECIAL_SESSIONS, CALENDAR_RANGE } from "./shared/bloom-core.js";
import { change, clear, errorText, h, lineChart, mark, notice, setTheme, sparkline, storage, table, toast } from "./shared/bloom-ui.js";
import { connect } from "./api.js";
import { LANGS, getLang, setLang, t, when } from "./i18n.js";
import { dailyCloses, groupBy, intraday, quarterly, quoteOf, upcoming } from "./market.js";

const root = document.getElementById("app");
const state = { api: null, hello: null, ws: null, directory: null, watchlist: [] };
let leave = []; // clean-up for the screen on show
let visit = 0;

const PATHS = {
  market: "M3 17l5-6 4 4 8-10M15 5h5v5", functions: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  messages: "M4 5h16v11H10l-5 4v-4H4z", manage: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6", settings: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6", search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5", star: "M12 4l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6-5-2.9-5 2.9 1.2-5.6L4 9.8l5.6-.6z",
};
export const icon = (name) => h("svg", { class: "svg", viewBox: "0 0 24 24", "aria-hidden": "true" }, h("path", { d: PATHS[name] }));
const symbolOf = (key) => key.slice(key.indexOf(":") + 1);
const nameOf = (key) => state.directory.resolve(key)?.name ?? symbolOf(key);
const companyLink = (key) => `#/company/${encodeURIComponent(key)}`;
const fn = (id) => state.ws.functions.find((f) => f.id === id);
const canWrite = () => state.ws.user.role !== "reader";
const money = (i, v) => (i?.kind === "index" ? formatNumber(v, 2) : formatINR(v));
const fresh = (at, options) => { const s = freshness(at, options); return h("span", { class: `badge ${s}` }, t(FRESHNESS[s])); };

/* ------------------------------------------------------------- data helpers */

const view = (id, params = {}) => state.api.get(`/${id}/view?${new URLSearchParams({ limit: 2000, ...params })}`);
/** Explain in the panel itself when a function is missing, down or out of date. */
function problem(id, error, retry) {
  const title = fn(id)?.title ?? "";
  if (error.details?.reason === "not-connected") return h("div", { class: "empty" }, t("{title} is not connected, so this part is empty.", { title: t(title) }));
  return h("div", { class: "empty" }, notice(errorText(error), "error"), retry && h("button", { type: "button", onclick: retry }, t("Try again")));
}
/** A titled box that loads one function's data and keeps its own errors. draw(data) returns nodes. */
function panel(title, id, load, draw, { extra = null, level = "h2" } = {}) {
  const body = h("div", {}, h("div", { class: "empty" }, t("Loading…")));
  const box = h("section", { class: "panel", "aria-label": title }, h("header", {}, h(level, {}, title), extra), body);
  let run = 0;
  box.reload = async () => {
    const mine = ++run;
    try {
      const data = await load();
      if (mine !== run) return;
      clear(body, data.stale ? h("div", { class: "body", style: { "padding-bottom": "0" } }, notice(t("{title} is not responding. Showing what was saved on {when}.", { title: t(fn(id).title), when: when(data.savedAt) }), "warn")) : null, draw(data));
    } catch (e) {
      if (mine !== run) return;
      if (!(e instanceof BloomError)) console.error(e);
      clear(body, problem(id, e, box.reload));
    }
  };
  box.reload();
  return box;
}
/** Refresh when the function reports a change. Bursts of ticks become one refresh. */
function live(id, callback) {
  if (fn(id)?.state !== "online") return;
  let timer = null;
  const stop = state.api.stream(id, () => { timer ??= setTimeout(() => { timer = null; callback(); }, 800); });
  leave.push(() => { clearTimeout(timer); stop(); });
}
const every = (ms, callback) => { const i = setInterval(() => document.hidden || callback(), ms); leave.push(() => clearInterval(i)); };

async function savePreference(change) {
  try { await state.api.post("/preferences", change); } catch (e) { toast(errorText(e)); }
}
function toggleWatch(key) {
  const on = !state.watchlist.includes(key);
  state.watchlist = on ? [...state.watchlist, key] : state.watchlist.filter((k) => k !== key);
  if (state.api.static) storage.set("demo.watchlist", state.watchlist);
  savePreference({ watchlist: state.watchlist });
  return on;
}

/* --------------------------------------------------------------- market day */

const PHASE = { "pre-open": "Pre-open session", open: "Market open", "closing-auction": "Closing auction", "post-close": "Post-close session", closed: "Market closed", unannounced: "Special session today", unknown: "Market hours not known" };
const SHORT = { "pre-open": "Pre-open", open: "Trading", "closing-auction": "Closing auction", "post-close": "Post-close" };
const clock = (ms) => when(ms, "time");
function marketDay() {
  const box = h("section", { class: "panel day", "aria-label": t("Market") });
  const draw = () => {
    const now = Date.now(), s = marketStatus(now), today = istDate(now);
    const line = s.phase === "unannounced" ? t("{name}, times not announced", { name: t(s.reason.replace(", times not announced", "")) })
      : s.phase === "closed" ? [s.reason && t(s.reason), s.nextOpen && t("Opens {when}", { when: `${when(s.nextOpen, "weekday")}, ${clock(s.nextOpen)}` })].filter(Boolean).join(". ")
        : s.until ? t("Until {when}", { when: clock(s.until) }) : "";
    let session = null, date = today;
    try {
      session = sessionFor(today);
      if (!session.phases?.length || session.phases.at(-1).to <= now) { date = nextTradingDay(today); session = sessionFor(date); }
    } catch { session = null; }
    const parts = [];
    if (session?.phases?.length) {
      const P = session.phases, a = P[0].from, b = P.at(-1).to;
      P.forEach((p, i) => {
        if (i && p.from > P[i - 1].to) parts.push(h("span", { class: "gap", style: { flex: `${p.from - P[i - 1].to} 0 0` } }));
        parts.push(h("span", { class: `phase ${p.phase} ${p.from <= now && now < p.to ? "active" : ""}`, style: { flex: `${p.to - p.from} 0 0` } }, p.phase === "open" ? t("Trading") : null));
      });
      if (now >= a && now < b) parts.push(h("i", { style: { left: `${((now - a) / (b - a)) * 100}%` } }));
    }
    const fno = session?.phases?.length ? sessionFor(date, "fno").phases?.at(-1) : null;
    clear(box,
      h("div", { class: "state" }, h("h1", {}, t(PHASE[s.phase])), h("p", { class: "muted" }, line)),
      parts.length ? h("div", { class: "ribbon", "aria-hidden": "true" }, parts) : null,
      parts.length ? h("ul", { class: "hours" }, h("li", {}, h("b", {}, date === today ? t("Today, {date}", { date: when(now, "weekday") }) : t("Next session, {date}", { date: when(session.phases[0].from, "weekday") }))),
        session.phases.map((p) => h("li", {}, `${t(SHORT[p.phase])} `, h("b", { class: "num" }, `${clock(p.from)}–${clock(p.to)}`))), fno ? h("li", {}, t("F&O until {time}", { time: clock(fno.to) })) : null) : null);
  };
  draw();
  every(15000, draw);
  return box;
}

/* ------------------------------------------------------------------- quotes */

function quoteHead(instrument, q) {
  return h("div", { class: "stack", style: { gap: "6px" } },
    h("div", { class: "price" }, money(instrument, q.price)),
    h("div", { class: "row" }, q.percent === null ? null : change(q.change, `${formatNumber(Math.abs(q.change), 2)} (${formatPercent(Math.abs(q.percent), { plus: false })})`),
      fresh(q.at, { quality: q.quality, segment: "equity" }), h("span", { class: "small muted" }, `${when(q.at)} IST, ${q.source.name}`)));
}
function quoteBody(instrument, records) {
  const q = quoteOf(records);
  if (!q) return h("div", { class: "empty" }, t("No prices yet."));
  const day = intraday(records), closes = dailyCloses(records);
  const ranges = [["1 day", day], ["1 month", closes.slice(-22)], ["3 months", closes.slice(-64)], ["All", closes]].filter(([, p], i) => p.length > 1 && (i === 0 || i === 1 || p.length > [0, 0, 22, 64][i]));
  const spot = h("div");
  const buttons = ranges.map(([name]) => h("button", { type: "button", onclick: () => pick(name) }, t(name)));
  const pick = (name) => {
    const [found, points] = ranges.find(([n]) => n === name) ?? ranges[0];
    storage.set("range", found);
    buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(ranges[i][0] === found)));
    const daily = found !== "1 day";
    clear(spot, lineChart({ x: points.map((p) => p.at), series: [{ name: t("Price"), values: points.map((p) => p.price) }], label: `${instrument.name}, ${t(found)}`, format: (v) => money(instrument, v), formatX: (v) => when(v, daily ? "day" : "stamp"), formatTick: (v) => (daily ? when(v, "day").replace(/ \d{4}$/, "") : clock(v)) }));
  };
  if (ranges.length) pick(storage.get("range")); else clear(spot, h("div", { class: "empty" }, t("No prices yet.")));
  const fact = (name, value) => [h("div", {}, h("dt", {}, t(name)), h("dd", { class: "num" }, value))];
  return h("div", { class: "body stack" }, h("div", { class: "row", style: { "justify-content": "space-between", "align-items": "end" } }, quoteHead(instrument, q), h("div", { class: "seg" }, buttons)), spot,
    h("dl", { class: "facts" }, fact("Previous close", money(instrument, q.previousClose)), fact("Open", money(instrument, q.open)), fact("High", money(instrument, q.high)), fact("Low", money(instrument, q.low)), fact("Volume", formatNumber(q.volume))));
}
/** Prices for a list. Anything cut off by the page limit is fetched on its own. */
async function pricesFor(keys) {
  const first = await view("01", { limit: 5000 }), map = groupBy(first.records);
  const missing = first.more ? keys.filter((k) => !map.has(k)) : [];
  for (let i = 0; i < missing.length; i += 6) {
    const got = await Promise.all(missing.slice(i, i + 6).map((k) => view("01", { instrument: k, limit: 400 })));
    got.forEach((v, j) => map.set(missing[i + j], v.records));
  }
  return { ...first, map };
}

/* ------------------------------------------------------------------ screens */

const newsItem = (r, withCompany = true) => {
  const link = r.source.url && safeUrl(r.source.url);
  return h("li", {}, h("h3", {}, link ? h("a", { href: link, target: "_blank", rel: "noopener noreferrer" }, r.title) : r.title), r.body ? h("p", { class: "small" }, r.body) : null,
    h("p", { class: "small muted" }, withCompany ? [h("a", { href: companyLink(r.instrument) }, nameOf(r.instrument)), ", "] : null, `${r.source.name}, ${when(r.at)}`));
};
const eventItem = (r, withCompany = true) => h("li", { class: "date" }, h("b", {}, when(r.eventAt, "day").replace(/ \d{4}$/, "")), h("div", {}, h("h3", {}, r.title),
  h("p", { class: "small muted" }, withCompany ? [h("a", { href: companyLink(r.instrument) }, nameOf(r.instrument)), ", "] : null, r.kind, r.allDay || clock(Date.parse(r.eventAt)) === "00:00" ? null : `, ${clock(Date.parse(r.eventAt))}`), r.detail ? h("p", { class: "small" }, r.detail) : null));
const list = (rows, item, empty) => (rows.length ? h("ul", { class: "items" }, rows.map(item)) : h("div", { class: "empty" }, empty));
const mine = (rows) => { const set = new Set(state.watchlist), own = rows.filter((r) => set.has(r.instrument)); return own.length ? own : rows; };

function marketScreen() {
  let chosen = storage.get("chosen");
  if (!state.watchlist.includes(chosen)) chosen = state.watchlist[0] ?? null;
  const wide = matchMedia("(min-width: 980px)");
  const side = h("div");
  let detail = null;
  const showDetail = () => {
    if (!wide.matches || !chosen) { clear(side); detail = null; return; }
    const i = state.directory.resolve(chosen) ?? { key: chosen, name: symbolOf(chosen) };
    detail = panel(i.name, "01", () => view("01", { instrument: chosen, limit: 1000 }), (d) => quoteBody(i, d.records), { extra: h("a", { href: companyLink(chosen) }, t("Company")) });
    clear(side, detail);
  };
  const watch = panel(t("Watchlist"), "01", () => pricesFor(state.watchlist), ({ map }) => {
    if (!state.watchlist.length) return h("div", { class: "empty" }, t("Your watchlist is empty. Find a company above and add it."));
    return h("ul", { class: "watch" }, state.watchlist.map((key) => {
      const i = state.directory.resolve(key), records = map.get(key) ?? [], q = quoteOf(records), ticks = intraday(records);
      const a = h("a", { href: companyLink(key), "aria-current": wide.matches && key === chosen ? "true" : null, onclick: (e) => {
        if (!wide.matches || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault(); chosen = key; storage.set("chosen", key);
        for (const x of watch.querySelectorAll("a[aria-current]")) x.removeAttribute("aria-current");
        a.setAttribute("aria-current", "true"); showDetail();
      } }, h("span", { style: { "min-width": "0" } }, h("b", {}, symbolOf(key)), h("span", { class: "small muted" }, i?.name ?? "")),
      sparkline((ticks.length > 1 ? ticks : dailyCloses(records).slice(-22)).map((p) => p.price)),
      h("span", { class: "right" }, h("b", {}, q ? money(i, q.price) : "–"), h("span", { class: "small" }, q && q.percent !== null ? change(q.percent, formatPercent(Math.abs(q.percent), { plus: false })) : "–")));
      return h("li", {}, a);
    }));
  });
  const refit = () => { showDetail(); watch.reload(); };
  wide.addEventListener("change", refit); leave.push(() => wide.removeEventListener("change", refit));
  showDetail();
  const news = panel(t("Latest news"), "02", () => view("02", { limit: 200 }), (d) => list(mine(d.records).slice(0, 6), (r) => newsItem(r), t("No news yet.")));
  const events = panel(t("Coming up"), "17", () => view("17", { limit: 2000 }), (d) => list(mine(upcoming(d.records, Date.now())).slice(0, 6), (r) => eventItem(r), t("Nothing scheduled.")));
  live("01", () => { watch.reload(); detail?.reload(); }); live("02", news.reload); live("17", events.reload);
  every(60000, () => { watch.reload(); detail?.reload(); });
  return [marketDay(), h("div", { class: "split" }, watch, side), h("div", { class: "split even" }, news, events)];
}

function companyScreen(raw) {
  const i = state.directory.resolve(raw);
  if (!i) return [h("h1", {}, t("No company matches")), h("p", { class: "muted" }, raw)];
  const q = { instrument: i.key };
  const star = h("button", { type: "button" }), sync = () => { const on = state.watchlist.includes(i.key); clear(star, icon("star"), t(on ? "Remove from watchlist" : "Add to watchlist")); star.setAttribute("aria-pressed", String(on)); };
  star.addEventListener("click", () => { toggleWatch(i.key); sync(); }); sync();
  const price = panel(t("Price"), "01", () => view("01", { ...q, limit: 5000 }), (d) => quoteBody(i, d.records));
  const results = panel(t("Results"), "03", () => view("03", q), (d) => {
    const { basis, rows } = quarterly(d.records);
    return [table({ caption: `${i.name}, ${t("Results")}`, rows, empty: t("No results yet."), columns: [
      { label: t("Quarter"), cell: (r) => formatQuarter(r.period) }, { label: t("Revenue"), right: true, cell: (r) => formatINRCompact(r.revenue, { short: true, decimals: 0 }) },
      { label: t("Profit"), right: true, cell: (r) => formatINRCompact(r.profit, { short: true, decimals: 0 }) }, { label: t("Margin"), right: true, cell: (r) => formatPercent(r.margin, { plus: false, decimals: 1 }) },
      { label: t("Debt to equity"), right: true, cell: (r) => formatNumber(r.debtEquity, 2) }] }), rows.length ? h("p", { class: "small muted", style: { padding: "10px var(--pad)", "border-top": "1px solid var(--line)" } }, `${basis === "standalone" ? "Standalone" : "Consolidated"}. ${rows[0].source.name}`) : null];
  });
  const owners = panel(t("Shareholding"), "10", () => view("10", q), (d) => {
    const [a, b] = [...new Map(d.records.toSorted((x, y) => (x.period < y.period ? 1 : x.period > y.period ? -1 : Date.parse(y.at) - Date.parse(x.at))).toReversed().map((r) => [r.period, r])).values()].reverse();
    if (!a) return h("div", { class: "empty" }, t("No shareholding yet."));
    const parts = [["promoters", "Promoters", 1], ["fpi", "Foreign investors (FPI)", 2], ["dii", "Domestic institutions (DII)", 3], ["other", "Public and others", 4]];
    return h("div", { class: "body compare" }, h("p", { class: "small muted" }, `${formatQuarter(a.period)}, ${a.source.name}`), h("div", { class: "stacked", "aria-hidden": "true" }, parts.map(([k, , n]) => (a[k] ? h("span", { style: { flex: `${a[k]} 0 0`, background: `var(--series-${n})` } }) : null))),
      h("dl", { class: "key" }, parts.map(([k, name, n]) => h("div", {}, h("i", { style: { background: `var(--series-${n})` } }), h("dt", {}, t(name)), h("dd", { class: "right" }, h("b", {}, formatPercent(a[k], { plus: false }))), h("dd", { class: "right small muted", style: { "min-width": "56px" } }, b ? formatPercent(a[k] - b[k]).replace("%", "") : "")))), b ? h("p", { class: "small muted" }, `Last column: change in percentage points since ${formatQuarter(b.period)}`) : null);
  });
  const supply = panel(t("Supply chain"), "16", () => view("16", { limit: 5000 }), (d) => {
    const live = d.records.filter((r) => !r.ended), up = live.filter((r) => r.customer === i.key), down = live.filter((r) => r.instrument === i.key);
    if (!up.length && !down.length) return h("div", { class: "empty" }, t("No supply links yet."));
    const part = (title, rows, side) => rows.length ? h("div", { class: "stack", style: { gap: "6px" } }, h("h3", {}, t(title)), rows.map((r) => h("p", {}, h("a", { href: companyLink(r[side]) }, nameOf(r[side])), h("span", { class: "muted" }, `, ${r.product}`)))) : null;
    return h("div", { class: "body stack" }, part("Suppliers", up, "instrument"), part("Customers", down, "customer"));
  });
  const news = panel(t("News"), "02", () => view("02", { ...q, limit: 50 }), (d) => list(d.records.slice(0, 8), (r) => newsItem(r, false), t("No news yet.")));
  const events = panel(t("Company events"), "17", () => view("17", q), (d) => list(upcoming(d.records, Date.now()).slice(0, 8), (r) => eventItem(r, false), t("Nothing scheduled.")));
  const research = panel(t("Research"), "11", () => view("11", { ...q, limit: 50 }), (d) => list(d.records.slice(0, 6), (r) => h("li", {}, h("h3", {}, r.title), h("p", { class: "small" }, r.abstract), h("p", { class: "small muted" }, `${r.author}, ${r.source.name}, ${when(r.at, "day")}`)), t("No research yet.")));
  live("01", price.reload); every(60000, price.reload);
  return [h("div", { class: "row", style: { "justify-content": "space-between" } }, h("div", {}, h("h1", {}, i.name), h("p", { class: "muted" }, [...i.listings, i.sector, i.isin].filter(Boolean).join(", "))), h("div", { class: "row" }, star, h("a", { class: "button", href: `#/messages/${encodeURIComponent(i.key)}` }, icon("messages"), t("Discuss")))),
    price, h("div", { class: "split even" }, h("div", { class: "stack", style: { gap: "20px" } }, results, owners, supply), h("div", { class: "stack", style: { gap: "20px" } }, events, news, research))];
}

const STATES = { online: ["current", "Ready"], offline: ["stale", "Offline"], mismatch: ["stale", "Needs attention"], "not-connected": ["", "Not connected"] };
async function refreshWorkspace() {
  const ws = await state.api.get("/workspace");
  state.ws = ws; state.directory = createDirectory(ws.instruments);
  state.watchlist = (state.api.static ? storage.get("demo.watchlist") : null) ?? ws.preferences.watchlist ?? (ws.mode === "sample" ? ws.instruments.map((i) => i.key) : []);
}
async function functionsScreen() {
  await refreshWorkspace();
  const card = (f) => {
    const [kind, text] = STATES[f.state], inside = f.page && f.state === "online";
    const body = [h("div", { class: "row" }, h("h3", {}, t(f.title)), h("span", { class: `badge ${kind}` }, t(text))), h("p", { class: "small muted" }, f.description), h("span", { class: "small" }, inside ? null : h("a", { href: `https://github.com/Samapth-003/${f.repository}`, target: "_blank", rel: "noopener noreferrer" }, t("View on GitHub"), h("span", { class: "sr" }, `: ${f.title}`)))];
    return inside ? h("a", { class: "panel card", href: `#/f/${f.id}` }, body) : h("article", { class: "panel card" }, body);
  };
  const ready = state.ws.functions.filter((f) => f.state === "online"), rest = state.ws.functions.filter((f) => f.state !== "online");
  return [h("div", {}, h("h1", {}, t("Functions")), h("p", { class: "muted" }, "Each one also works alone, from its own repository.")), ready.length ? [h("h2", {}, t("Available now")), h("div", { class: "cards" }, ready.map(card))] : null,
    rest.length ? [h("h2", {}, t("Not connected")), h("div", { class: "cards" }, rest.map(card))] : null].flat();
}

function functionScreen(id) {
  const f = fn(id);
  if (!f?.page) return [h("h1", {}, f ? t(f.title) : "Not found"), h("p", { class: "notice warn" }, f ? t("{title} is not connected, so this part is empty.", { title: t(f.title) }) : "There is no such function."), h("p", {}, h("a", { href: "#/functions" }, t("All functions")))];
  const uses = f.kind === "analysis" ? f.inputs : [], about = h("div");
  const frame = h("iframe", { class: "frame", title: f.title, src: f.page, sandbox: "allow-scripts allow-downloads allow-forms allow-modals", referrerpolicy: "no-referrer" });
  let instrument = state.directory.resolve(storage.get("chosen"))?.key ?? state.watchlist[0] ?? state.directory.list[0]?.key ?? null, run = 0;
  const gather = async () => {
    const mine = ++run, input = {}, missing = [], stale = [];
    const ids = f.kind === "data" ? [id] : [...new Set(uses.map((u) => u.from).filter((x) => x !== "00"))], got = new Map();
    await Promise.all(ids.map(async (source) => {
      try {
        const all = await view(source, { limit: 5000 });
        if (all.more && instrument && fn(source).subject !== "country") {
          const own = await view(source, { instrument, limit: 5000 }), seen = new Set(all.records.map((r) => `${r.instrument} ${r.uid}`));
          all.records.push(...own.records.filter((r) => !seen.has(`${r.instrument} ${r.uid}`)));
        }
        if (all.stale) stale.push(source);
        got.set(source, all);
      } catch { missing.push(source); }
    }));
    if (mine !== run || !frame.contentWindow) return;
    if (f.kind === "data") { const d = got.get(id); if (d) Object.assign(input, { records: d.records, summary: d.summary }); }
    else for (const u of uses) { if (u.from === "00") input[u.name] = state.directory.list; else if (got.has(u.from)) input[u.name] = got.get(u.from).records; }
    const notes = [missing.length && `No data from ${missing.map((m) => fn(m)?.title ?? m).join(", ")}. Connect or restart it to fill this in.`, stale.length && `${stale.map((m) => fn(m)?.title ?? m).join(", ")} is not responding, so saved data is used.`].filter(Boolean);
    clear(about, notes.map((n) => notice(n, "warn")));
    // The frame has no origin of its own, so "*" is the only possible target. Only this frame receives it.
    frame.contentWindow.postMessage({ type: "bloom:input", input, context: { instrument, theme: document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"), lang: getLang(), mode: state.ws.mode, missing: uses.filter((u) => missing.includes(u.from)).map((u) => u.name) } }, "*");
  };
  const hear = (e) => {
    if (e.source !== frame.contentWindow) return;
    if (e.data?.type === "bloom:ready") gather();
    if (e.data?.type === "bloom:height" && Number.isFinite(e.data.height)) frame.style.height = `${Math.min(30000, Math.max(420, Math.ceil(e.data.height) + 4))}px`;
  };
  addEventListener("message", hear); leave.push(() => removeEventListener("message", hear));
  for (const s of f.kind === "data" ? [id] : new Set(uses.map((u) => u.from))) live(s, gather);
  const picker = state.directory.list.length && f.subject !== "country" ? h("label", { style: { width: "min(100%, 280px)" } }, t("Company"), finder((i) => { instrument = i.key; storage.set("chosen", i.key); gather(); }, { value: instrument ? nameOf(instrument) : "", keep: true })) : null;
  return [h("div", { class: "row", style: { "justify-content": "space-between", "align-items": "end" } }, h("div", {}, h("a", { href: "#/functions", class: "small" }, t("All functions")), h("h1", {}, t(f.title))), picker), about, frame];
}

function calendarScreen() {
  const now = Date.now(), today = istDate(now), rows = [];
  for (const [date, name] of Object.entries(HOLIDAYS)) if (date >= today && !SPECIAL_SESSIONS[date]) rows.push({ date, name, kind: t("Market closed") });
  for (const [date, s] of Object.entries(SPECIAL_SESSIONS)) if (date >= today) rows.push({ date, name: HOLIDAYS[date] ?? s.name, kind: s.times === null ? t("{name}, times not announced", { name: t(s.name) }) : t(s.name) });
  rows.sort((a, b) => (a.date < b.date ? -1 : 1));
  const noon = (d) => Date.parse(`${d}T12:00:00+05:30`);
  const events = panel(t("Company events"), "17", () => view("17", { limit: 5000 }), (d) => list(upcoming(d.records, now).slice(0, 40), (r) => eventItem(r), t("Nothing scheduled.")));
  live("17", events.reload);
  return [h("h1", {}, t("Calendar")), marketDay(), h("div", { class: "split even" }, h("section", { class: "panel" }, h("header", {}, h("h2", {}, t("Exchange holidays"))),
    table({ caption: t("Exchange holidays"), rows, empty: "The next list has not been added yet.", columns: [{ label: t("Date"), cell: (r) => when(noon(r.date), "day") }, { label: t("Day"), cell: (r) => when(noon(r.date), "dayname") }, { label: t("Holiday"), cell: (r) => [h("div", {}, t(r.name)), r.kind === t("Market closed") ? null : h("div", { class: "small muted" }, r.kind)] }] }),
    h("p", { class: "small muted", style: { padding: "12px var(--pad)", "border-top": "1px solid var(--line)" } }, `NSE and BSE, equity and F&O, to ${when(noon(CALENDAR_RANGE.to), "day")}. Checked 1 January 2027. Exchanges can change a date by circular.`)), events)];
}

function messagesScreen(raw) {
  const room = state.directory.resolve(raw ?? storage.get("room")) ?? state.directory.resolve(state.watchlist[0]) ?? state.directory.list[0];
  if (!room) return [h("h1", {}, t("Messages")), h("p", { class: "muted" }, "Add companies first. Each company has one room.")];
  storage.set("room", room.key);
  const rooms = [...new Set([room.key, ...state.watchlist])].slice(0, 60);
  const draft = `draft.${room.key}`, box = h("textarea", { rows: 1, maxlength: 1800, value: storage.get(draft, ""), oninput: () => storage.set(draft, box.value) });
  const talk = panel(room.name, "19", () => view("19", { instrument: room.key, limit: 200 }), (d) => h("ol", { style: { "list-style": "none", margin: 0, padding: "16px var(--pad)", display: "grid", gap: "18px" } }, d.records.length ? d.records.toReversed().map((m) => h("li", {}, h("p", { class: "small muted" }, h("b", { style: { color: "var(--ink)" } }, m.author), ` ${when(m.at)}`), h("p", { style: { "white-space": "pre-wrap" } }, m.text))) : h("li", { class: "muted" }, t("No messages in this room yet."))));
  const send = h("button", { class: "primary" }, t("Send"));
  const form = canWrite() ? h("form", { class: "composer", onsubmit: async (e) => {
    e.preventDefault();
    const text = box.value.trim();
    if (!text || send.disabled) return;
    send.disabled = true;
    try { await state.api.post("/messages", { instrument: room.key, text }); if (box.value.trim() === text) { box.value = ""; storage.remove(draft); } await talk.reload(); } catch (err) { toast(errorText(err)); } finally { send.disabled = false; box.focus(); }
  } }, h("label", {}, h("span", { class: "sr" }, t("Write a message")), box), send) : h("p", { class: "body muted small" }, t("Your account can read messages but not post."));
  box.placeholder = t("Write a message");
  box.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); } });
  talk.append(form);
  live("19", talk.reload); every(20000, talk.reload);
  return [h("h1", {}, t("Messages")), h("div", { class: "split room" }, h("nav", { class: "panel rooms", "aria-label": t("Choose a room") }, rooms.map((k) => h("a", { href: `#/messages/${encodeURIComponent(k)}`, "aria-current": k === room.key ? "page" : null }, nameOf(k)))), talk)];
}

function settingsScreen() {
  const u = state.ws.user, lang = h("select", {}, Object.entries(LANGS).map(([k, v]) => h("option", { value: k }, v))), theme = h("select", {}, [["auto", "Same as device"], ["light", "Light"], ["dark", "Dark"]].map(([k, v]) => h("option", { value: k }, t(v))));
  lang.value = getLang(); theme.value = storage.get("theme") ?? "auto";
  lang.addEventListener("change", () => { setLang(lang.value); savePreference({ lang: lang.value }); shell(); show(); });
  theme.addEventListener("change", () => { setTheme(theme.value); savePreference({ theme: theme.value }); });
  const error = h("p", { role: "alert", class: "notice error", hidden: true });
  const form = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault(); error.hidden = true;
    const { current, password } = Object.fromEntries(new FormData(form));
    try { await state.api.post("/password", { current, password }); form.reset(); toast(t("Password changed. Other devices are signed out.")); } catch (x) { error.textContent = errorText(x); error.hidden = false; }
  } }, h("h3", {}, t("Change password")), h("label", {}, t("Current password"), h("input", { type: "password", name: "current", required: true, autocomplete: "current-password" })), h("label", {}, t("New password"), h("input", { type: "password", name: "password", required: true, minlength: 10, autocomplete: "new-password" })), error, h("div", {}, h("button", {}, t("Change password"))));
  return [h("h1", {}, t("Settings")), h("div", { class: "split even" }, h("section", { class: "panel" }, h("header", {}, h("h2", {}, t("Display"))), h("div", { class: "body stack" }, h("label", {}, t("Language"), lang), h("label", {}, t("Appearance"), theme))),
    state.api.static ? h("section", { class: "panel" }, h("header", {}, h("h2", {}, t("Account"))), h("div", { class: "body" }, "This is the online sample. Run Bloom on your computer for accounts, your own companies and your own data."))
      : h("section", { class: "panel" }, h("header", {}, h("h2", {}, t("Account")), h("span", { class: "muted" }, `${u.name}, ${u.role}`)), h("div", { class: "body stack" }, form, h("hr", { style: { border: 0, "border-top": "1px solid var(--line)", width: "100%" } }), h("div", {}, h("button", { type: "button", onclick: async () => { try { await state.api.post("/logout"); } catch { /* already signed out */ } location.hash = ""; signedOut(); } }, t("Sign out"))))))];
}

/* --------------------------------------------------------- shell, navigation */

/** Company search box. keep: show the choice and stay open for another. */
function finder(onPick, { value = "", keep = false } = {}) {
  const id = `o${Math.random().toString(36).slice(2)}`, options = h("ul", { class: "options", role: "listbox", id, hidden: true, "aria-label": t("Find a company") });
  let items = [], at = -1, chosen = value;
  const input = h("input", { type: "text", role: "combobox", "aria-expanded": "false", "aria-controls": id, "aria-autocomplete": "list", "aria-label": keep ? null : t("Find a company"), placeholder: t("Find a company"), autocomplete: "off", spellcheck: "false", enterkeyhint: "go", value });
  const close = () => { options.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); at = -1; };
  const pick = (i) => { chosen = i.name; input.value = keep ? i.name : ""; close(); onPick(i); };
  const paint = () => { [...options.children].forEach((li, n) => li.setAttribute("aria-selected", String(n === at))); if (at >= 0) { input.setAttribute("aria-activedescendant", `${id}-${at}`); options.children[at]?.scrollIntoView({ block: "nearest" }); } };
  const open = () => {
    items = state.directory.search(input.value === chosen ? "" : input.value, 12); at = input.value && items.length && input.value !== chosen ? 0 : -1;
    clear(options, items.length ? items.map((i, n) => h("li", { role: "option", id: `${id}-${n}`, onpointerdown: (e) => e.preventDefault(), onclick: () => pick(i) }, h("span", {}, i.name), h("span", { class: "small muted" }, symbolOf(i.key)))) : h("li", { class: "none" }, t("No company matches")));
    options.hidden = false; input.setAttribute("aria-expanded", "true"); paint();
  };
  input.addEventListener("input", open);
  input.addEventListener("focus", () => { input.select(); open(); });
  input.addEventListener("click", () => options.hidden && open());
  input.addEventListener("blur", () => { close(); input.value = keep ? chosen : ""; });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (options.hidden) open(); else if (items.length) { at = (at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length; paint(); } }
    else if (e.key === "Enter" && !options.hidden && items[at]) { e.preventDefault(); pick(items[at]); input.blur(); }
    else if (e.key === "Escape") { close(); }
  });
  return h("div", { class: "finder" }, icon("search"), input, options);
}

let main;
function shell() {
  const tabs = [["market", "Market", "#/"], ["functions", "Functions", "#/functions"], ["calendar", "Calendar", "#/calendar"], ["messages", "Messages", "#/messages"], canWrite() && !state.api.static && ["manage", "Manage", "#/manage"], ["settings", "Settings", "#/settings"]].filter(Boolean);
  main = h("main", { class: "view", id: "main", tabindex: "-1" });
  clear(root, h("a", { class: "skip", href: "#main", onclick: (e) => { e.preventDefault(); main.focus(); } }, t("Skip to content")),
    h("div", { class: "shell" }, h("header", { class: "top" }, h("a", { class: "brand", href: "#/", "aria-label": "Bloom" }, mark(), h("span", {}, "Bloom")), finder((i) => { location.hash = companyLink(i.key); }), state.ws.mode === "sample" ? h("span", { class: "badge sample push" }, t("Sample data")) : null),
      h("nav", { class: "nav", "aria-label": t("Main menu") }, tabs.map(([name, label, href]) => h("a", { href, "data-tab": name }, icon(name), h("span", {}, t(label)))), h("p", { class: "foot" }, "Information only. Bloom does not give investment advice or place trades.")), main));
}
const ROUTES = [
  [/^\/?$/, "market", "Market", marketScreen], [/^\/company\/(.+)$/, "market", "Company", companyScreen], [/^\/functions$/, "functions", "Functions", functionsScreen], [/^\/f\/(\d\d)$/, "functions", "Functions", functionScreen],
  [/^\/calendar$/, "calendar", "Calendar", calendarScreen], [/^\/messages(?:\/(.+))?$/, "messages", "Messages", messagesScreen], [/^\/settings$/, "settings", "Settings", settingsScreen],
  [/^\/manage$/, "manage", "Manage", async () => (await import("./manage.js")).manageScreen({ state, refreshWorkspace, t, when, icon, canWrite })],
];
async function show() {
  const turn = ++visit, path = location.hash.slice(1);
  leave.forEach((f) => f()); leave = [];
  const [match, route] = ROUTES.map((r) => [r[0].exec(path), r]).find(([m]) => m) ?? [[""], ROUTES[0]];
  for (const a of root.querySelectorAll("[data-tab]")) a.dataset.tab === route[1] ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  let arg;
  try { arg = match[1] && decodeURIComponent(match[1]); } catch { arg = ""; }
  document.title = `${t(route[2])} · Bloom`;
  try {
    const out = await route[3](arg);
    if (turn !== visit) return;
    clear(main, out);
  } catch (e) {
    if (turn !== visit) return;
    if (!(e instanceof BloomError)) console.error(e);
    clear(main, notice(errorText(e), "error"), h("div", {}, h("button", { type: "button", onclick: show }, t("Try again"))));
  }
}
function signScreen(setupCode = null) {
  leave.forEach((f) => f()); leave = []; visit++; state.ws = null;
  const error = h("p", { role: "alert", class: "notice error", hidden: true }), button = h("button", { class: "primary" }, setupCode ? "Create account" : t("Sign in"));
  const needs = !setupCode && state.hello.needsSetup;
  const form = h("form", { class: "panel stack", onsubmit: async (e) => {
    e.preventDefault(); error.hidden = true; button.disabled = true;
    const { name, password } = Object.fromEntries(new FormData(form));
    try { await state.api.post(setupCode ? "/setup" : "/login", setupCode ? { code: setupCode, name, password } : { name, password, cookie: true }); state.hello.needsSetup = false; if (setupCode) history.replaceState(null, "", "#/manage"); await enter(); }
    catch (x) { error.textContent = errorText(x); error.hidden = false; } finally { button.disabled = false; }
  } }, h("span", { class: "brand" }, mark(), "Bloom"), h("h1", {}, setupCode ? "Create your account" : t("Sign in")), setupCode ? h("p", { class: "muted" }, "This first account manages Bloom. You can add other people later.") : null,
  needs ? notice("Bloom has no account yet. Open the setup link shown in the window where you started it.", "warn") : [h("label", {}, t("Name"), h("input", { name: "name", required: true, autocomplete: "username", autocapitalize: "none", spellcheck: "false", minlength: 2, maxlength: 40 })), h("label", {}, t("Password"), h("input", { name: "password", type: "password", required: true, minlength: setupCode ? 10 : 1, autocomplete: setupCode ? "new-password" : "current-password" })), setupCode ? h("p", { class: "small muted" }, "Use 10 characters or more.") : null, error, button]);
  document.title = "Bloom"; clear(root, h("main", { class: "sign" }, form));
}
const signedOut = () => signScreen();
async function enter() {
  await refreshWorkspace();
  const p = state.ws.preferences;
  if (p.theme) setTheme(p.theme); if (p.lang && p.lang !== getLang()) setLang(p.lang);
  shell(); await show();
}
async function start() {
  setTheme(storage.get("theme"), false);
  try {
    Object.assign(state, await connect());
    const setup = /^#\/setup\/([A-Za-z0-9_-]+)$/.exec(location.hash);
    if (setup && state.hello.needsSetup) signScreen(setup[1]);
    else if (!state.hello.signedIn) signScreen();
    else await enter();
  } catch (e) {
    if (!(e instanceof BloomError)) console.error(e);
    clear(root, h("main", { class: "sign" }, h("div", { class: "stack" }, notice(errorText(e), "error"), h("button", { type: "button", onclick: start }, t("Try again")))));
  }
}
addEventListener("hashchange", () => { if (state.ws) { show().then(() => { scrollTo(0, 0); main.focus({ preventScroll: true }); }); } });
addEventListener("bloom:signed-out", () => { if (state.ws) signedOut(); });
addEventListener("keydown", (e) => { if (e.key === "/" && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) { const i = root.querySelector(".top input"); if (i) { e.preventDefault(); i.focus(); } } });
if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});
start();
