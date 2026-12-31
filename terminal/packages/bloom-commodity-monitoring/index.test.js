const test = require("node:test"),
  assert = require("node:assert/strict");
const m = require("./index"),
  { run } = m,
  x = require("./example.json");
const bars = (a) =>
  a
    .map((price, i) => ({
      entity: "IN-0001",
      at: "2026-12-" + (10 + i) + "T10:00:00Z",
      price,
    }))
    .reverse();

test("independent example produces records", () => {
  const r = run(x);
  assert.ok(r.records.length > 0);
  assert.ok(Object.keys(r.summary).length);
});
test("deterministic without mutating input", () => {
  const copy = structuredClone(x);
  assert.deepEqual(run(x), run(x));
  assert.deepEqual(x, copy);
});
test("rejects missing input", () => {
  assert.throws(() => run(null));
  assert.throws(() => run({}));
});
test("uses series bounds and quote identifiers", () => {
  const r = run({
    ...x,
    commodities: [{ ...x.commodities[0], entity: "IN-0001" }],
    quotes: bars([10, 12]),
  }).records[0];
  assert.ok(Math.abs(r.changePct - 20) < 1e-6);
  assert.equal(r.latestINR, 12);
});
test("edge cases", async () => {
  assert.throws(() => run({ ...x, commodities: [{}] }));
  assert.equal(run({ ...x, commodities: [] }).summary.series, 0);
});
