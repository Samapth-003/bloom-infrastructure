/** Opens the real dashboard in Chromium, or in Safari's engine with ENGINE=webkit, at phone, tablet and desktop sizes. Needs the playwright package. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGateway } from "../gateway/app.js";
import { openStore } from "../gateway/store.js";
import { createApp, createService, listen, staticFiles } from "../docs/shared/bloom-service.js";
import { defineRecord, f } from "../docs/shared/bloom-core.js";
import { build } from "../docs/demo.js";

const from = process.env.PLAYWRIGHT_ROOT ? process.env.PLAYWRIGHT_ROOT + "/" : import.meta.url;
const engine = createRequire(from)("playwright")[process.env.ENGINE ?? "chromium"];
const DOCS = join(import.meta.dirname, "..", "docs"), KEY = "k".repeat(40), PW = "browser-test-1", OUT = process.env.SHOTS;
const closers = [], data = build();
const any = { text: f.text(5000), number: f.number(), instrument: f.instrument() };
const o = (r) => f.optional(r);
const shapes = {
  "01": { price: f.positive(), previousClose: o(any.number), volume: o(any.number), span: o(any.text), open: o(any.number), high: o(any.number), low: o(any.number) },
  "02": { title: any.text, body: any.text, category: any.text, country: any.text }, "17": { eventAt: f.time(), kind: any.text, title: any.text, detail: any.text }, "19": { author: any.text, text: any.text },
};
async function functionService(id, extra, rules, options = {}) {
  const s = await createService({ manifest: { api: 2, id, name: "Bloom test", title: extra.title, description: "Test", repository: "bloom-test", version: "2.0.0", phase: 1, kind: "data", ...extra }, rules, key: KEY, ...options });
  closers.push(() => { s.server.closeAllConnections(); return s.stop(); });
  return `http://127.0.0.1:${await listen(s.server, 0)}`;
}
const store = await openStore(":memory:", "sample"), gateway = createGateway({ store, setupCode: "abc", log: console.error });
store.instruments.put(JSON.parse(readFileSync(join(DOCS, "shared/sample-instruments.json"))));
const base = `http://127.0.0.1:${await listen(gateway.server, 0)}/`;
for (const [id, title] of [["01", "Market data"], ["02", "News"], ["17", "Corporate events"], ["19", "Team messages"]])
  await gateway.connect({ key: KEY, url: await functionService(id, { title }, { record: defineRecord(shapes[id]), summarize: () => ({}) }, { sample: data[id] }) });
const root = mkdtempSync(join(tmpdir(), "bloom-page-"));
mkdirSync(join(root, "src")); cpSync(join(DOCS, "shared"), join(root, "shared"), { recursive: true });
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>t</title><link rel=stylesheet href=shared/bloom-ui.css><script type=module src=src/page.js></script>`);
writeFileSync(join(root, "src/page.js"), `import { connectFrame, h, storage } from "../shared/bloom-ui.js"; const p = h("p", { id: "out" }, "waiting"); document.body.append(p, h("div", { style: { height: "700px" } }));
let parentSeen = "blocked"; try { parentSeen = parent.document.title; } catch {} const visits = storage.get("visits", 0) + 1; storage.set("visits", visits);
connectFrame(({ input, context }) => { p.textContent = [input.quotes?.length, input.companies.length, context.instrument, context.missing.join(), parentSeen, visits].join("|"); });`);
await gateway.connect({ key: KEY, url: await functionService("04", { title: "Technical analysis", kind: "analysis", page: "index.html", inputs: [{ name: "quotes", from: "01" }, { name: "companies", from: "00" }, { name: "statements", from: "03" }] }, { run: () => ({ summary: {}, records: [] }) }, { root }) });
const site = createApp([["GET", "/*", staticFiles(DOCS, () => true)]]), hosted = `http://127.0.0.1:${await listen(site, 0)}/`;
const browser = await engine.launch();
closers.push(() => browser.close(), () => { site.closeAllConnections(); site.close(); gateway.server.closeAllConnections(); gateway.server.close(); store.close(); rmSync(root, { recursive: true }); });

const faults = [];
async function open(options) {
  const context = await browser.newContext(options), page = await context.newPage();
  // WebKit reports a chart that is drawn one frame later as an error; nothing is lost
  page.on("pageerror", (e) => { if (!/^ResizeObserver loop completed/.test(e.message)) faults.push(`${page.url()} ${e.message}`); });
  page.on("console", (m) => { if (m.type() === "error" && !/status of (4|503)|ERR_CONNECTION|Connection refused|ResizeObserver loop completed/.test(m.text())) faults.push(`${page.url()} ${m.text()}`); });
  return { context, page };
}
const settle = (page) => page.waitForFunction(() => document.querySelector("main h1, main h2") && !/Loading…|लोड हो/.test(document.querySelector("main").innerText));
async function layout(page, name) {
  const r = await page.evaluate(() => {
    const wide = document.documentElement.scrollWidth - innerWidth;
    const small = [...document.querySelectorAll("button, input:not([type=checkbox]), select, textarea, .nav a, .watch a")].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => e.outerHTML.slice(0, 90));
    const unnamed = [...document.querySelectorAll("button, a, input, select, textarea, iframe")].filter((e) => e.offsetParent && !(e.innerText?.trim() || e.ariaLabel || e.title || e.labels?.length)).map((e) => e.outerHTML.slice(0, 90));
    const escaped = [...document.querySelectorAll("main .panel *")].filter((e) => e.offsetParent && !e.closest(".table-box, svg, .options, .sr") && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.outerHTML.slice(0, 90));
    return { wide, small, unnamed, escaped };
  });
  assert.deepEqual(r, { wide: 0, small: [], unnamed: [], escaped: [] }, name);
}
const SIZES = { phone: [390, 844], small: [320, 640], sideways: [568, 280], wideSideways: [844, 390], tablet: [768, 1024], laptop: [1100, 720], desktop: [1440, 900] };
const ROUTES = ["#/", "#/company/SAMPLE%3ATRIVA", "#/functions", "#/calendar", "#/messages", "#/settings"];
try {
  // The hosted sample at every size, in both languages and themes
  await Promise.all(Object.entries(SIZES).map(async ([name, [width, height]], n) => {
    const { context, page } = await open({ viewport: { width, height }, colorScheme: n % 2 ? "dark" : "light", hasTouch: width < 900, serviceWorkers: "block" });
    if (n % 2) await page.addInitScript(() => localStorage.setItem("bloom.lang", '"hi"'));
    for (const route of ROUTES) {
      await page.goto(hosted + route); await settle(page); await layout(page, `${name} ${route}`);
      if (OUT) await page.screenshot({ path: join(OUT, `${name}${route.replace(/\W+/g, "-")}.png`) });
    }
    await context.close();
  }));
  console.log("ok  7 screen sizes, 6 screens each, English and Hindi, light and dark");

  const { context, page } = await open({ viewport: { width: 1280, height: 860 } });
  page.setDefaultTimeout(8000);
  await page.goto(base + "#/setup/abc");
  await page.getByLabel("Name").fill("sam"); await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click(); assert.equal(store.users.count(), 0);
  await page.getByLabel("Password").fill(PW); await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("heading", { name: "Manage", level: 1 }).waitFor(); await settle(page); await layout(page, "manage");
  if (OUT) await page.screenshot({ path: join(OUT, "manage.png"), fullPage: true });
  await page.locator("form", { hasText: "Type" }).getByLabel("Symbol").fill("sample:newco"); await page.locator("form", { hasText: "Type" }).getByLabel("Name").fill("New Co <b>x</b>");
  await page.getByRole("button", { name: "Add company" }).click(); await page.getByText("8 companies in the list").waitFor();
  const person = page.locator("form", { hasText: "Save person" }); await person.getByLabel("Name").fill("rita"); await person.getByLabel("Password").fill(PW); await person.getByRole("button").click(); await page.getByRole("rowheader", { name: "rita" }).waitFor();
  await page.getByRole("button", { name: "Remove", exact: true }).last().click(); await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click(); assert.equal(store.users.count(), 2);
  console.log("ok  first account, company, team member, cancel");

  await page.keyboard.press("Escape"); await page.locator("h1").click(); await page.keyboard.press("/"); await page.keyboard.type("new"); await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "New Co <b>x</b>", level: 1 }).waitFor(); await settle(page); await page.getByText("Company results is not connected").waitFor();
  await page.getByRole("button", { name: "Remove from watchlist" }).click(); await page.getByRole("button", { name: "Add to watchlist" }).click(); await page.getByRole("button", { name: "Remove from watchlist" }).waitFor();
  await page.goto(base + "#/"); await settle(page); assert.ok((await page.locator(".watch").innerText()).includes("NEWCO"));
  console.log("ok  keyboard search, text is never treated as HTML, watchlist");

  await page.goto(base + "#/company/SAMPLE%3ATRIVA"); await settle(page);
  const before = await page.locator(".price").innerText();
  const chart = page.locator(".chart svg"); await chart.focus(); await page.keyboard.press("ArrowLeft"); await page.locator(".tip").waitFor(); await page.getByText("Show as a table").click(); await page.locator(".chart table").waitFor();
  const token = store.sessions.create("sam").token;
  const post = await fetch(base + "api/v2/01/ingest", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify([{ uid: "new", instrument: "SAMPLE:TRIVA", at: "2026-12-31T15:35:00+05:30", source: { name: "T" }, quality: "sample", price: 9999 }]) });
  assert.equal(post.status, 200); await page.waitForFunction((old) => document.querySelector(".price").innerText !== old, before); assert.match(await page.locator(".price").innerText(), /9,999/);
  console.log("ok  chart by keyboard, table view, price updates by itself");

  await page.goto(base + "#/messages/SAMPLE%3ATRIVA"); await settle(page); await page.getByLabel("Write a message").fill("Draft kept"); await page.goto(base + "#/calendar"); await settle(page); await page.goto(base + "#/messages/SAMPLE%3ATRIVA"); await settle(page);
  assert.equal(await page.getByLabel("Write a message").inputValue(), "Draft kept"); await page.getByRole("button", { name: "Send" }).click(); await page.locator("main li", { hasText: "Draft kept" }).waitFor(); assert.equal(await page.getByLabel("Write a message").inputValue(), "");
  await page.goto(base + "#/functions"); await settle(page); await page.getByRole("link", { name: /Technical analysis/ }).first().click();
  const frame = page.frameLocator("iframe"); await frame.locator("#out", { hasText: "|" }).waitFor();
  assert.match(await frame.locator("#out").innerText(), /^\d{3,}\|8\|SAMPLE:\w+\|statements\|blocked\|1$/); await page.waitForFunction(() => document.querySelector("iframe").offsetHeight > 650); await layout(page, "frame");
  await page.goto(base + "#/functions"); await settle(page); await page.goto(base + "#/f/04"); await frame.locator("#out", { hasText: "blocked|2" }).waitFor();
  assert.ok(await page.evaluate(() => Object.keys(localStorage).includes("bloom.kept/sample/sam/04/visits")));
  assert.deepEqual(await page.evaluate(async () => { const { shelf } = await import("./frame.js"); return [shelf("sample", "rita", "04").all(), shelf("live", "sam", "04").all(), shelf("sample", "sam", "04").put("../x", "1")]; }), [{}, {}, false]);
  console.log("ok  messages and drafts, function page runs isolated with its data and keeps what it saves for one person");

  // A browser allows about six connections to one address, so open tabs must share
  const tabs = []; for (let i = 0; i < 8; i++) { const tab = await context.newPage(); tabs.push(tab); await tab.goto(base + "#/company/SAMPLE%3ATRIVA"); await tab.locator(".price").waitFor({ timeout: 15000 }); }
  const change = (uid, at, price) => fetch(base + "api/v2/01/ingest", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify([{ uid, instrument: "SAMPLE:TRIVA", at, source: { name: "T" }, quality: "sample", price }]) });
  await page.waitForTimeout(500); await change("tabs", "2026-12-31T15:36:00+05:30", 7777); await tabs[7].locator(".price", { hasText: "7,777" }).waitFor();
  await page.goto("about:blank"); await tabs[7].waitForTimeout(800); await change("tabs2", "2026-12-31T15:37:00+05:30", 6666); await tabs[7].locator(".price", { hasText: "6,666" }).waitFor();
  for (const tab of tabs) await tab.close();
  console.log("ok  nine tabs share one connection, also after the first one leaves");

  await page.setViewportSize({ width: 360, height: 740 }); await page.goto(base + "#/manage"); await settle(page); await layout(page, "manage phone");
  await page.goto(base + "#/settings"); await page.getByLabel("Language").selectOption("hi"); await page.getByRole("heading", { name: "सेटिंग" }).waitFor(); await page.getByLabel("रूप").selectOption("dark"); await page.reload(); await settle(page);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme + document.documentElement.lang), "darkhi");
  store.sessions.end(token); store.users.remove("rita");
  await page.getByRole("button", { name: "साइन आउट करें" }).click(); await page.getByRole("button", { name: "साइन इन करें" }).waitFor(); await page.goto(base + "#/"); await page.reload(); await page.getByRole("button", { name: "साइन इन करें" }).waitFor();
  await layout(page, "sign in");
  // Offline: the saved shell opens and says so instead of showing sample data
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === "activated"); await page.reload(); gateway.server.close(); gateway.server.closeAllConnections(); await page.reload(); await page.getByText("Bloom cannot be reached").waitFor();
  console.log("ok  language, theme, sign out, offline message");
  assert.deepEqual(faults, []);
  console.log("ok  no page errors");
} finally { for (const c of closers.reverse()) await c(); }
