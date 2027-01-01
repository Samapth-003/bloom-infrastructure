import { writeFileSync, readFileSync, readdirSync } from "node:fs";
const [device, what, pages = "all"] = process.argv.slice(2), W = "http://localhost:4444", z = (t) => new Promise((r) => setTimeout(r, t));
const cap = { browserName: "safari" }; if (device !== "mac") Object.assign(cap, { platformName: "iOS", "safari:useSimulator": true, "safari:deviceUDID": process.env.UDID });
const rq = async (m, p, b) => { const r = await fetch(W + p, { method: m, body: b && JSON.stringify(b), headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(240000) }); const j = await r.json(); if (j.value?.error) throw new Error(j.value.error + ": " + (j.value.message ?? "").slice(0, 300)); return j.value; };
let S; for (let i = 0; i < 8 && !S; i++) try { S = await rq("POST", "/session", { capabilities: { alwaysMatch: cap } }); } catch (e) { console.log("session", e.message); await z(8000); }
if (!S) process.exit(1);
console.log(JSON.stringify(S.capabilities).slice(0, 400));
const s = "/session/" + S.sessionId, go = (url) => rq("POST", s + "/url", { url }), js = (f, ...args) => rq("POST", s + "/execute/sync", { script: `return (${f})(...arguments)`, args });
const shot = async (n) => { if (device === "mac") { try { (await import("node:child_process")).execSync(`screencapture -x out/mac-screen-${n}.png`); } catch (e) { console.log("screen", e.message.slice(0, 90)); } } try { writeFileSync(`out/${device}-${n}.png`, Buffer.from(await rq("GET", s + "/screenshot"), "base64")); } catch (e) { console.log("shot", e.message.slice(0, 90)); } };
const settle = async () => { let a = -1, n = 0; for (let i = 0; i < 30 && n < 3; i++) { await z(350); const b = await js(() => document.body?.innerText.length ?? 0); n = b === a && b > 40 ? n + 1 : 0; a = b; } return a; };
if (device === "mac") { await go("data:text/html,<body style=background:%23eef><h1>Plain control page</h1><p>Some text"); await z(1500); await shot("control"); }
const look = () => js(() => { const w = document.documentElement.clientWidth, seen = (e) => e.offsetParent && getComputedStyle(e).visibility !== "hidden";
  return { w, over: document.documentElement.scrollWidth - w, who: document.documentElement.scrollWidth > w ? [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 1).map((e) => e.tagName + '.' + (e.getAttribute('class') ?? '') + ' ' + Math.round(e.getBoundingClientRect().right) + ' ' + getComputedStyle(e).position + ' ' + (e.textContent ?? '').slice(0, 20) + ' in ' + e.parentElement.className).slice(-40).filter((x, i, a) => i < 12 || /absolute/.test(x)) : [], scale: window.visualViewport?.scale, text: document.body.innerText.length,
    out: [...document.querySelectorAll("body *")].filter((e) => seen(e) && e.getBoundingClientRect().right > w + 1 && !e.closest(".table-box,.tabs,.sr,svg,[class*=scroll],table")).slice(0, 4).map((e) => e.tagName + "." + e.className + " " + Math.round(e.getBoundingClientRect().right)),
    zoom: [...new Set([...document.querySelectorAll("input,select,textarea")].filter((e) => seen(e) && !/checkbox|radio|file|range/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.tagName + " " + getComputedStyle(e).fontSize))],
    short: document.body.innerText.length < 80 ? document.body.innerText : undefined, frame: (() => { const f = document.querySelector("iframe"); return f ? f.style.cssText + " " + f.offsetHeight : undefined; })(),
    bad: (document.body.innerText.match(/Invalid Date|\bNaN\b|undefined|\[object/g) ?? []).slice(0, 3), errors: (window.__e ?? []).splice(0).filter((e) => !/ResizeObserver loop/.test(e)).slice(0, 5) }; });
const tell = (n, r) => console.log((r.over > 0 || r.out.length || r.zoom.length || r.bad.length || r.errors.length || r.text < 80 ? "!! " : "ok ") + n + " " + JSON.stringify(r));
if (device === "mac") await rq("POST", s + "/window/rect", { x: 0, y: 0, width: 1280, height: 860 }).catch(() => {});
const TABS = "[role=tab],.tabs button,.tabs a";
const tabs = async (n) => { const c = await js((q) => document.querySelectorAll(q).length, TABS); for (let i = 1; i < c; i++) { const t = await js((q, i) => { const e = document.querySelectorAll(q)[i]; e?.click(); return e?.innerText; }, TABS, i); await z(500); tell(n + " > " + t, await look()); } };
try {
  if (what === "sites") {
    for (const d of readdirSync("fns").filter((d) => d !== "bloom-infrastructure" && (pages === "all" || pages.split(",").includes(d.slice(6))))) try {
      await go(`http://localhost:9000/${d}/`); await settle(); tell(d, await look()); await shot(d); await tabs(d);
      tell(d + " > again", (await go(`http://localhost:9000/${d}/`), await settle(), await look()));
    } catch (e) { console.log("!! " + d + " " + e.message); }
  } else {
    const B = "http://localhost:8300/", pw = /password (\S+)/.exec(readFileSync("out/demo.log", "utf8"))[1];
    await go(B); await settle(); await shot("login");
    await js((pw) => { for (const [n, v] of [["name", "demo"], ["password", pw]]) { const e = document.querySelector(`input[name=${n}]`); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); } }, pw);
    await js(() => document.querySelector("form button").click()); await z(3000); console.log("signed in", JSON.stringify(await js(() => [document.body.innerText.slice(0, 200), location.href, document.cookie, isSecureContext])));
    for (const r of ["", "functions", "calendar", "messages", "settings", "manage"]) { await go(B + "#/" + r); await settle(); tell("dash " + (r || "home"), await look()); await shot("dash-" + (r || "home")); }
    const inside = async (id) => { await rq("POST", s + "/frame", { id: null }); await go(B + "#/"); await z(500); await go(B + "#/f/" + id); await z(2500); tell(`dash ${id} outer`, await look()); await rq("POST", s + "/frame", { id: 0 }); };
    for (const id of pages === "all" ? "01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 17 18 19 21 22 23".split(" ") : pages.split(",")) try { await inside(id); await settle(); tell(`dash ${id} inner`, await look()); await rq("POST", s + "/frame", { id: null }); await shot("dash-" + id); } catch (e) { console.log(`!! dash ${id} ${e.message}`); }
    const count = () => js(() => [...document.querySelectorAll("button")].filter((x) => /^(Delete|Remove)/.test(x.innerText)).length);
    await inside("21"); await settle(); const a = await count(); await js(() => [...document.querySelectorAll("button")].find((x) => /^(Delete|Remove)/.test(x.innerText)).click()); await z(500); const b = await count(); await inside("04"); await inside("21"); await settle(); console.log("kept after leaving: " + [a, b, await count()]);
  }
} catch (e) { console.log("!! stopped " + e.message); await shot("stopped"); }
await rq("DELETE", s).catch(() => {});
