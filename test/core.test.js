import test from "node:test";
import assert from "node:assert/strict";
import * as B from "../docs/shared/bloom-core.js";
const eq = assert.deepEqual, is = assert.equal;
const code = (c) => (e) => e.code === c;

test("instrument identity", () => {
  for (const k of ["NSE:M&M", "NSE:BAJAJ-AUTO", "NSE:NIFTY 50", "BSE:500325", "FX:USDINR", "ISIN:INE009A01021", "SAMPLE:TRIVA"]) is(B.parseInstrument(k).key, k);
  for (const k of ["INFY", "NSE:", "NSE:infy", "XYZ:INFY", "NSE:<b>", "ISIN:INE009A01022", "FX:USD", null]) assert.throws(() => B.parseInstrument(k), code("INVALID_INPUT"));
  is(B.isIsin("INE002A01018"), true); is(B.isIsin("INE002A01019"), false); is(B.isIsin("US0378331005"), true);
});
test("directory resolves listings, ISIN, old symbols and bare symbols", () => {
  const d = B.createDirectory([{ key: "NSE:INFY", isin: "INE009A01021", name: "Infosys", listings: ["BSE:500209"], aliases: ["NSE:INFOSYSTCH"] }, { key: "SAMPLE:TRIVA", name: "Triva" }]);
  for (const q of ["infy", "BSE:500209", "500209", "INE009A01021", "INFOSYSTCH"]) is(d.resolve(q)?.key, "NSE:INFY", q);
  is(d.resolve("none"), null); is(d.search("tri")[0].key, "SAMPLE:TRIVA"); is(d.search("zzz").length, 0);
  assert.throws(() => B.createDirectory([{ key: "NSE:A", name: "A" }, { key: "NSE:B", name: "B", aliases: ["NSE:A"] }]), code("CONFLICT"));
  assert.throws(() => B.makeInstrument({ key: "SAMPLE:X", name: "X", isin: "INE009A01021" }));
});
test("rupee display", () => {
  is(B.formatINR(1234567.5), "₹12,34,567.50"); is(B.formatINR(-50), "-₹50.00"); is(B.formatINR(-0.001), "₹0.00"); is(B.formatINR(NaN), "–");
  is(B.formatINRCompact(99999), "₹99,999.00"); is(B.formatINRCompact(125000), "₹1.25 lakh"); is(B.formatINRCompact(99999.999), "₹1.00 lakh");
  is(B.formatINRCompact(9999999.9), "₹1.00 crore"); is(B.formatINRCompact(18.2e12), "₹18.20 lakh crore"); is(B.formatINRCompact(-3.4e9, { short: true }), "-₹340.00 Cr");
  is(B.formatPercent(1.256), "+1.26%"); is(B.formatPercent(-0.001), "0.00%"); is(B.formatNumber(6863800), "68,63,800");
  is(B.round(1.005), 1.01); is(B.round(-1.005), -1.01); is(B.round(1e-9), 0); is(B.sumINR([0.1, 0.2, -0.3]), 0); is(B.percentChange(5, 0), null);
});
test("time and financial quarters", () => {
  const t = B.parseTime("2026-12-31T20:00:00Z");
  is(B.istDate(t), "2027-01-01"); is(B.toIST(t), "2027-01-01T01:30:00+05:30"); is(B.formatIST(t), "1 Jan 2027, 01:30 IST");
  for (const x of ["2026-12-31T20:00:00", "2026-02-30T10:00:00Z", "2026-12-31", "x", null]) assert.throws(() => B.parseTime(x));
  is(B.fiscalQuarter("2026-12-30"), "FY2027-Q3"); is(B.fiscalQuarter("2027-03-31"), "FY2027-Q4"); is(B.fiscalQuarter("2027-04-01"), "FY2028-Q1");
  is(B.shiftQuarter("FY2027-Q1", -1), "FY2026-Q4"); is(B.shiftQuarter("FY2027-Q4", 1), "FY2028-Q1"); is(B.formatQuarter("FY2027-Q3"), "Q3 FY27");
  eq(B.quarterRange("FY2027-Q3"), { start: "2026-10-01", end: "2026-12-31" }); eq(B.quarterRange("FY2028-Q4"), { start: "2028-01-01", end: "2028-03-31" });
});
const at = (d, t, seg) => B.marketStatus(B.fromIST(d, t), seg);
test("calendar", () => {
  const count = (y) => { let n = 0; for (let t = Date.UTC(y, 0, 1); t < Date.UTC(y + 1, 0, 1); t += 864e5) if (B.isTradingDay(new Date(t).toISOString().slice(0, 10))) n++; return n; };
  is(count(2027), 261 - 10 + 1); is(count(2026), 261 - 16 + 2);
  for (const d of Object.keys(B.HOLIDAYS)) assert.ok(![0, 6].includes(new Date(d).getUTCDay()), d);
  is(B.nextTradingDay("2027-01-25"), "2027-01-27"); is(B.previousTradingDay("2027-04-16"), "2027-04-13");
  assert.throws(() => B.isTradingDay("2028-01-03"), code("OUT_OF_RANGE"));
});
test("session phases and their changes in 2026", () => {
  is(at("2027-01-04", "08:59").phase, "closed"); is(at("2027-01-04", "09:00").phase, "pre-open"); is(at("2027-01-04", "09:15").open, true);
  is(at("2027-01-04", "15:29").open, true); is(at("2027-01-04", "15:30").phase, "closing-auction"); is(at("2027-01-04", "15:45").phase, "closed"); is(at("2027-01-04", "15:55").phase, "post-close");
  is(at("2027-01-04", "15:44", "fno").open, true); is(at("2027-01-04", "15:45", "fno").open, false);
  is(at("2026-12-04", "15:20").phase, "closing-auction"); is(at("2026-12-04", "15:42", "fno").open, false); is(at("2026-07-31", "15:20").open, true);
  is(at("2026-02-01", "10:00").open, true); is(at("2026-11-08", "14:30").open, true); is(at("2026-11-08", "10:00").open, false);
  is(at("2027-10-29", "18:00").phase, "unannounced"); is(at("2027-01-26", "10:00").reason, "Republic Day");
  is(B.toIST(at("2027-01-01", "16:30").nextOpen), "2027-01-04T09:15:00+05:30"); is(at("2027-01-02", "10:00").nextOpen, B.fromIST("2027-01-04", "09:15"));
  is(at("2027-12-31", "17:00").nextOpen, null); is(at("2029-01-02", "10:00").phase, "unknown");
});
test("freshness", () => {
  const F = (seen, now, o) => B.freshness(B.fromIST(...seen), { now: B.fromIST(...now), segment: "equity", ...o });
  is(F(["2027-01-04", "10:00"], ["2027-01-04", "10:01"]), "live"); is(F(["2027-01-04", "10:00"], ["2027-01-04", "10:15"]), "delayed");
  is(F(["2027-01-04", "10:00"], ["2027-01-04", "11:00"]), "stale"); is(F(["2027-01-01", "15:30"], ["2027-01-03", "12:00"]), "closed");
  is(F(["2027-01-01", "15:30"], ["2027-01-04", "09:05"]), "closed"); is(F(["2026-12-31", "15:30"], ["2027-01-03", "12:00"]), "stale");
  is(F(["2027-01-05", "10:00"], ["2027-01-04", "10:00"]), "unknown"); is(F(["2020-01-01", "10:00"], ["2027-01-04", "10:00"], { quality: "sample" }), "sample");
  is(B.freshness("2027-01-01T00:00:00Z", { now: "2027-01-02T00:00:00Z", maxAge: 86400 }), "current"); is(B.freshness("nope", { maxAge: 9 }), "unknown");
});
test("records", () => {
  const T = B.defineRecord({ price: B.f.positive(), volume: B.f.integer() });
  const r = { uid: "a", instrument: "SAMPLE:TRIVA", at: "2026-12-30T15:30:00+05:30", source: { name: "Sample" }, quality: "sample", price: 1, volume: 2 };
  is(T.parse(r).at, "2026-12-30T10:00:00.000Z"); is(B.parseBatch(T, [r, { ...r }]).length, 1);
  assert.throws(() => B.parseBatch(T, [r, { ...r, price: 2 }]), code("CONFLICT"));
  for (const x of [{ quality: "live" }, { price: 0 }, { price: "1" }, { extra: 1 }, { at: undefined }, { source: { name: "x", url: "javascript:alert(1)" } }])
    assert.throws(() => B.parseBatch(T, [{ ...r, ...x }]), code("INVALID_INPUT"));
  assert.throws(() => B.parseBatch(T, [JSON.parse('{"__proto__":{"a":1}}')]), code("INVALID_INPUT"));
  is(B.defineRecord({}, { subject: "country" }).parse({ uid: "a", country: "IN", at: r.at, source: r.source, quality: "sample" }).country, "IN");
});
test("manifest and errors", () => {
  const m = { api: 2, id: "04", name: "Technical Analysis", title: "Technicals", description: "x", repository: "bloom-technical-analysis", version: "2.0.0", phase: 2, kind: "analysis", inputs: [{ name: "quotes", from: "01" }] };
  is(B.parseManifest(m).inputs[0].from, "01"); assert.throws(() => B.parseManifest({ ...m, api: 1 })); assert.throws(() => B.parseManifest({ ...m, id: "20" }));
  eq(B.toBloomError(new Error("secret path")).toJSON(), { error: { code: "INTERNAL", message: "Something went wrong", retryable: false } });
});
