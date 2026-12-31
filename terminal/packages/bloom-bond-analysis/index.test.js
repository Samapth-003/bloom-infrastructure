const test = require("node:test"),
  assert = require("node:assert/strict");
const m = require("./index"),
  { run } = m,
  x = require("./example.json");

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
test("par coupon and zero coupon duration", () => {
  const r = run(x).records;
  assert.ok(Math.abs(r[0].priceINR - 1000) < 1e-7);
  assert.equal(r.at(-1).durationYears, 10);
});
test("edge cases", async () => {
  assert.throws(() => run({ ...x, bonds: [{ ...x.bonds[0], years: 0 }] }));
  assert.equal(run({ ...x, economics: [] }).summary.policyRatePct, null);
});
