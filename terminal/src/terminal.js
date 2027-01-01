// Loaded before the core app. All interactions use its current authenticated workspace.
window.BloomTerminal = (() => {
  const mods = window.BloomModules;
  const keys = {
    "01": "quotes",
    "02": "news",
    "03": "statements",
    "09": "economics",
    10: "ownership",
    11: "research",
    16: "links",
    17: "events",
    19: "messages",
  };
  const order = Object.keys(mods).sort();
  const extra = {
    "07": "holdings",
    "08": "holdings",
    12: "bonds",
    13: "archive",
    14: "currencies",
    15: "commodities",
  };
  const glyphs = {
    "04": "M3 21h18M5 5v12M12 2v10M19 7v11M3 8h4v5H3zM10 4h4v5h-4zM17 10h4v5h-4z",
    "05": "M3 4h18l-7 8v7l-4 2v-9z",
    "06": "M5 2h14v20H5z M8 6h8v3H8z M9 13h1m4 0h1m-6 4h1m4 0h1",
    "07": "M3 7h18v13H3zM8 7V4h8v3M3 12h18M10 12v2h4v-2",
    "08": "M12 2l8 3v7q0 6-8 10-8-4-8-10V5zM12 7v5m0 4v.2",
    12: "M3 4h18v14H3zM7 8h10M7 12h4M17 14a2 2 0 1 0-4 0 2 2 0 0 0 4 0M14 16l-1 6 2-1 2 1-1-6",
    13: "M3 8h18v13H3zM6 3v5m12-5v5M3 12h18M7 16h3m4 0h3",
    14: "M3 7h18l-4-4M21 17H3l4 4M21 7l-4 4M3 17l4-4",
    15: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M8 5l9 5",
    18: "M4 20V5h16v15zM8 16v-3m4 3V9m4 7v-5",
    21: "M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0",
    22: "M3 4h18v16H3zM3 9h18M3 14h18M9 9v11m6-11v11",
    23: "M10 4l2.5 6.5L19 13l-6.5 2.5L10 22l-2.5-6.5L1 13l6.5-2.5zM19 2v6m-3-3h6",
  };
  let ref,
    opts,
    baseline,
    ack,
    polling = false,
    revision = 0;
  const saved = new Map();
  const dataset = (i) => (i.startsWith("saved-") ? i.slice(6) : i);
  const available = (i) => ws.modules[i]?.enabled;
  function register() {
    Object.assign(paths, glyphs);
    for (const id of order) {
      const spec = mods[id];
      labels[id] = spec.name
        .replace("AI Research", "AI research")
        .replace("Excel/API Integration", "Excel & API");
      titles[id] = spec.title;
      ws.modules[id] = {
        ...spec,
        enabled:
          id === "22"
            ? Boolean(opts[22].source)
            : spec.dependencies.every(available),
      };
      if (!ids.includes(id)) ids.push(id);
    }
    document.querySelectorAll("nav [data-id]").forEach((button) => {
      button.disabled = !available(button.dataset.id);
    });
  }
  function setup(group) {
    revision++;
    saved.clear();
    ref = ws.demo
      ? structuredClone(window.BloomExamples)
      : {
          history: [],
          holdings: [],
          bonds: [],
          archive: [],
          commodities: [],
          currencies: [],
        };
    opts = {
      "04": { window: 20 },
      "05": { sector: "", minRevenue: 0 },
      "06": {},
      18: { country: "" },
      21: { watch: "", keyword: "" },
      22: { source: Object.keys(keys).sort().find(available) },
      23: { watch: "", query: ws.demo ? "chip design" : "" },
    };
    baseline = null;
    ack = [];
    register();
    for (const k of Object.keys(group)) delete group[k];
    Object.assign(group, {
      "01": "01 · Data services",
      "04": "02 · Analysis",
      21: "03 · Integration",
    });
    if (ws.demo) $("#mode").textContent = "Fictional data";
    if (!$("#jump")) {
      $("aside .brand").insertAdjacentHTML(
        "afterend",
        '<div class="jump"><select id="jump" aria-label="Go to module"></select></div>',
      );
      $("#jump").onchange = (e) => {
        if (e.target.value) navigate(e.target.value);
        e.target.value = "";
      };
      $("#details").insertAdjacentHTML(
        "afterend",
        '<a class="project" href="https://github.com/Samapth-003/bloom-infrastructure/tree/main/terminal" target="_blank" rel="noopener noreferrer">Module directory ↗</a>',
      );
    }
    $("#jump").innerHTML =
      '<option value="">Go to module…</option>' +
      [...ids]
        .sort()
        .map(
          (id) =>
            '<option value="' +
            id +
            '" ' +
            (available(id) ? "" : "disabled") +
            ">" +
            id +
            " · " +
            esc(labels[id]) +
            "</option>",
        )
        .join("");
  }
  function dependencies(id) {
    if (id === "22")
      return opts[22].source.startsWith("saved-") ? [] : [opts[22].source];
    return mods[id].dependencies.filter((key) => Object.hasOwn(keys, key));
  }
  async function collect(id) {
    try {
      return await collectInputs(id);
    } catch (error) {
      if (id !== "22" || (!offline && !token)) throw error;
      return {
        inputs: {},
        records: [],
        stale: false,
        loadError: error.message,
      };
    }
  }
  async function collectInputs(id) {
    const inputs = {},
      staleSources = [];
    await Promise.all(
      dependencies(id).map(async (key) => {
        const records = [];
        let more = true;
        while (more) {
          const v = await api(
            key + "/view" + (records.length ? "?offset=" + records.length : ""),
          );
          if (v.module !== key || v.api !== 1 || v.demo !== ws.demo)
            throw Error("Incompatible data from " + key);
          if (v.stale) staleSources.push(key);
          if (v.more && !v.records.length)
            throw Error("An upstream page was empty");
          records.push(...v.records);
          more = v.more;
          if (records.length > 100000)
            throw Error("Narrow the input to 100,000 records per service.");
        }
        inputs[keys[key]] = records;
      }),
    );
    return { inputs, stale: !!staleSources.length, staleSources, records: [] };
  }
  function params() {
    const settings = opts[mid] || {};
    const data = {
      ...ref,
      ...view.inputs,
      ...settings,
      entity,
      companies: ws.companies,
    };
    if (["04", "08"].includes(mid) && ws.demo)
      data.quotes = [...ref.history, ...view.inputs.quotes];
    if (mid === "06") data.sharesCrore = opts["06"][entity] ?? ref.sharesCrore;
    if (mid === "08")
      data.positions = mods["07"].run({
        quotes: view.inputs.quotes,
        holdings: ref.holdings,
      }).records;
    if (mid === "21") data.seen = ack;
    if (mid === "22") {
      const src = settings.source;
      data.records = src.startsWith("saved-")
        ? saved.get(dataset(src))?.records
        : view.inputs[keys[src]];
    }
    return data;
  }
  const title = (k) =>
    ({
      epsINR: "EPS · ₹",
      pe: "P/E",
      pb: "P/B",
      ema: "EMA",
      sma: "SMA",
      date: "Date",
      unitCost: "Unit cost · ₹",
      marketCapCr: "Market cap · ₹ cr",
      dailyStdDevPct: "Daily σ · %",
      durationYears: "Duration · years",
      maxDrawdownPct: "Max drawdown · %",
      asOf: "As of",
    })[k] ||
    k
      .replace(/([A-Z][a-z]+)/g, " $1")
      .replace(/INR/g, " · ₹")
      .replace(/ Pct/g, " · %")
      .replace(/ Cr/g, " · ₹ cr")
      .replace(/^./, (s) => s.toUpperCase());
  const val = (x, k) =>
    typeof x === "number"
      ? fmt(x, Number.isInteger(x) && !["pe", "pb"].includes(k) ? 0 : 2)
      : esc(x ?? "—");
  const pick = (k, label, entries, current) =>
    "<label>" +
    label +
    '<select name="' +
    k +
    '">' +
    entries
      .map(
        ([v, t]) =>
          '<option value="' +
          esc(v) +
          '" ' +
          (current === v ? "selected" : "") +
          ">" +
          esc(t) +
          "</option>",
      )
      .join("") +
    "</select></label>";
  const field = (k, label, v, num = false, min = 0) =>
    "<label>" +
    label +
    '<input name="' +
    k +
    '" type="' +
    (num
      ? 'number" min="' +
        min +
        '" step="' +
        (k === "window" ? '1" max="1000' : "any")
      : "text") +
    '" value="' +
    esc(v) +
    '" ' +
    (num ? "required" : 'maxlength="160"') +
    " /></label>";
  function controls() {
    const s = opts[mid] || {},
      scope = () =>
        pick(
          "watch",
          "Company",
          [["", "All companies"], ...ws.companies.map((c) => [c.id, c.symbol])],
          s.watch,
        );
    let body = "",
      action = "Apply";
    if (mid === "04")
      body = field("window", "Sessions per average", s.window, true, 2);
    if (mid === "05")
      body =
        pick(
          "sector",
          "Sector",
          [
            ["", "All sectors"],
            ...[...new Set(ws.companies.map((c) => c.sector))].map((x) => [
              x,
              x,
            ]),
          ],
          s.sector,
        ) + field("minRevenue", "Min. revenue · ₹ cr", s.minRevenue, true);
    if (mid === "06")
      body = field(
        "sharesCrore",
        "Assumed shares · crore",
        s[entity] ?? ref.sharesCrore ?? "",
        true,
        0.000001,
      );
    if (mid === "18")
      body = pick(
        "country",
        "Country",
        [
          ["", "All countries"],
          ...[...new Set(view.inputs.news.map((x) => x.country))].map((x) => [
            x,
            x,
          ]),
        ],
        s.country,
      );
    if (mid === "21" || mid === "23") {
      const isAlert = mid === "21";
      body =
        scope() +
        field(
          isAlert ? "keyword" : "query",
          isAlert ? "Contains phrase" : "Search publications",
          isAlert ? s.keyword : s.query,
        );
      action = isAlert ? "Set rule" : "Search";
    }
    if (mid === "22") {
      body = pick(
        "source",
        "Dataset",
        [
          ...Object.keys(keys)
            .sort()
            .filter(available)
            .map((i) => [i, i + " · " + titles[i]]),
          ...[...saved.keys()].map((i) => [
            "saved-" + i,
            i + " · " + titles[i] + " (last result)",
          ]),
        ],
        s.source,
      );
      action = "Load";
    }
    const editor = extra[mid]
      ? '<button type="button" id="editInputs">' +
        (extra[mid] === "holdings" ? "Edit holdings" : "Edit dataset") +
        "</button>"
      : "";
    return (
      '<form class="toolbar panel" id="options">' +
      body +
      (body ? '<button class="primary">' + action + "</button>" : "") +
      editor +
      '<span class="spacer"></span><button type="button" id="method">Method & source</button></form>'
    );
  }
  function edit() {
    const key = extra[mid],
      hold = key === "holdings";
    let body;
    if (hold) {
      body = ws.companies
        .map((c) => {
          let h = ref.holdings.find((x) => x.entity === c.id);
          return (
            '<div class="holding"><strong>' +
            esc(c.symbol) +
            "</strong>" +
            field(c.id + "-qty", "Quantity", h?.quantity ?? 0, true) +
            field(c.id + "-cost", "Cost · ₹", h?.unitCost ?? 0, true) +
            "</div>"
          );
        })
        .join("");
    } else
      body =
        '<label>JSON array<textarea id="dataText" rows="13" spellcheck="false">' +
        esc(JSON.stringify(ref[key], null, 2)) +
        '</textarea></label><a href="' +
        moduleUrl(mid, true) +
        '" target="_blank" rel="noopener noreferrer">View example structure ↗</a>';
    modal(
      hold ? "Edit holdings" : "Edit " + key,
      '<form class="stack" id="editData">' +
        body +
        '<p>Changes stay in this tab until you reload. Use fictional records in demo mode.</p><p class="neg" role="alert"></p><button class="primary">Save changes</button></form>',
    );
    $("#editData").onsubmit = (e) => {
      e.preventDefault();
      const fields = new FormData(e.target);
      try {
        const values = hold
          ? ws.companies
              .map((c) => ({
                entity: c.id,
                quantity: +fields.get(c.id + "-qty"),
                unitCost: +fields.get(c.id + "-cost"),
              }))
              .filter((h) => h.quantity > 0)
          : JSON.parse($("#dataText").value);
        if (!Array.isArray(values)) throw Error("Supply a JSON array");
        if (hold)
          mods["07"].run({ holdings: values, quotes: view.inputs.quotes });
        else mods[mid].run({ ...params(), [key]: values });
        ref[key] = values;
        $("dialog").close();
        render();
      } catch (error) {
        $("#editData .neg").textContent = error.message;
      }
    };
  }
  function bind() {
    $("#method").onclick = () => details(mid);
    if ($("#editInputs")) $("#editInputs").onclick = edit;
    $("#options").onsubmit = (e) => {
      e.preventDefault();
      const fields = Object.fromEntries(new FormData(e.target));
      for (const key of ["sharesCrore", "minRevenue", "window"])
        if (key in fields) fields[key] = Number(fields[key]);
      if (mid === "06") opts[mid][entity] = fields.sharesCrore;
      else opts[mid] = fields;
      if (mid === "21") {
        baseline = null;
        ack = [];
        revision++;
      }
      if (mid === "22") {
        view = null;
        $("#content").innerHTML = empty("Loading…");
        load();
      } else render();
    };
  }
  function plot(rows, lines) {
    const vals = rows
      .flatMap((r) => lines.map(([k]) => r[k]))
      .filter(Number.isFinite);
    if (!vals.length || rows.length < 2) return "";
    const lo = Math.min(...vals),
      hi = Math.max(...vals);
    const x = (i) => ((i * 760) / (rows.length - 1)).toFixed(2),
      y = (v) => (181 - ((v - lo) * 168) / (hi - lo || 1)).toFixed(2);
    const charts = lines
      .map(
        ([k, c]) =>
          '<polyline vector-effect="non-scaling-stroke" stroke="' +
          c +
          '" stroke-width="2" fill="none" points="' +
          rows
            .map((r, i) => (r[k] == null ? "" : x(i) + "," + y(r[k])))
            .join(" ") +
          '"/>',
      )
      .join("");
    return (
      '<div class="panel pad series"><div class="flex">' +
      lines
        .map(
          ([k, c]) => '<span style="color:' + c + '">● ' + title(k) + "</span>",
        )
        .join(" ") +
      '</div><div class="scale"><span>' +
      fmt(hi) +
      "</span><span>" +
      fmt(lo) +
      '</span></div><svg preserveAspectRatio="none" viewBox="0 0 760 190" role="img" aria-label="History from ' +
      esc(rows[0].date) +
      " to " +
      esc(rows.at(-1).date) +
      '">' +
      [13, 55, 97, 139, 181]
        .map(
          (y) =>
            '<path d="M0 ' +
            y +
            'h760" stroke="#263042" stroke-dasharray="3 4"/>',
        )
        .join("") +
      charts +
      '</svg><div class="row muted"><span>' +
      esc(rows[0].date) +
      "</span><span>" +
      esc(rows.at(-1).date) +
      "</span></div></div>"
    );
  }
  function display(r) {
    let records = r.records,
      vis = "";
    if (mid === "04")
      vis = plot(records, [
        ["close", "#55e1bf"],
        ["sma", "#efbe7d"],
        ["ema", "#95acff"],
      ]);
    if (mid === "08") vis = plot(records, [["drawdownPct", "#ff94a3"]]);
    if (mid === "13")
      vis = plot(records, [
        ["openInterest", "#9db7ff"],
        ["volume", "#55e1bf"],
      ]);
    if (mid === "21" || mid === "23") {
      const search = mid === "23";
      const caption = search
        ? "Source matches"
        : offline
          ? "Snapshot · no live updates"
          : "Checks every 30 seconds while open";
      const actions = search
        ? ""
        : '<button id="ack">Mark all read</button><button id="replay">Show all matches</button>';
      const cards = records
        .map(
          (r, i) =>
            '<article class="story"><div class="flex">' +
            tag(r.kind) +
            tag(company(r.entity).symbol) +
            '<span class="muted">' +
            esc(stamp(r.at)) +
            "</span></div><h2>" +
            esc(r.title) +
            "</h2>" +
            (search
              ? "<p>" + esc(r.excerpt) + "</p>"
              : r.eventAt
                ? "<p>Scheduled for " + esc(stamp(r.eventAt)) + "</p>"
                : "") +
            '<div class="muted">' +
            src(r) +
            " · " +
            esc(r.uid || r.id) +
            (search ? " · Similarity " + fmt(r.score, 3) : "") +
            "</div></article>",
        )
        .join("");
      return (
        panel(
          search ? "Research evidence" : "Inbox",
          cards ||
            empty(
              search
                ? "No matching evidence. Try a company, product or topic."
                : "No unread matches.",
            ),
          caption,
        ) +
        '<div class="flex">' +
        actions +
        "</div>"
      );
    }
    if (mid === "22") {
      const id = opts[22].source;
      vis =
        '<div class="panel pad stack"><div><h2>' +
        esc(labels[dataset(id)]) +
        "</h2><p>" +
        (id.startsWith("saved-")
          ? "Last computed result in this tab. Open the original module to refresh it."
          : "<code>GET /api/v1/" +
            id +
            "/view</code> · " +
            (offline ? "Fictional snapshot" : "Signed-in data source")) +
        '</p></div><div class="flex"><button class="primary" id="xlsx">Download Excel</button><button id="json">Download JSON</button></div><p class="muted">Preview shows up to 12 rows. Downloads include all loaded rows. Open an analysis first to add its result to the dataset list.</p></div>';
    }
    if (!records.length)
      return (
        vis +
        empty(
          "No matching records. Check your selected filters and input data.",
        )
      );
    const cols = mid === "22" ? r.columns : Object.keys(records[0]);
    const list = ["04", "08", "13"].includes(mid)
      ? records.slice().reverse()
      : records;
    const limit = mid === "22" ? 12 : 200;
    const cells = list.slice(0, limit).map((row) =>
      cols.map((k) => {
        const v = Object.hasOwn(row, k) ? row[k] : null;
        if (k === "entity") return esc(company(v).symbol);
        if (
          typeof v === "number" &&
          ["returnPct", "changePct", "drawdownPct"].includes(k)
        )
          return delta(v);
        if (k === "weightPct")
          return (
            '<div class="weight"><meter min="0" max="100" value="' +
            v +
            '"></meter>' +
            fmt(v) +
            "%</div>"
          );
        return val(v, k);
      }),
    );
    return (
      vis +
      panel(
        mid === "22" ? "Preview" : titles[mid],
        table(cols.map(title), cells),
        Math.min(records.length, limit) + " of " + records.length + " rows",
      )
    );
  }
  function render() {
    const spec = mods[mid],
      scoped = ["04", "06"].includes(mid);
    $("#subtitle").textContent =
      (scoped ? current().name + "  ·  " : "") +
      "Phase " +
      (Number(mid) > 20 ? "3" : "2") +
      "  ·  Module " +
      mid;
    $("#notice").innerHTML = view.stale
      ? '<div class="warning">Cached inputs from ' +
        esc(view.staleSources.join(", ")) +
        ". Check the original service before using this view.</div>"
      : "";
    const toolbar = controls();
    view.records = [];
    try {
      if (view.loadError)
        throw Error(
          view.loadError + " · Select another dataset or refresh the page.",
        );
      const r = spec.run(params());
      const body = display(r);
      view.records = r.records;
      if (mid !== "22" && !view.stale) saved.set(mid, r);
      if (mid === "21" && !view.stale) baseline = r.seen;
      const metrics = Object.entries(r.summary)
        .map(([k, v]) => fact(title(k), val(v, k)))
        .join("");
      const info =
        spec.description +
        (ws.demo && ["04", "08"].includes(mid)
          ? " This example adds 60 fictional daily closes to the intraday data."
          : "");
      $("#content").innerHTML =
        '<div class="stack analysis">' +
        toolbar +
        '<div class="facts">' +
        metrics +
        "</div>" +
        body +
        '<p class="muted">' +
        esc(info) +
        "</p></div>";
      if (mid === "21") {
        $("#ack").onclick = () => {
          ack = r.seen;
          render();
        };
        $("#replay").onclick = () => {
          ack = [];
          render();
        };
      }
      if (mid === "22") {
        $("#json").onclick = () => $("#export").click();
        $("#xlsx").onclick = () => {
          try {
            const b = new Blob([mods["22"].workbook(r)], {
              type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(b);
            a.download = "Bloom-" + opts[22].source + ".xlsx";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1500);
          } catch (e) {
            toast(e.message);
          }
        };
      }
    } catch (e) {
      $("#content").innerHTML =
        '<div class="stack analysis">' + toolbar + empty(e.message) + "</div>";
    }
    bind();
  }
  function moduleUrl(id, example = false) {
    const branch = window.BloomBranches[id];
    if (branch)
      return esc(
        "https://github.com/Samapth-003/bloom-infrastructure/" +
          (example ? "blob/" : "tree/") +
          branch +
          (example ? "/example.json" : ""),
      );
    const direct = window.BloomSources[id];
    const fallback =
      "https://github.com/Samapth-003/bloom-infrastructure/" +
      (example ? "blob" : "tree") +
      "/main/terminal/packages/" +
      mods[id].repository;
    return esc(
      (direct || fallback) +
        (example ? (direct ? "/blob/main/example.json" : "/example.json") : ""),
    );
  }
  function details(i) {
    const m = mods[i];
    modal(
      i + " · Bloom " + m.name,
      '<div class="stack"><p>' +
        esc(m.description) +
        '</p><a target="_blank" rel="noopener noreferrer" href="' +
        moduleUrl(i) +
        '">' +
        esc(m.repository) +
        ' ↗</a><p>Source modules</p><div class="flex">' +
        dependencies(i)
          .map(
            (k) =>
              '<button data-open="' +
              k +
              '">' +
              esc(k + " · " + titles[k]) +
              "</button>",
          )
          .join("") +
        (i === "08" ? '<button data-open="07">07 · Holdings</button>' : "") +
        '</div><p>Node.js import from the parent directory</p><code>const {run} = require("./' +
        m.repository +
        '")</code><p>Inputs · ' +
        esc(m.inputs.join(", ")) +
        "</p><p>" +
        (ws.demo
          ? "Demo inputs are fictional."
          : "Extra inputs stay in memory in this tab.") +
        "</p></div>",
    );
    document.querySelectorAll("[data-open]").forEach(
      (b) =>
        (b.onclick = () => {
          $("dialog").close();
          navigate(b.dataset.open);
        }),
    );
  }
  async function poll() {
    if (
      polling ||
      offline ||
      !token ||
      !ws ||
      !baseline ||
      document.hidden ||
      $("dialog").open ||
      $("#login").hidden === false
    )
      return;
    const rev = revision;
    polling = true;
    try {
      const data = await collect("21");
      if (rev !== revision) return;
      if (data.stale) throw Error("Cached alerts");
      const r = mods["21"].run({ ...data.inputs, ...opts[21], seen: baseline });
      baseline = r.seen;
      if (r.records.length)
        toast(r.records.length + " new alerts · Open Alerts");
      if (mid === "21" && !$("#options")?.contains(document.activeElement)) {
        view = data;
        render();
      }
    } catch {
      if (mid === "21")
        $("#notice").innerHTML =
          '<div class="warning">Alert check could not refresh. Displayed matches may be stale.</div>';
    } finally {
      polling = false;
    }
  }
  setInterval(poll, 30000);
  return {
    setup,
    register,
    load: collect,
    has: (i) => Object.hasOwn(mods, i),
    render,
    details,
  };
})();
