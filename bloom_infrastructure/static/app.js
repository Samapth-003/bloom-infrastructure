"use strict";
const $ = (s) => document.querySelector(s);
const offline = !!window.SNAPSHOT;
const paths = {
  "01": "M3 3v18h18 M6 15l5-6 4 3 6-8",
  "02": "M4 5h14v15H4z M18 9h3v10q0 1-2 1h-2 M7 9h8M7 13h8M7 16h4",
  "03": "M4 20V10h3v10zM11 20V4h3v16zM18 20v-7h3v7z",
  "09": "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2q-8 10 0 20 8-10 0-20",
  10: "M3 9h18L12 3zM6 12v6m6-6v6m6-6v6M3 21h18",
  11: "M5 21V3h10l4 4v6M14 3v6h5M8 9h3M8 13h2M18 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0l4 5",
  16: "M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4m-6 4v-4h12v4",
  17: "M3 5h18v16H3zM3 10h18M8 3v4m8-4v4M8 14h1m5 0h1m-7 3h1",
  19: "M3 5h18v13H9l-6 4zM7 10h10M7 14h6",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  up: "M12 16V3M6 9l6-6 6 6M4 15v5h16v-5",
  down: "M12 3v13M6 10l6 6 6-6M4 15v5h16v-5",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "M5 5l14 14M19 5 5 19",
  refresh: "M20 10a8 8 0 1 0-1 7M20 4v6h-6",
  out: "M11 3H4v18h7M10 12h12M16 6l6 6-6 6",
  code: "M8 6l-6 6 6 6m8-12 6 6-6 6M14 3l-4 18",
};
const icon = (k) =>
  `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const fmt = (n, p = 2) =>
  n == null
    ? "—"
    : n.toLocaleString("en-IN", {
        minimumFractionDigits: p,
        maximumFractionDigits: p,
      });
const signed = (n) => (n == null ? "—" : (n > 0 ? "+" : "") + fmt(n));
const cls = (n) => (n < 0 ? "neg" : "pos");
const delta = (n, unit = "%") =>
  n == null ? "—" : `<span class="${cls(n)}">${signed(n)}${unit}</span>`;
const dt = (t, o = {}) =>
  new Date(t).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", ...o });
const date = (t) => dt(t, { day: "2-digit", month: "short", year: "numeric" });
const time = (t) =>
  dt(t, { hour: "2-digit", minute: "2-digit", hour12: false });
const stamp = (t) => date(t) + " · " + time(t) + " IST";
const titles = {
  "01": "Market data",
  "02": "Financial news",
  "03": "Fundamentals",
  "09": "Economics",
  10: "Ownership",
  11: "Analyst research",
  16: "Supply chain",
  17: "Corporate events",
  19: "Team messages",
};
const ids = ["01", "02", "03", "09", "10", "11", "16", "17", "19"];
const labels = {
  "01": "Market overview",
  "02": "Financial news",
  "03": "Fundamental analysis",
  "09": "Economic indicators",
  10: "Institutional ownership",
  11: "Analyst research",
  16: "Supply chain",
  17: "Corporate calendar",
  19: "Team messages",
};
const empty = (msg = "No records match this view.") =>
  `<div class="panel empty">${esc(msg)}</div>`;
const color = (n) => (n < 0 ? "#ff8391" : "#55e1bf");
const tag = (t) => `<span class="chip">${esc(t)}</span>`;
let token = "",
  ws,
  mid = "01",
  entity,
  view,
  range = 0,
  requestNo = 0,
  reply = null,
  timer;
let sourceRows = [],
  page = 0;
const company = (id) =>
  ws.companies.find((c) => c.id === id) || {
    name: id || "Select a company",
    symbol: id || "Select company",
    sector: "",
  };
const current = () => company(entity);
const src = (r) =>
  r.url && /^https?:\/\//.test(r.url)
    ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.source)}</a>`
    : esc(r.source);
