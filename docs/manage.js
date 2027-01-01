/** Companies, connected functions, data import, team and activity. */
import { BloomError, isIsin, makeInstrument, KINDS } from "./shared/bloom-core.js";
import { clear, errorText, h, notice, readFile, table, toast } from "./shared/bloom-ui.js";

const pick = (row, ...names) => { for (const n of names) { const k = Object.keys(row).find((x) => x.trim().toUpperCase() === n); if (k && String(row[k]).trim()) return String(row[k]).trim(); } return null; };
/**
 * Rows from the securities lists that NSE and BSE publish, or Bloom's own JSON.
 * A company already known by its ISIN gains the other exchange's listing.
 */
export function companiesFrom(rows, known = []) {
  if (!Array.isArray(rows)) throw new BloomError("INVALID_INPUT", "This file does not hold a list of companies");
  const byIsin = new Map(known.filter((i) => i.isin).map((i) => [i.isin, i])), byKey = new Map(known.map((i) => [i.key, i])), out = new Map();
  let skipped = 0;
  for (const row of rows) {
    try {
      let raw = row;
      if (!row.key) {
        const nse = pick(row, "SYMBOL"), code = pick(row, "SECURITY CODE", "SCRIP CODE", "SCRIP_CD"), isin = pick(row, "ISIN NUMBER", "ISIN NO", "ISIN", "ISIN_NUMBER");
        const key = nse ? `NSE:${nse.toUpperCase()}` : code ? `BSE:${code}` : null;
        raw = { key, isin: isIsin(isin) ? isin : null, name: pick(row, "NAME OF COMPANY", "ISSUER NAME", "SECURITY NAME", "COMPANY NAME"), sector: pick(row, "INDUSTRY", "SECTOR", "INDUSTRY NEW NAME") };
      }
      const item = makeInstrument(raw), same = (item.isin && byIsin.get(item.isin)) || byKey.get(item.key);
      const merged = same ? makeInstrument({ ...same, sector: same.sector ?? item.sector, listings: [...same.listings, ...item.listings], aliases: [...same.aliases, ...item.aliases], ...(same.key === item.key ? { name: item.name, isin: item.isin ?? same.isin } : {}) }) : item;
      out.set(merged.key, merged); byKey.set(merged.key, merged);
      if (merged.isin) byIsin.set(merged.isin, merged);
    } catch { skipped++; }
  }
  return { items: [...out.values()], skipped };
}

