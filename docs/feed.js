/** Collects every record of a view, page by page, and keeps it current without loading it all again. No page, no clock. */
const PAGE = 5000, LONG_PAGE = 20000, TOGETHER = 4;
const keyOf = (r) => `${r.instrument ?? r.country} ${r.uid}`;

/**
 * get({ limit, offset?, after? }) returns one page of a view, newest first. limit caps how many records are kept.
 * load() gives { records, total, cut, stale }. changed(n) says that n records changed since; changed() says that anything may have.
 */
export function createFeed(get, { limit = PAGE, progress = () => {} } = {}) {
  let held = null, known = new Map(), dirty = true, waiting = 0;
  const whole = async (first) => {
    const pages = [first.records], end = Math.min(first.total, limit), offsets = [];
    for (let at = PAGE; at < end; at += PAGE) offsets.push(at);
    let read = first.records.length;
    // A page that names the next one is followed in order. Older functions count past earlier records instead.
    for (let next = first.next; next && read < end;) {
      const page = await get({ limit: LONG_PAGE, after: next });
      pages.push(page.records); read += page.records.length; next = page.next;
      progress(Math.min(read, end), end);
    }
    if (first.next) offsets.length = 0;
    const worker = async () => {
      for (let at; (at = offsets.shift()) !== undefined;) {
        const page = await get({ limit: PAGE, offset: at });
        pages[at / PAGE] = page.records; read += page.records.length;
        progress(Math.min(read, end), end);
      }
    };
    await Promise.all(Array.from({ length: TOGETHER }, worker));
    // A record added while reading moves the later pages down, so one can arrive twice. It is never skipped.
    const all = new Map();
    for (const r of pages.flat()) if (!all.has(keyOf(r))) all.set(keyOf(r), r);
    known = all;
    return [...all.values()].slice(0, limit);
  };
  return {
    changed(count) { if (Number.isFinite(count)) waiting += count; else dirty = true; },
    async load() {
      if (held && !dirty && !waiting) return held;
      const expected = waiting, full = dirty || !held;
      waiting = 0; dirty = false;
      try {
        const first = await get({ limit: Math.min(PAGE, limit) });
        if (first.stale) { dirty = true; return { ...first, total: first.total, cut: first.more, stale: true }; }
        let records = null;
        if (!full) {
          const fresh = new Set();
          let different = 0;
          for (const r of first.records) {
            const k = keyOf(r), old = known.get(k);
            fresh.add(k);
            if (!old || JSON.stringify(old) !== JSON.stringify(r)) { different++; known.set(k, r); }
          }
          // Every change is on the newest page: join it to what is held. Otherwise an older record changed, so read it all.
          if (different >= expected && known.size >= Math.min(first.total, limit)) records = [...first.records, ...held.records.filter((r) => !fresh.has(keyOf(r)))].slice(0, limit);
        }
        records ??= await whole(first);
        return (held = { ...first, records, more: first.total > records.length, cut: first.total > records.length, stale: false });
      } catch (e) { dirty = true; throw e; }
    },
  };
}
