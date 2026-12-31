// The same pure function runs in Node and the integrated Bloom dashboard.
(function () {
  "use strict";
  const metadata = {
    id: "21",
    name: "Automated Alerts",
    title: "Alerts",
    repository: "bloom-automated-alerts",
    dependencies: ["02", "17"],
    inputs: ["news", "events", "keyword", "watch", "seen"],
    description:
      "Match published news and event notices by company and optional phrase. Stable source IDs suppress repeats. The terminal checks the connected feeds while the tab is open.",
  };
  function requireValue(ok, message) {
    if (!ok) throw new TypeError(message);
  }
  function rows(value, label) {
    requireValue(
      Array.isArray(value) &&
        value.every((x) => x && typeof x === "object" && !Array.isArray(x)),
      label + " must be an array of records",
    );
    return value;
  }
  function at(x) {
    const ms = Date.parse(x);
    requireValue(
      typeof x === "string" &&
        /(Z|[+-]\d\d:\d\d)$/.test(x) &&
        Number.isFinite(ms),
      "Use timestamps with a timezone",
    );
    return ms;
  }

  function run(data) {
    requireValue(
      data && typeof data === "object" && !Array.isArray(data),
      "Expected an input object",
    );
    const keyword = String(data.keyword || "")
      .trim()
      .toLowerCase();
    requireValue(Array.isArray(data.seen ?? []), "Provide a list of seen IDs");
    const seen = new Set(data.seen),
      records = [];
    for (const [kind, items] of [
      ["News", data.news],
      ["Event", data.events],
    ]) {
      for (const r of rows(items, kind)) {
        requireValue(
          r.uid && typeof r.title === "string",
          "A publication needs a stable ID and title",
        );
        const id = kind + "-" + r.uid;
        if (seen.has(id) || (data.watch && data.watch !== r.entity)) continue;
        if (
          ![r.title, r.body, r.detail, r.category, r.kind]
            .join(" ")
            .toLowerCase()
            .includes(keyword)
        )
          continue;
        at(r.at);
        seen.add(id);
        records.push({
          id,
          kind,
          entity: r.entity,
          title: r.title,
          at: r.at,
          source: r.source,
          eventAt: r.event_at ?? null,
        });
      }
    }
    records.sort((a, b) => at(b.at) - at(a.at));
    return {
      summary: {
        unread: records.length,
        news: records.filter((x) => x.kind === "News").length,
        events: records.filter((x) => x.kind === "Event").length,
      },
      records,
      seen: [...seen],
    };
  }

  const api = Object.freeze({ ...metadata, run });
  if (typeof module === "object" && module.exports) module.exports = api;
  else (globalThis.BloomModules ??= {})[metadata.id] = api;
})();