const toast = (msg) => {
  clearTimeout(timer);
  $("#toast").textContent = msg;
  $("#toast").hidden = false;
  timer = setTimeout(() => ($("#toast").hidden = true), 4000);
};
const panel = (heading, body, caption = "") =>
  `<div class="panel"><div class="head row"><h2>${esc(heading)}</h2><span class="muted">${esc(caption)}</span></div>${body}</div>`;
const table = (head, rows) =>
  `<div class="scroll"><table><thead><tr>${head.map((v, i) => `<th class="${i ? "right" : ""}">${esc(v)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => "<tr>" + row.map((v, i) => `<td class="${i ? "numeric" : ""}">${v}</td>`).join("") + "</tr>").join("")}</tbody></table></div>`;
const fact = (title, value, description = "") =>
  `<div class="panel pad"><h2>${esc(title)}</h2><div class="big">${value}</div><p class="muted">${description}</p></div>`;
const section = (title, items) =>
  panel(
    title,
    items.map((x) => `<div class="story">${x}</div>`).join("") || empty(),
    items.length + " records",
  );
function modal(title, html) {
  $("#modal-title").textContent = title;
  $("#modal").innerHTML = html;
  $("dialog").showModal();
}
function selectCompany(id) {
  entity = id;
  reply = null;
  $("#switcher").innerHTML =
    icon("search") + esc(current().symbol) + "<kbd>/</kbd>";
  $("dialog").close();
  if (view) render();
}
function chooser() {
  modal(
    "Find a company",
    '<input id="find" aria-label="Find a company" placeholder="Search name, symbol or sector"><div id="results"></div>',
  );
  const input = $("#find");
  input.oninput = () => {
    $("#results").innerHTML =
      ws.companies
        .filter((c) =>
          Object.values(c)
            .join(" ")
            .toLowerCase()
            .includes(input.value.toLowerCase()),
        )
        .map(
          (c) =>
            `<button class="company ${entity === c.id ? "active" : ""}" data-entity="${esc(c.id)}"><span>${esc(c.name)}<small>${esc(c.sector)}</small></span>${esc(c.symbol)}</button>`,
        )
        .join("") || empty("No companies found.");
  };
  input.oninput();
  input.focus();
}
async function api(path, body) {
  if (offline) return window.SNAPSHOT[path];
  const res = await fetch("/api/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const val = await res.json();
  if (!res.ok) {
    if (res.status === 401) {
      token = "";
      view = null;
      requestNo++;
      $("dialog").close();
      $("#content").replaceChildren();
      sessionStorage.removeItem("bloom.session");
      $("#desk").hidden = true;
      $("#login").hidden = false;
    }
    throw Error(
      Array.isArray(val.detail)
        ? val.detail[0]?.msg
        : val.detail || "Request failed",
    );
  }
  return val;
}
function spark(values, change) {
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const points = values
    .map((x, i) =>
      [
        (i * 100) / Math.max(values.length - 1, 1),
        28 - (24 * (x - lo)) / (hi - lo || 1),
      ].join(","),
    )
    .join(" ");
  return `<svg class="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}" stroke="${color(change)}" stroke-width="1.35" vector-effect="non-scaling-stroke" fill="none"/></svg>`;
}
function chart() {
  const host = $(".chart");
  if (!host || !sourceRows.length) return;
  const last = sourceRows.at(-1);
  const data = range
    ? sourceRows.filter(
        (r) => Date.parse(r.at) >= Date.parse(last.at) - range * 3600000,
      )
    : sourceRows;
  const W = host.clientWidth,
    H = host.clientHeight,
    w = W - 67,
    h = H - 70;
  if (w <= 0) return;
  const values = data.map((r) => r.price),
    vol = Math.max(1, ...data.map((r) => r.volume));
  const lo = Math.min(...values),
    hi = Math.max(...values),
    diff = hi - lo || Math.max(hi * 0.001, 0.01);
  const x = (i) => 4 + ((w - 4) * i) / Math.max(1, data.length - 1),
    y = (v) => 12 + ((hi - v) * h) / diff;
  const line = data.map((r, i) => x(i) + "," + y(r.price)).join(" ");
  const c = color(last.price - last.previous_close);
  let svg = `<defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c}" stop-opacity=".23"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>`;
  for (let i = 0; i <= 4; i++) {
    let a = 12 + (h * i) / 4,
      v = hi - (i * diff) / 4;
    svg += `<path d="M4 ${a}H${w}" stroke="#27303e" stroke-dasharray="3 4"/><text x="${W - 2}" y="${a + 4}" text-anchor="end">${fmt(v)}</text>`;
  }
  const ticks = Math.min(W < 450 ? 4 : 6, data.length);
  for (let i = 0; i < ticks; i++) {
    const n = Math.round(((data.length - 1) * i) / Math.max(ticks - 1, 1));
    svg += `<text x="${x(n)}" y="${H - 4}" text-anchor="${!i ? "start" : i === ticks - 1 ? "end" : "middle"}">${time(data[n].at)}</text>`;
  }
  svg += `<polygon points="4,${h + 15} ${line} ${x(data.length - 1)},${h + 15}" fill="url(#fill)"/><polyline points="${line}" fill="none" stroke="${c}" stroke-width="2.1" stroke-linejoin="round"/><circle cx="${x(data.length - 1)}" cy="${y(last.price)}" r="4" fill="${c}" stroke="#111721" stroke-width="1.5"/>`;
  data.forEach(
    (r, i) =>
      (svg += `<path d="M${x(i)} ${H - 24}v-${(26 * r.volume) / vol}" stroke="${color(r.price - (data[i - 1] || r).price)}" opacity=".45" stroke-width="${Math.max(1, Math.min(10, (w / data.length) * 0.68))}"/>`),
  );
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" font-family="monospace" font-size="11" fill="#94a1b4">${svg}<path id="cursor" stroke="#b3c2d5" stroke-dasharray="4 4"/></svg><div class="tooltip"></div>`;
  const tip = $(".tooltip");
  host.onpointermove = (e) => {
    const idx = Math.min(
      data.length - 1,
      Math.max(
        0,
        Math.round(
          ((e.clientX - host.getBoundingClientRect().left - 4) / (w - 4)) *
            (data.length - 1),
        ),
      ),
    );
    const r = data[idx];
    $("#cursor").setAttribute("d", `M${x(idx)} 4V${H - 18}`);
    tip.style.cssText = `display:block;top:8px;left:${x(idx) > w * 0.6 ? Math.max(0, x(idx) - 156) : x(idx) + 8}px`;
    tip.innerHTML =
      time(r.at) + " IST<br>₹" + fmt(r.price) + "<br>Vol " + fmt(r.volume, 0);
  };
  host.onpointerleave = () => {
    tip.style.display = "none";
    $("#cursor").setAttribute("d", "");
  };
}
function market() {
  const data = view.summary;
  const tickers = Object.keys(data);
  if (!tickers.length) return empty("No price records yet.");
  if (!data[entity])
    return empty("No prices for this company. Select another company.");
  const a = data[entity],
    co = current();
  const series = (id) =>
    view.records
      .filter((r) => r.entity === id && date(r.at) === date(data[id].at))
      .reverse();
  sourceRows = series(entity);
  const side = tickers
    .sort()
    .map((id) => {
      const q = data[id],
        c = company(id);
      return `<button data-entity="${esc(id)}" class="item ${id === entity ? "selected" : ""}"><span><b>${esc(c.symbol)}</b><small>${esc(c.name)}</small></span>${spark(
        series(id).map((r) => r.price),
        q.change,
      )}<span class="num">${fmt(q.last)}<small>${delta(q.change)}</small></span></button>`;
    })
    .join("");
  const stats = [
    ["Open", fmt(a.open)],
    ["High", fmt(a.high)],
    ["Low", fmt(a.low)],
    ["Volume", fmt(a.volume, 0)],
  ];
  return `<div class="grid">
 <div class="panel">
 <div class="quotehead"><div class="row"><div class="flex"><span class="mark">${esc(co.symbol[0])}</span><div><h2>${esc(co.name)}</h2><small>${esc(co.symbol)} · INR</small></div></div>
 <div class="tabs">${[1, 3, 0].map((n) => `<button data-range="${n}" class="${range === n ? "active" : ""}">${n ? n + "H" : "1D"}</button>`).join("")}</div></div>
 <div class="price-row"><div class="price">₹${fmt(a.last)}</div><span class="diff ${cls(a.change)}">${signed(a.last - a.previous)} (${signed(a.change)}%)</span></div></div>
 <div class="chart" role="img" aria-label="Intraday price with volume for ${esc(co.name)}"></div>
 <div class="stats">${stats.map(([k, v]) => `<div class="stat"><span class="muted">${k}</span><strong>${v}</strong></div>`).join("")}</div></div>
 <div class="watch panel"><div class="row head"><h2>Market watch</h2><span class="muted">${tickers.length} symbols</span></div>${side}</div></div>
 <div class="mt">${panel(
   "Recent observations",
   table(
     ["Time · IST", "Symbol", "Price (₹)", "Volume", "Source"],
     sourceRows
       .slice(-8)
       .reverse()
       .map((r) => [
         time(r.at),
         esc(co.symbol),
         fmt(r.price),
         fmt(r.volume, 0),
         src(r),
       ]),
   ),
   date(a.at),
 )}</div>`;
}
function articles(research) {
  const rows = view.records;
  const options = [
    ...new Set(rows.map((r) => (research ? r.author : r.country))),
  ];
  return `<div class="filters"><input id="query" placeholder="Search ${research ? "reports, authors or tags" : "headlines, companies or topics"}" aria-label="Search records"><select aria-label="Filter" id="filter"><option value="">All ${research ? "authors" : "countries"}</option>${options.map((x) => `<option>${esc(x)}</option>`).join("")}</select><select id="scope" aria-label="Company scope"><option value="">All companies</option><option value="1">${esc(current().symbol)}</option></select></div><div id="articles"></div>`;
}
function filterArticles() {
  const research = mid === "11";
  const q = $("#query").value.toLowerCase(),
    f = $("#filter").value,
    one = $("#scope").value;
  const rows = view.records.filter(
    (r) =>
      (!one || r.entity === entity) &&
      (!f || f === (research ? r.author : r.country)) &&
      [...Object.values(r), company(r.entity).name, company(r.entity).symbol]
        .join(" ")
        .toLowerCase()
        .includes(q),
  );
  $("#articles").innerHTML = section(
    research ? "Research library" : "News feed",
    rows.map(
      (r) =>
        `<div class="flex">${tag(company(r.entity).symbol)}<span class="muted">${esc(research ? r.author : r.category + " · " + r.country)} &nbsp; / &nbsp; ${stamp(r.at)}</span></div><h2>${esc(r.title)}</h2><p>${esc(research ? r.abstract : r.body)}</p><div class="flex mt">${research ? r.tags.map(tag).join("") : ""}<small>${src(r)}</small></div>`,
    ),
  );
}
function reporting(rows, s) {
  if (!s) return empty();
  const ownership = mid === "10";
  const sorted = rows.slice().sort((a, b) => b.period.localeCompare(a.period));
  const cards = ownership
    ? [
        ["Institutional share", fmt(s.institutions) + "%", "FPI + DII"],
        ["FPI change", delta(s.fpi_change, " pp"), "Prior disclosure"],
        ["DII change", delta(s.dii_change, " pp"), "Prior disclosure"],
      ]
    : [
        ["Revenue growth", delta(s.revenue_qoq), "Quarter on quarter"],
        [
          "Net margin",
          s.net_margin == null ? "—" : fmt(s.net_margin) + "%",
          "Net profit ÷ revenue",
        ],
        [
          "Debt to equity",
          s.debt_equity == null ? "—" : fmt(s.debt_equity) + "×",
          "Total debt ÷ equity",
        ],
      ];
  const fields = ownership
    ? ["fpi", "dii", "promoters", "other"]
    : ["revenue", "profit", "debt", "equity"];
  const headings = ownership
    ? ["FPI", "DII", "Promoters", "Other"]
    : ["Revenue", "Net profit", "Debt", "Equity"];
  return `<div class="stack"><div class="facts">${cards.map((c) => fact(...c)).join("")}</div>${panel(
    "Quarterly disclosures",
    table(
      ["Period", ...headings, "Published", "Source"],
      sorted.map((r) => [
        esc(r.period),
        ...fields.map((f) => fmt(r[f]) + (ownership ? "%" : "")),
        date(r.at),
        src(r),
      ]),
    ),
    ownership ? "Share of total · %" : "INR crore",
  )}</div>`;
}
function economics() {
  const cards = view.summary.map((s) => {
    const data = view.records
      .filter(
        (r) =>
          r.entity === s.entity &&
          r.indicator === s.indicator &&
          r.unit === s.unit,
      )
      .sort((a, b) => a.period.localeCompare(b.period));
    return fact(
      s.indicator,
      fmt(s.value) + " " + esc(s.unit),
      esc(s.entity + " · " + s.period) +
        "<br>" +
        delta(s.change, s.unit === "%" ? " pp" : "") +
        spark(
          data.map((r) => r.value),
          s.change,
        ),
    );
  });
  return `<div class="stack"><div class="facts">${cards.join("")}</div>${panel(
    "Release history",
    table(
      ["Indicator", "Country", "Period", "Value", "Published", "Source"],
      view.records.map((r) => [
        esc(r.indicator),
        esc(r.entity),
        esc(r.period),
        fmt(r.value) + " " + esc(r.unit),
        date(r.at),
        src(r),
      ]),
    ),
  )}</div>`;
}
function supply(s) {
  if (!s) return empty();
  const links = (list) =>
    list
      .map(
        (id) =>
          `<button class="company" data-entity="${id}">${esc(company(id).name)} ${tag(company(id).symbol)}</button>`,
      )
      .join("") || '<p class="muted">None recorded</p>';
  return `<div class="facts">${[
    ["Suppliers", s.suppliers],
    ["Customers", s.customers],
    ["Second-tier suppliers", s.second_tier_suppliers],
  ]
    .map(
      ([key, list]) =>
        `<div class="panel pad"><h2>${key}</h2>${links(list)}</div>`,
    )
    .join("")}</div><div class="mt">${panel(
    "Direct relationships",
    table(
      ["Supplier", "Product", "Customer", "Source"],
      view.records
        .filter((r) => r.entity === entity || r.customer === entity)
        .map((r) => [
          esc(company(r.entity).symbol),
          esc(r.product),
          esc(company(r.customer).symbol),
          src(r),
        ]),
    ),
  )}</div>`;
}
function events() {
  const today = ws.demo ? Date.parse("2026-12-30T15:30:00+05:30") : Date.now();
  const rows = [...view.records].sort(
    (a, b) => Date.parse(a.event_at) - Date.parse(b.event_at),
  );
  const item = (r) =>
    `<div class="flex">${tag(company(r.entity).symbol)}<b>${stamp(r.event_at)}</b><small>${esc(r.kind)}</small></div><h2>${esc(r.title)}</h2><p>${esc(r.detail)}</p><small>${src(r)} · Published ${date(r.at)}</small>`;
  return `<div class="stack">${section("Upcoming", rows.filter((r) => Date.parse(r.event_at) >= today).map(item))}${section(
    "Past",
    rows
      .filter((r) => Date.parse(r.event_at) < today)
      .reverse()
      .map(item),
  )}</div>`;
}
function messages(rows) {
  const write = ws.user.role !== "reader";
  const post = write
    ? `<form id="compose"><textarea name="text" placeholder="Write a message…" required maxlength="1800" aria-label="Message"></textarea><button class="primary">Send</button></form>`
    : "";
  return `<div class="panel"><div class="head row"><h2># ${esc(current().symbol)}</h2><small>${offline ? "Preview · this tab only" : "Shared team room"}</small></div><div id="reply"></div>${post}${rows.map((r) => `<div class="story"><div class="row"><div class="flex"><b>${esc(r.author)}</b><small>${stamp(r.at)}</small></div>${write ? `<button class="reply" data-reply="${r.uid}">Reply</button>` : ""}</div>${r.reply_to ? `<blockquote>${esc(rows.find((v) => v.uid === r.reply_to)?.text || "Previous message")}</blockquote>` : ""}<p>${esc(r.text)}</p></div>`).join("")}</div>`;
}
function render() {
  if (window.BloomTerminal?.has(mid)) return window.BloomTerminal.render();
  const rows = view.records.filter((r) => r.entity === entity),
    summary = view.summary[entity];
  const scoped = ["01", "03", "10", "16", "19"].includes(mid);
  const latest = mid === "01" ? summary?.at : view.records[0]?.at;
  $("#subtitle").textContent = [
    scoped ? current().name : null,
    mid === "17" && ws.demo
      ? "Calendar as of 30 Dec 2026"
      : latest
        ? stamp(latest)
        : "No observations",
    mid === "01" && rows.length ? rows[0].source : null,
  ]
    .filter(Boolean)
    .join("  ·  ");
  $("#notice").innerHTML =
    (view.stale
      ? `<div class="warning">Service offline. Saved data from ${stamp(view.cached_at)}.</div>`
      : "") +
    (view.more || page
      ? `<div class="flex notice"><button data-page="-1" ${page ? "" : "disabled"}>Previous</button><span>Page ${page + 1} · ${view.total} records. Summaries cover this page.</span><button data-page="1" ${view.more ? "" : "disabled"}>Next</button></div>`
      : "");
  const screens = {
    "01": market,
    "02": () => articles(false),
    "03": () => reporting(rows, summary),
    "09": economics,
    10: () => reporting(rows, summary),
    11: () => articles(true),
    16: () => supply(summary),
    17: events,
    19: () => messages(rows),
  };
  $("#content").innerHTML =
    view.total || mid === "19"
      ? screens[mid]()
      : empty("No data yet. Use the import API to add records.");
  if ($(".chart")) chart();
  if ($("#articles")) {
    filterArticles();
    ["#query", "#filter", "#scope"].forEach(
      (x) => ($(x).oninput = filterArticles),
    );
  }
  if ($("#compose")) $("#compose").onsubmit = send;
}
async function load(quiet = false) {
  const id = ++requestNo;
  try {
    const result = window.BloomTerminal?.has(mid)
      ? await window.BloomTerminal.load(mid)
      : await api(mid + "/view" + (page ? "?offset=" + page * 2000 : ""));
    if (id !== requestNo) return;
    if (
      quiet &&
      view &&
      !view.stale &&
      !$("#notice .warning") &&
      !result.stale &&
      JSON.stringify(view.inputs ?? view.records) ===
        JSON.stringify(result.inputs ?? result.records)
    )
      return;
    if (quiet && $("#compose") && ($("#compose textarea").value || reply))
      return;
    view = result;
    render();
  } catch (e) {
    if (id === requestNo) {
      $("#notice").innerHTML =
        '<div class="warning">' + esc(e.message) + "</div>";
      if (!quiet) {
        view = null;
        $("#content").innerHTML = empty(
          "This module is unavailable. Other modules can still be opened.",
        );
      } else if (view)
        $("#notice").innerHTML +=
          '<div class="warning">Refresh failed. Displayed data may be stale.</div>';
    }
  }
}
async function navigate(i) {
  document.body.classList.remove("drawer");
  mid = i;
  window.scrollTo(0, 0);
  reply = null;
  view = null;
  page = 0;
  document
    .querySelectorAll("nav button")
    .forEach((b) => b.classList.toggle("active", b.dataset.id === i));
  $("nav .active")?.scrollIntoView({ block: "nearest" });
  $("#title").textContent = labels[i];
  $("#subtitle").textContent = ws.modules[mid].name;
  $("#import").hidden =
    window.BloomTerminal?.has(i) ||
    offline ||
    i === "19" ||
    ws.user.role === "reader";
  $("#content").innerHTML = empty("Loading…");
  $("#notice").innerHTML = "";
  await load();
}
async function send(e) {
  e.preventDefault();
  const text = e.target.elements.text.value.trim();
  if (!text) return;
  const payload = { entity, text, reply_to: reply };
  const button = $("#compose button");
  button.disabled = true;
  try {
    if (offline) {
      view.records.unshift({
        ...payload,
        at: new Date().toISOString(),
        author: "Demo",
        uid: "note-" + Date.now(),
        source: "Preview",
      });
      view.total++;
    } else await api("messages", payload);
    reply = null;
    await load();
  } catch (e) {
    toast(e.message);
  } finally {
    button.disabled = false;
  }
}
async function init() {
  try {
    ws = await api("workspace");
    $("#login").hidden = true;
    $("#desk").hidden = false;
    $("#mode").textContent = offline
      ? "Demo preview"
      : ws.demo
        ? "Demo data"
        : "Connected";
    $("#mode").classList.toggle("connected", !ws.demo);
    const group = { "01": "Markets", "09": "Intelligence", 19: "Workspace" };
    window.BloomTerminal?.setup(group);
    $("nav").innerHTML = ids
      .map(
        (i) =>
          (group[i] ? `<div class="eyebrow">${group[i]}</div>` : "") +
          `<button data-id="${i}" ${ws.modules[i].enabled ? "" : "disabled"}>${icon(i)}${titles[i]}<i>${i}</i></button>`,
      )
      .join("");
    $("#account").innerHTML =
      `<span class="avatar">${esc(ws.user.name[0].toUpperCase())}</span><div>${esc(ws.user.name)}<div class="muted">${offline ? "Offline preview" : esc(ws.user.role)}</div></div><div class="spacer"></div>${offline ? "" : '<button id="logout" title="Sign out">' + icon("out") + "</button>"}`;
    if ($("#logout"))
      $("#logout").onclick = async () => {
        await api("logout", {});
        sessionStorage.removeItem("bloom.session");
        location.reload();
      };
    view = null;
    selectCompany(ws.companies[0]?.id);
    const target = new URLSearchParams(location.search).get("module");
    await navigate(
      ids.includes(target) && ws.modules[target].enabled
        ? target
        : ids.find((i) => ws.modules[i].enabled) || "01",
    );
  } catch (e) {
    $("#error").textContent = e.message;
    $("#login").hidden = false;
  }
}
document
  .querySelectorAll(".brand")
  .forEach(
    (el) =>
      (el.innerHTML =
        '<svg viewBox="0 0 32 32" aria-hidden="true"><g fill="#55e1bf"><path d="M15 15Q2 15 2 2Q15 2 15 15M17 15Q17 2 30 2Q30 15 17 15M15 17Q15 30 2 30Q2 17 15 17M17 17Q30 17 30 30Q17 30 17 17"/></g></svg>Bloom'),
  );
