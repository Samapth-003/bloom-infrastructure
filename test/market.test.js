import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dailyCloses, intraday, quarterly, quoteOf, upcoming } from "../docs/market.js";
import { build } from "../docs/demo.js";
import { createDirectory, isTradingDay, istDate } from "../docs/shared/bloom-core.js";
const is = assert.equal;
const q = (at, price, more = {}) => ({ uid: at, instrument: "NSE:X", at: at + "+05:30", source: { name: "s" }, quality: "user", price, ...more });
test("quote from trades, whole days and gaps", () => {
  const ticks = [q("2026-12-31T09:15:00", 100, { volume: 5, previousClose: 98 }), q("2026-12-31T10:00:00", 104, { volume: 7, previousClose: 98 }), q("2026-12-31T11:00:00", 99, { volume: 1, previousClose: 98 })];
  let r = quoteOf(ticks); assert.deepEqual([r.price, r.open, r.high, r.low, r.volume, r.change], [99, 100, 104, 99, 13, 1]);
  r = quoteOf([...ticks, q("2026-12-31T15:30:00", 101, { span: "day", volume: 500, open: 97, high: 110, low: 96, previousClose: 98 })]);
  assert.deepEqual([r.price, r.open, r.high, r.low, r.volume], [101, 97, 110, 96, 500]);
  r = quoteOf([q("2026-12-31T15:30:00", 101), q("2026-12-30T15:30:00", 100)]); is(r.previousClose, 100); is(r.percent, 1); is(r.volume, null);
  is(quoteOf([q("2026-12-31T15:30:00", 101), q("2026-12-22T15:30:00", 50)]).percent, null); is(quoteOf([]), null); is(quoteOf(undefined), null);
  is(dailyCloses([...ticks, q("2026-12-31T15:30:00", 101, { span: "day" })]).length, 1); is(intraday(ticks)[0].price, 100);
});
test("quarters", () => {
  const s = (period, revenue, basis, at = "2026-10-30T10:00:00Z", more) => ({ period, revenue, profit: revenue / 10, basis, at, ...more });
  const out = quarterly([s("FY2027-Q2", 120, "consolidated"), s("FY2026-Q2", 100, "consolidated"), s("FY2027-Q2", 90, "standalone"), s("FY2027-Q2", 130, "consolidated", "2026-11-05T10:00:00Z", { debt: 5, equity: 10 })]);
  is(out.basis, "consolidated"); is(out.rows.length, 2); is(out.rows[0].revenue, 130); is(out.rows[0].growth, 30); is(out.rows[0].debtEquity, 0.5); is(out.rows[1].debtEquity, null);
  assert.deepEqual(quarterly([]), { basis: null, rows: [] });
  is(upcoming([{ eventAt: "2027-01-02T00:00:00Z" }, { eventAt: "2026-01-02T00:00:00Z" }, { eventAt: "2027-01-03T00:00:00Z", status: "cancelled" }], Date.parse("2027-01-01")).length, 1);
});
test("sample data is complete, labelled and on trading days", () => {
  const data = build(), dir = createDirectory(JSON.parse(readFileSync(new URL("../docs/shared/sample-instruments.json", import.meta.url))));
  for (const rows of Object.values(data)) for (const r of rows) { assert.ok(dir.resolve(r.instrument)); is(r.quality, "sample"); }
  assert.ok(data["01"].every((r) => isTradingDay(istDate(r.at)) && r.price > 0 && (r.high ?? 1e9) >= r.price && (r.low ?? 0) <= r.price));
  for (const r of data["10"]) assert.ok(Math.abs(r.fpi + r.dii + r.promoters + r.other - 100) < 0.01);
});
test("company lists from NSE and BSE files join on ISIN", async () => {
  const { companiesFrom } = await import("../docs/manage.js");
  const nse = companiesFrom([{ SYMBOL: "INFY", "NAME OF COMPANY": "Infosys Limited", "ISIN NUMBER": "INE009A01021" }, { SYMBOL: "M&M", "NAME OF COMPANY": "Mahindra & Mahindra Limited", "ISIN NUMBER": "INE101A01026" }, { junk: "x" }]);
  is(nse.items.length, 2); is(nse.skipped, 1);
  const bse = companiesFrom([{ "Security Code": "500209", "Issuer Name": "INFOSYS LTD.", "ISIN No": "INE009A01021" }], nse.items);
  assert.deepEqual(bse.items[0].listings, ["NSE:INFY", "BSE:500209"]); is(bse.items[0].name, "Infosys Limited");
});
