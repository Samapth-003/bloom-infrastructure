import test from "node:test";
import assert from "node:assert/strict";
import { createFeed } from "../docs/feed.js";

const rec = (n, more = {}) => ({ uid: `u${n}`, instrument: "SAMPLE:TRIVA", at: n, price: 1, ...more });
function server(count) {
  const s = { rows: Array.from({ length: count }, (_, i) => rec(count - i)), calls: 0, stale: false };
  s.get = async ({ limit, offset = 0 }) => { s.calls++; return { records: s.rows.slice(offset, offset + limit), total: s.rows.length, more: offset + limit < s.rows.length, stale: s.stale, summary: {} }; };
  return s;
}
test("reads every page, in order, once", async () => {
  const s = server(12345), feed = createFeed(s.get, { limit: 1e6 }), d = await feed.load();
  assert.equal(d.records.length, 12345); assert.equal(d.cut, false); assert.deepEqual(d.records.map((r) => r.at), s.rows.map((r) => r.at)); assert.equal(s.calls, 3);
  assert.equal(await feed.load(), d); assert.equal(s.calls, 3);
});
test("says when the device limit cuts the list", async () => {
  const d = await createFeed(server(12345).get, { limit: 10000 }).load(); assert.equal(d.records.length, 10000); assert.equal(d.cut, true); assert.equal(d.total, 12345);
});
test("new records cost one page, and a changed old record is still found", async () => {
  const s = server(12000), feed = createFeed(s.get, { limit: 1e6 }); await feed.load();
  s.rows.unshift(rec(20000)); feed.changed(1); s.calls = 0;
  let d = await feed.load(); assert.equal(s.calls, 1); assert.equal(d.records.length, 12001); assert.equal(d.records[0].uid, "u20000");
  s.rows[11000] = { ...s.rows[11000], price: 9 }; feed.changed(1); s.calls = 0;
  d = await feed.load(); assert.ok(s.calls > 1); assert.equal(d.records[11000].price, 9);
  feed.changed(); s.calls = 0; await feed.load(); assert.ok(s.calls > 1);
});
test("records added while reading are neither lost nor doubled", async () => {
  const s = server(11000), plain = s.get; let n = 0;
  const d = await createFeed(async (q) => { const r = await plain(q); if (n++ === 0) s.rows.unshift(rec(50000)); return r; }, { limit: 1e6 }).load();
  assert.equal(new Set(d.records.map((r) => r.uid)).size, d.records.length); assert.ok(d.records.length >= 11000); assert.ok(d.records.some((r) => r.uid === "u1"));
});
test("a saved copy is marked and read again next time; a failure is not remembered", async () => {
  const s = server(6000), feed = createFeed(s.get, { limit: 1e6 }); s.stale = true;
  let d = await feed.load(); assert.equal(d.stale, true); assert.equal(d.cut, true);
  s.stale = false; d = await feed.load(); assert.equal(d.records.length, 6000);
  const bad = createFeed(async () => { throw new Error("down"); }); await assert.rejects(bad.load()); await assert.rejects(bad.load());
});
test("follows the next page when the function names it", async () => {
  const s = server(47000), asked = [];
  const get = async ({ limit, after }) => { const at = after ? Number(after) : 0, more = at + limit < s.rows.length; asked.push(limit); return { records: s.rows.slice(at, at + limit), total: s.rows.length, more, ...(more ? { next: String(at + limit) } : {}) }; };
  const d = await createFeed(get, { limit: 1e6 }).load(); assert.equal(d.records.length, 47000); assert.deepEqual(asked, [5000, 20000, 20000, 20000]); assert.equal(d.cut, false);
  assert.equal((await createFeed(get, { limit: 15000 }).load()).records.length, 15000);
});
