/** Sample workspace that runs in the browser with no server. Every company and number here is invented. */
import { BloomError, fromIST, previousTradingDay, round, toIST } from "./shared/bloom-core.js";

function random(seed) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const KEYS = ["TRIVA", "NAVRA", "VEDIN", "KOSHI", "ARVEX", "MEYRA", "MARKET"].map((s) => "SAMPLE:" + s);
const START = [1424.4, 853.1, 524.35, 2198.7, 670.4, 392.2, 24180];
const LAST = "2026-12-31";
const tick = (v) => round(Math.round(v / 0.05) * 0.05, 2);

export function build() {
  const base = (uid, instrument, at, source) => ({ uid, instrument, at, source: { name: source }, quality: "sample" });
  const quotes = [], days = [];
  for (let d = LAST; days.length < 120; d = previousTradingDay(d)) days.unshift(d);
  KEYS.forEach((key, k) => {
    const rnd = random(100 + k), move = (size) => (rnd() + rnd() + rnd() - 1.5) * size;
    let close = START[k] * (0.9 + 0.06 * rnd());
    days.slice(0, -1).forEach((day) => {
      const before = tick(close); close = tick(close * (1 + move(0.022) + 0.0006));
      quotes.push({ ...base(`d-${day}`, key, `${day}T15:30:00+05:30`, "Sample end of day"), span: "day", price: close, previousClose: before, volume: Math.round(4e5 + rnd() * 9e5), open: before, high: tick(Math.max(before, close) * (1 + rnd() * 0.006)), low: tick(Math.min(before, close) * (1 - rnd() * 0.006)) });
    });
    const previousClose = close;
    for (let m = 0; m <= 375; m += 5) {
      const t = fromIST(LAST, "09:15") + m * 60000;
      if (m) close = tick(close * (1 + move(0.0035)));
      quotes.push({ ...base(`t-${m}`, key, toIST(t), "Sample tape"), span: "tick", price: close, previousClose, volume: Math.round(2000 + rnd() * 22000) });
    }
  });
  const news = [
    [0, "2026-12-31T14:42:00+05:30", "Triva opens a second chip design centre in Hyderabad", "Technology", "The new team will work on monitoring systems for energy and transport customers."],
    [1, "2026-12-31T12:10:00+05:30", "Navra begins an energy storage pilot in Rajasthan", "Energy", "Engineers will compare grid demand at different times of day for six months."],
    [2, "2026-12-31T10:25:00+05:30", "Vedin widens small business lending to 40 more districts", "Banking", "The lender will use local partners and plans to report progress each quarter."],
    [3, "2026-12-30T16:05:00+05:30", "Koshi starts deliveries of its electric delivery van", "Industry", "The first vehicles go to logistics operators in Pune and Chennai."],
    [4, "2026-12-30T11:30:00+05:30", "Arvex signs a five-year supply agreement for solar glass", "Industry", "Shipments begin in the first quarter of the next financial year."],
    [5, "2026-12-29T13:15:00+05:30", "Meyra completes fibre links across three northern states", "Technology", "The network now reaches 1,200 additional villages."],
  ].map(([k, at, title, category, body], i) => ({ ...base(`n-${i}`, KEYS[k], at, "Sample Newswire"), title, category, body, country: "IN" }));
  const events = [
    [0, "2027-01-14T16:00:00+05:30", "Results", "Third quarter results", "Board meets to approve results for October to December 2026."],
    [2, "2027-01-19T15:00:00+05:30", "Results", "Third quarter results", "Results followed by a call with analysts."],
    [1, "2027-01-21T11:30:00+05:30", "EGM", "Extraordinary general meeting", "Shareholders vote on a new subsidiary."],
    [3, "2027-01-28T00:00:00+05:30", "Dividend", "Interim dividend of ₹8 a share", "Ex-date and record date."],
    [5, "2027-02-04T16:30:00+05:30", "Results", "Third quarter results", "Board meets after market hours."],
  ].map(([k, eventAt, kind, title, detail], i) => ({ ...base(`e-${i}`, KEYS[k], "2026-12-28T18:00:00+05:30", "Sample company notice"), eventAt, kind, title, detail }));
  const results = [], ownership = [];
  const quarters = [["FY2026-Q3", "2026-01-30"], ["FY2026-Q4", "2026-05-08"], ["FY2027-Q1", "2026-07-30"], ["FY2027-Q2", "2026-10-30"]];
  KEYS.slice(0, 6).forEach((key, k) => quarters.forEach(([period, day], q) => {
    const revenue = (3100 + k * 740) * (1 + q * 0.028) * 1e7, at = `${day}T17:30:00+05:30`;
    results.push({ ...base(`r-${period}`, key, at, "Sample quarterly statement"), period, basis: "consolidated", revenue: round(revenue, 0), profit: round(revenue * (0.11 + k * 0.008 + q * 0.002), 0), ...(q % 2 ? { debt: (900 + k * 140) * 1e7, equity: (3200 + k * 260 + q * 90) * 1e7 } : {}) });
    const fpi = round(15 + k * 1.3 + q * 0.3, 2), dii = round(18 - k * 0.7 + q * 0.2, 2), promoters = 48 - k * 2;
    ownership.push({ ...base(`o-${period}`, key, at, "Sample shareholding statement"), period, fpi, dii, promoters, other: round(100 - fpi - dii - promoters, 2) });
  }));
  const research = [[0, "Riya Das", "Engineering capacity and product mix", "A look at hiring, order timelines and where the published figures leave gaps.", ["Technology", "Capacity"]], [1, "Vikram Rao", "How the storage pilot will be measured", "Method notes on comparing demand across seasons.", ["Energy"]], [3, "Anika Sen", "Reading delivery numbers in the van market", "Explains registrations, dispatches and why they differ.", ["Automotive"]]]
    .map(([k, author, title, abstract, tags], i) => ({ ...base(`p-${i}`, KEYS[k], `2026-12-2${8 - i}T15:30:00+05:30`, "Sample Research Desk"), author, title, abstract, tags }));
  const supply = [[4, 1, "Solar glass"], [0, 3, "Vehicle control units"], [0, 1, "Grid sensors"], [5, 2, "Branch connectivity"], [1, 4, "Industrial power"]]
    .map(([s, c, product], i) => ({ ...base(`s-${i}`, KEYS[s], "2026-12-18T15:30:00+05:30", "Sample supplier statement"), customer: KEYS[c], product }));
  const messages = [[0, "dev", "Has the latest Triva notice been checked against last quarter?", "11:30"], [0, "anika", "Yes. The dates match and the quarterly figures are ready to review.", "11:42"], [1, "riya", "Navra's storage pilot runs for six months, so expect the first numbers in July.", "12:25"]]
    .map(([k, author, text, time], i) => ({ ...base(`m-${i}`, KEYS[k], `2026-12-31T${time}:00+05:30`, "Team"), author, text }));
  return { "01": quotes, "02": news, "03": results, "10": ownership, "11": research, "16": supply, "17": events, "19": messages };
}

