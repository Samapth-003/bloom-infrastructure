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
test("rolls up each expired series once per date", () => {
  const r = run(x);
  assert.equal(r.summary.expiredSeries, 3);
  assert.equal(r.records[0].volume, 651);
});
test("edge cases", async () => {
  assert.throws(() => run({ ...x, archive: [...x.archive, x.archive[0]] }));
  assert.equal(
    run({
      ...x,
      archive: [{ ...x.archive[0], expiry: "2030-01-01T00:00:00Z" }],
    }).records.length,
    0,
  );
});