$("#import").innerHTML = icon("up") + "Import";
$("#export").innerHTML = icon("down") + "Export JSON";
$("#details").innerHTML = icon("code") + "Module details";
$("#details").onclick = async () => {
  const spec = ws.modules[mid],
    i = mid;
  if (window.BloomTerminal?.has(i)) return window.BloomTerminal.details(i);
  const schema = offline ? null : await api(i + "/schema").catch(() => null);
  modal(
    i + " · " + spec.name,
    `<div class="stack"><p>Repository<br><a href="https://github.com/Samapth-003/${esc(spec.repository)}" target="_blank" rel="noopener noreferrer">${esc(spec.repository)}</a></p><p>Python import<br><code>from ${esc(spec.package)} import run<br>summary = run(records)</code></p><p>Gateway<br><code>GET /api/v1/${i}/view<br>POST /api/v1/${i === "19" ? "messages" : i + "/ingest"}</code></p><p>${offline ? "This offline preview uses fictional records. Messages reset when you reload." : ws.demo ? "Demo mode uses fictional data." : "Data is supplied through your configured imports."}</p>${schema ? "<details><summary>JSON schema</summary><pre>" + esc(JSON.stringify(schema, null, 2)) + "</pre></details>" : ""}</div>`,
  );
};
$("#export").onclick = () => {
  if (!view) return;
  const href = URL.createObjectURL(
    new Blob([JSON.stringify(view.records, null, 2)], {
      type: "application/json",
    }),
  );
  const a = document.createElement("a");
  a.href = href;
  a.download = "bloom-" + mid + "-page-" + (page + 1) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
};
$("#import").onclick = () => $("#file").click();
$("#file").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    if (file.size > 4194304) throw Error("Maximum size 4 MiB.");
    const records = JSON.parse(await file.text());
    if (!Array.isArray(records) || !records.length)
      throw Error("Choose a JSON array of records.");
    if (
      !confirm(
        "Import " +
          records.length +
          " records into " +
          titles[mid] +
          "? Matching IDs will be updated.",
      )
    )
      return;
    const r = await api(mid + "/ingest", records);
    toast(r.changed + " records changed");
    await load();
  } catch (e) {
    toast(e.message);
  } finally {
    $("#file").value = "";
  }
};
$("#menu").innerHTML = icon("menu");
$("#menu").onclick = () => document.body.classList.toggle("drawer");
$("#veil").onclick = () => document.body.classList.remove("drawer");
$("#switcher").onclick = chooser;
$("#refresh").innerHTML = icon("refresh");
$("#refresh").hidden = offline;
$("#refresh").onclick = async () => {
  try {
    ws = await api("workspace");
    window.BloomTerminal?.register();
    if (!entity) selectCompany(ws.companies[0]?.id);
    await load();
  } catch (e) {
    toast(e.message);
  }
};
$("#close").innerHTML = icon("close");
$("#close").onclick = () => $("dialog").close();
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.id) navigate(d.id);
  if (d.entity) selectCompany(d.entity);
  if (d.range) {
    range = +d.range;
    render();
  }
  if (d.page) {
    page += +d.page;
    load();
  }
  if (d.reply) {
    reply = d.reply;
    $("#reply").innerHTML =
      "<blockquote>Reply to " +
      esc(view.records.find((r) => r.uid === reply)?.author) +
      ' <button class="reply" data-cancel="1">Cancel</button></blockquote>';
    $("#compose textarea").focus();
  }
  if (d.cancel) {
    reply = null;
    $("#reply").innerHTML = "";
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") document.body.classList.remove("drawer");
  if (
    e.key === "/" &&
    ws &&
    !$("#desk").hidden &&
    !$("dialog").open &&
    !e.target.matches("input,textarea")
  ) {
    e.preventDefault();
    chooser();
  }
});
$(".sign").onsubmit = async (e) => {
  e.preventDefault();
  try {
    token = (await api("login", Object.fromEntries(new FormData(e.target))))
      .token;
    sessionStorage.setItem("bloom.session", token);
    e.target.reset();
    await init();
  } catch (e) {
    $("#error").textContent = e.message;
  }
};
window.addEventListener("resize", chart);
function clock() {
  $("#clock").textContent =
    dt(Date.now(), {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }) + " IST";
}
clock();
setInterval(clock, 1000);
if (!offline) {
  token =
    new URLSearchParams(location.hash.slice(1)).get("token") ||
    sessionStorage.getItem("bloom.session") ||
    "";
  if (token) {
    sessionStorage.setItem("bloom.session", token);
    history.replaceState(null, "", location.pathname);
  }
  setInterval(() => {
    if (
      token &&
      !document.hidden &&
      ["01", "19"].includes(mid) &&
      !$("dialog").open
    )
      load(true);
  }, 3000);
}
if (offline || token) init();
else $("#login").hidden = false;
