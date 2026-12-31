const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const registry = require("../modules.json"),
  snapshot = require("../src/snapshot.json"),
  extras = require("../src/demo-inputs.json");
const from = (id) => snapshot[id + "/view"].records;
const mod = (id) => require(path.join("..", registry[id].path));
const input = {
  ...extras,
  companies: snapshot.workspace.companies,
  quotes: [...extras.history, ...from("01")],
  news: from("02"),
  statements: from("03"),
  economics: from("09"),
  research: from("11"),
  events: from("17"),
  entity: snapshot.workspace.companies[0].id,
  query: "chip design",
  records: from("02"),
};
test("registry resolves all 22 functions without cycles", () => {
  const seen = new Set();
  function visit(id, stack = []) {
    assert(!stack.includes(id));
    if (seen.has(id)) return;
    assert(registry[id]);
    for (const key of registry[id].dependencies) visit(key, [...stack, id]);
    seen.add(id);
  }
  Object.keys(registry).forEach((i) => visit(i));
  assert.equal(seen.size, 23);
  assert.equal(seen.has("20"), false);
  for (const [id, v] of Object.entries(registry)) {
    if (v.phase === 1) assert.equal(snapshot[id + "/view"].module, id);
    if (v.phase >= 2) {
      assert.equal(mod(id).id, id);
      assert.deepEqual(mod(id).dependencies, v.dependencies);
    }
  }
});
test("the public dataset is self-contained and marked as fictional", () => {
  assert(snapshot.workspace.demo);
  for (const [k, v] of Object.entries(snapshot)) {
    if (k === "workspace") continue;
    assert(v.demo && !v.stale && !v.more);
    assert.equal(v.records.length, v.total);
  }
});
test("all analytics return finite data using a shared snapshot", () => {
  const positions = mod("07").run(input).records;
  for (const [id, v] of Object.entries(registry)) {
    if (v.phase < 2) continue;
    const out = mod(id).run({ ...input, positions });
    assert(out.records.length > 0, id);
    JSON.stringify(out, (key, value) => {
      if (typeof value === "number") assert(Number.isFinite(value), key);
      return value;
    });
  }
});
test("quantities flow through holdings, historical risk and Excel", () => {
  const holdings = mod("07").run(input);
  const result = mod("08").run({ ...input, positions: holdings.records });
  assert.equal(result.records.at(-1).valueINR, holdings.summary.valueINR);
  assert.equal(result.records.length, 61);
  assert(mod("22").workbook(result).length > 500);
});
test("alerts fire once for a new source record and research cites it", () => {
  const seen = mod("21").run(input).seen;
  const story = {
    ...input.news[0],
    uid: "test-item",
    title: "Fresh xylochip publication",
  };
  const updated = {
    ...input,
    seen,
    news: [...input.news, story],
    query: "xylochip",
  };
  assert.equal(mod("21").run(updated).records.length, 1);
  assert.equal(mod("23").run(updated).records[0].uid, story.uid);
});
test("partial reporting does not invent missing values", () => {
  assert.equal(
    mod("06").run({
      ...input,
      statements: input.statements.filter((s) => s.period.endsWith("Q3")),
    }).summary.pe,
    null,
  );
  assert.throws(() =>
    mod("08").run({ ...input, positions: [{ entity: "absent", quantity: 1 }] }),
  );
});
