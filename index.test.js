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
test("returns a traceable extract", () => {
  const r = run(x);
  assert.equal(r.records[0].uid, x.news[0].uid);
  assert.equal(r.answer, x.news[0].body);
});
test("edge cases", async () => {
  assert.equal(run({ ...x, query: "xyznone" }).answer, null);
  assert.equal(run({ ...x, query: "the and" }).records.length, 0);
});
