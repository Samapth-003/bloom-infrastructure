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
test("builds native workbook with literal text", () => {
  const z = m.workbook({ records: [{ cell: "=8+1", foo: "<data>" }] });
  assert.equal(z[0], 80);
  const xml = Buffer.from(z).toString();
  assert.ok(
    xml.includes("&lt;data&gt;") &&
      xml.includes("=8+1") &&
      !xml.includes("<f>"),
  );
});
test("edge cases", async () => {
  assert.throws(() => m.workbook({ records: [{ cell: "A".repeat(32768) }] }));
  await assert.rejects(() => m.fromAPI(() => {}, "00"));
  const r = await m.fromAPI(
    async (p) => ({
      api: 1,
      module: "01",
      records: [{ p }],
      more: p.endsWith("=0"),
    }),
    "01",
  );
  assert.equal(r.records.length, 2);
});