export async function createDemo(load) {
  const [catalog, instruments] = await Promise.all([load("catalog.json"), load("shared/sample-instruments.json")]);
  const data = build(), listeners = new Map();
  let preferences = {};
  const sorted = (rows) => rows.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const id of Object.keys(data)) data[id] = sorted(data[id]);
  const about = { api: 2, version: "2.0.0", mode: "sample" };
  return {
    static: true,
    async get(path) {
      const url = new URL(path, "http://demo/"), [, id, what] = /^\/(\d\d)\/(\w+)$/.exec(url.pathname) ?? [];
      if (url.pathname === "/workspace") return {
        ...about, user: { name: "guest", role: "editor" }, preferences,
        instruments: instruments.map((i) => ({ isin: null, sector: null, listings: [i.key], aliases: [], sample: true, ...i })),
        functions: catalog.map((c) => ({ ...c, page: null, state: data[c.id] ? "online" : "not-connected" })),
      };
      if (url.pathname === "/pages") {
        // Each function is published beside this page under its repository's name. Only the ones that answer are offered.
        const found = await Promise.all(catalog.map(async (c) => {
          const page = new URL(`../${c.repository}/`, document.baseURI).href;
          try { const r = await fetch(`${page}bloom.json`, { signal: AbortSignal.timeout(6000) }); return r.ok && (await r.json()).id === c.id ? [c.id, page] : null; } catch { return null; }
        }));
        return Object.fromEntries(found.filter(Boolean));
      }
      if (what === "view" && data[id]) {
        const key = url.searchParams.get("instrument"), limit = Number(url.searchParams.get("limit") ?? 2000);
        const rows = data[id].filter((r) => !key || r.instrument === key);
        return { ...about, id, total: rows.length, offset: 0, limit, more: rows.length > limit, collectedAt: null, records: rows.slice(0, limit), summary: {}, stale: false };
      }
      throw new BloomError("UNAVAILABLE", "This function is not part of the online sample", { reason: "not-connected" });
    },
    async post(path, body) {
      if (path === "/preferences") return (preferences = { ...preferences, ...body });
      if (path === "/messages") {
        const text = String(body.text ?? "").trim();
        if (!text) throw new BloomError("INVALID_INPUT", "Write a message first");
        const record = { uid: crypto.randomUUID?.() ?? String(Math.random()).slice(2), instrument: body.instrument, at: new Date().toISOString(), source: { name: "Team" }, quality: "sample", author: "guest", text };
        data["19"] = [record, ...data["19"]];
        listeners.get("19")?.();
        return record;
      }
      throw new BloomError("FORBIDDEN", "The online sample cannot be changed. Run Bloom on your computer to do this");
    },
    stream(id, callback) { listeners.set(id, callback); return () => listeners.delete(id); },
  };
}