export async function manageScreen({ state, refreshWorkspace, when }) {
  await refreshWorkspace();
  const admin = state.ws.user.role === "admin", api = state.api, sample = state.ws.mode === "sample";
  const box = (title, ...children) => h("section", { class: "panel" }, h("header", {}, h("h2", {}, title)), h("div", { class: "body stack" }, children));
  const form = (fields, label, submit) => {
    const error = h("p", { class: "notice error", role: "alert", hidden: true }), button = h("button", { class: "primary" }, label);
    const el = h("form", { class: "stack", onsubmit: async (e) => {
      e.preventDefault(); error.hidden = true; button.disabled = true;
      try { await submit(Object.fromEntries(new FormData(el)), el); } catch (x) { if (!(x instanceof BloomError)) console.error(x); error.textContent = errorText(x); error.hidden = false; } finally { button.disabled = false; }
    } }, h("div", { class: "form-grid" }, fields), error, h("div", {}, button));
    return el;
  };
  const input = (label, props) => h("label", {}, label, h("input", { required: true, autocomplete: "off", ...props }));
  const select = (label, name, options) => h("label", {}, label, h("select", { name }, options.map(([v, text]) => h("option", { value: v }, text))));
  const confirm = (question, action) => new Promise((done) => {
    const d = h("dialog", { "aria-label": question }, h("form", { method: "dialog", class: "stack" }, h("p", {}, question), h("div", { class: "row" }, h("button", { value: "yes", class: "primary" }, action), h("button", { value: "no" }, "Cancel"))));
    d.addEventListener("close", () => { done(d.returnValue === "yes"); d.remove(); });
    document.body.append(d); d.showModal();
  });
  const act = async (work) => { try { await work(); } catch (x) { toast(errorText(x)); } };

  /* companies */
  const count = h("p", {}), syncCount = () => { count.textContent = `${state.ws.instruments.length.toLocaleString("en-IN")} ${state.ws.instruments.length === 1 ? "company" : "companies"} in the list.`; };
  syncCount();
  const save = async (items) => { for (let i = 0; i < items.length; i += 4000) await api.post("/instruments", items.slice(i, i + 4000)); await refreshWorkspace(); syncCount(); };
  const file = h("input", { type: "file", accept: ".csv,.json", onchange: () => act(async () => {
    const f = file.files[0]; if (!f) return;
    try {
      const { items, skipped } = companiesFrom(await readFile(f), state.ws.instruments);
      if (!items.length) throw new BloomError("INVALID_INPUT", "No companies were found in this file");
      await save(items);
      toast(`Saved ${items.length.toLocaleString("en-IN")} companies.${skipped ? ` ${skipped} rows were skipped.` : ""}`);
    } finally { file.value = ""; }
  }) });
  const companies = box("Companies", count, sample ? notice("This is a sample workspace. It accepts invented SAMPLE companies only. Start Bloom with npm start to use real ones.") : h("label", {}, "Import a list", file, h("span", { class: "small muted", style: { "font-weight": 400 } }, "Use the CSV of listed securities that you download from NSE or BSE, or a Bloom JSON file.")),
    h("h3", {}, "Add one"), form([input("Symbol", { name: "key", placeholder: sample ? "SAMPLE:NEWCO" : "NSE:INFY" }), input("Name", { name: "name" }), input("ISIN (optional)", { name: "isin", required: false, disabled: sample }), input("Sector (optional)", { name: "sector", required: false }), select("Type", "kind", KINDS.map((k) => [k, k]))], "Add company", async (v, el) => {
      await save([makeInstrument({ key: v.key.trim().toUpperCase(), name: v.name, isin: v.isin?.trim().toUpperCase() || null, sector: v.sector || null, kind: v.kind })]); el.reset(); toast("Company added.");
    }),
    admin ? [h("h3", {}, "Remove one"), form([input("Symbol", { name: "key" })], "Remove", async (v, el) => {
      const found = state.directory.resolve(v.key); if (!found) throw new BloomError("NOT_FOUND", "There is no such company in the list");
      if (!(await confirm(`Remove ${found.name} from the list? Its stored records stay in each function.`, "Remove"))) return;
      await api.post("/instruments/remove", { key: found.key }); await refreshWorkspace(); syncCount(); el.reset(); toast("Company removed.");
    })] : null);

  /* records */
  const stores = state.ws.functions.filter((f) => f.kind === "data" && f.state === "online" && f.id !== "19");
  const importer = box("Add data", stores.length ? form([select("Function", "id", stores.map((f) => [f.id, f.title])), h("label", {}, "JSON file", h("input", { type: "file", name: "file", accept: ".json", required: true }))], "Import", async (v, el) => {
    const rows = await readFile(v.file); if (!Array.isArray(rows)) throw new BloomError("INVALID_INPUT", "The file must hold a list of records");
    let changed = 0;
    for (let i = 0; i < rows.length; i += 2000) {
      try { changed += (await api.post(`/${v.id}/ingest`, rows.slice(i, i + 2000))).changed; } catch (e) { throw i ? new BloomError(e.code, `The first ${i.toLocaleString("en-IN")} records were saved. After that: ${errorText(e)}`) : e; }
    }
    el.reset(); toast(`${changed.toLocaleString("en-IN")} records added or updated.`);
  }) : h("p", { class: "muted" }, "Connect a data function first."), h("p", { class: "small muted" }, "To add a CSV, such as the daily price file from NSE or BSE, open the function and use Your data: ", stores.map((f, i) => [i ? ", " : "", h("a", { href: `#/f/${f.id}` }, f.title)]), ". Use data you have the right to use."));
  if (!admin) return [h("h1", {}, "Manage"), h("div", { class: "split even" }, companies, importer)];

  /* functions, team, activity */
  const linked = h("div"), team = h("div"), activity = h("div");
  const drawLinked = async () => {
    const rows = await api.get("/functions");
    clear(linked, table({ caption: "Connected functions", rows, empty: "No function is connected yet.", columns: [{ label: "Function", cell: (r) => state.ws.functions.find((f) => f.id === r.id)?.title ?? r.id }, { label: "Address", cell: (r) => r.url }, { label: "", cell: (r) => h("button", { type: "button", class: "plain", onclick: () => act(async () => { if (await confirm(`Disconnect ${state.ws.functions.find((f) => f.id === r.id)?.title}? Its own data is not deleted.`, "Disconnect")) { await api.post("/functions/remove", { id: r.id }); await refreshWorkspace(); await drawLinked(); } }) }, "Disconnect") }] }));
  };
  const drawTeam = async (rows) => {
    rows ??= await api.get("/users");
    clear(team, table({ caption: "Team", rows, columns: [{ label: "Name", cell: (r) => r.name }, { label: "Role", cell: (r) => r.role }, { label: "", cell: (r) => (r.name === state.ws.user.name ? null : h("button", { type: "button", class: "plain", onclick: () => act(async () => { if (await confirm(`Remove ${r.name}? They are signed out at once.`, "Remove")) await drawTeam(await api.post("/users/remove", { name: r.name })); }) }, "Remove")) }] }));
  };
  const drawActivity = async () => clear(activity, table({ caption: "Recent activity", step: 20, rows: await api.get("/audit"), empty: "Nothing yet.", columns: [{ label: "Time", cell: (r) => when(r.at) }, { label: "Person", cell: (r) => r.actor }, { label: "What changed", cell: (r) => r.detail || r.action }] }));
  await Promise.all([drawLinked(), drawTeam(), drawActivity()]);
  const plain = (title, body, ...rest) => h("section", { class: "panel" }, h("header", {}, h("h2", {}, title)), body, rest.length ? h("div", { class: "body stack", style: { "border-top": "1px solid var(--line)" } }, rest) : null);
  return [h("h1", {}, "Manage"), h("div", { class: "split even" }, h("div", { class: "stack", style: { gap: "20px" } }, companies, importer), h("div", { class: "stack", style: { gap: "20px" } },
    plain("Connected functions", linked, h("p", { class: "small muted" }, "Functions in folders beside Bloom connect by themselves. Add others here."), form([input("Address", { name: "url", type: "url", placeholder: "http://127.0.0.1:8301" }), input("Service key", { name: "key", type: "password", autocomplete: "off" })], "Connect", async (v, el) => { const r = await api.post("/functions", v); el.reset(); await refreshWorkspace(); await Promise.all([drawLinked(), drawActivity()]); toast(`${r.title} is connected.`); })),
    plain("Team", team, h("p", { class: "small muted" }, "Readers can look. Editors can also add data and post. Administrators can also manage this page. Saving an existing name sets a new password and role."), form([input("Name", { name: "name", minlength: 2, maxlength: 40 }), input("Password", { name: "password", type: "password", minlength: 10, autocomplete: "new-password" }), select("Role", "role", [["reader", "Reader"], ["editor", "Editor"], ["admin", "Administrator"]])], "Save person", async (v, el) => { await drawTeam(await api.post("/users", v)); el.reset(); await drawActivity(); toast(`${v.name} is saved.`); })),
    plain("Recent activity", activity)))];
}
