// The same pure function runs in Node and the integrated Bloom dashboard.
(function () {
  "use strict";
  const metadata = {
    id: "15",
    name: "Commodity Monitoring",
    title: "Commodities",
    repository: "bloom-commodity-monitoring",
    dependencies: ["01"],
    inputs: ["quotes", "commodities"],
    description:
      "Compare recorded INR amounts per stated physical unit across the sample window. The latest market timestamp limits the series. A matching quote ID supplies observations when present.",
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
  function number(x, label, min = -Infinity) {
    requireValue(Number.isFinite(x) && x >= min, "Invalid " + label);
    return x;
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
  function day(x) {
    return new Date(at(x) + 19800000).toISOString().slice(0, 10);
  }
  function closes(quotes) {
    const byEntity = new Map();
    for (const r of rows(quotes, "quotes")) {
      requireValue(
        typeof r.entity === "string" && r.entity.length,
        "Missing quote identifier",
      );
      number(r.price, "price", Number.MIN_VALUE);
      const d = day(r.at);
      if (!byEntity.has(r.entity)) byEntity.set(r.entity, new Map());
      const series = byEntity.get(r.entity),
        prior = series.get(d);
      if (!prior || at(prior.at) < at(r.at)) series.set(d, r);
    }
    return new Map(
      [...byEntity].map(([id, s]) => [
        id,
        [...s.values()].sort((a, b) => at(a.at) - at(b.at)),
      ]),
    );
  }
  function cutoff(quotes) {
    const t = [...closes(quotes).values()].map((s) => at(s.at(-1).at));
    requireValue(t.length, "Supply at least one market observation");
    return Math.max(...t);
  }

  function run(data) {
    requireValue(
      data && typeof data === "object" && !Array.isArray(data),
      "Expected an input object",
    );
    const end = cutoff(data.quotes),
      market = closes(data.quotes),
      ids = new Set();
    const records = [];
    for (const asset of rows(data.commodities, "commodities")) {
      const { entity, name, unit } = asset;
      requireValue(
        typeof entity === "string" &&
          entity &&
          name &&
          unit &&
          !ids.has(entity),
        "Use distinct series IDs, names and units",
      );
      ids.add(entity);
      const local = rows(asset.observations ?? [], "observations")
        .filter((r) => at(r.at) <= end)
        .map((r) => ({ ...r, entity }));
      const series = market.get(entity) || closes(local).get(entity);
      if (!series?.length) continue;
      const last = series.at(-1),
        first = series[0];
      const values = series.map((q) => q.price);
      records.push({
        name,
        unit,
        latestINR: last.price,
        changePct:
          series.length > 1 ? 100 * (last.price / first.price - 1) : null,
        lowINR: Math.min(...values),
        highINR: Math.max(...values),
        from: day(first.at),
        through: day(last.at),
        source: last.source || "Provided series",
      });
    }
    return {
      summary: {
        series: records.length,
        unavailable: ids.size - records.length,
        asOf: day(new Date(end).toISOString()),
      },
      records,
    };
  }

  const api = Object.freeze({ ...metadata, run });
  if (typeof module === "object" && module.exports) module.exports = api;
  else (globalThis.BloomModules ??= {})[metadata.id] = api;
})();
