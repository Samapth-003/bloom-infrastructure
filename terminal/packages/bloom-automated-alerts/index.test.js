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
test("acknowledging an alert prevents repeats", () => {
  const r = run(x);
  assert.equal(run({ ...x, seen: r.seen }).summary.unread, 0);
  assert.equal(run({ ...x, keyword: "CHIP DESIGN" }).summary.news, 1);
});
test("edge cases", async () => {
  assert.equal(run({ ...x, watch: "absent" }).records.length, 0);
  assert.throws(() => run({ ...x, events: [{}] }));
});
