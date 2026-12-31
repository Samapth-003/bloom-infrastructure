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
test("four quarters reconcile to trailing earnings", () => {
  const s = run({
    ...x,
    sharesCrore: 10,
    statements: x.statements.map((r) => ({ ...r, profit: 5 })),
  }).summary;
  assert.equal(s.epsINR, 2);
  assert.equal(s.pe, s.marketCapCr / 20);
});
test("edge cases", async () => {
  assert.equal(
    run({
      ...x,
      statements: x.statements.filter((r) => r.period !== "2026-Q2"),
    }).summary.pe,
    null,
  );
  assert.throws(() => run({ ...x, sharesCrore: 0 }));
});
