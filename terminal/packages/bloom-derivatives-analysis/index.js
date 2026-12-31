// The same pure function runs in Node and the integrated Bloom dashboard.
(function () {
  "use strict";
  const metadata = {
    id: "13",
    name: "Derivatives Analysis",
    title: "Contract archive",
    repository: "bloom-derivatives-analysis",
    dependencies: ["01"],
    inputs: ["quotes", "archive"],
    description:
      "Aggregate historical volume and open interest by date for expired series only. Dates are bounded by the latest underlying observation. Each contract is counted once per day.",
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

  function run(data) {
    requireValue(
      data && typeof data === "object" && !Array.isArray(data),
      "Expected an input object",
    );
    const quotes = closes(data.quotes),
      daily = new Map(),
      seen = new Set(),
      contracts = new Set();
    let excluded = 0;
    for (const r of rows(data.archive, "archive")) {
      const q = quotes.get(r.entity)?.at(-1);
      requireValue(
        q && typeof r.contract === "string" && r.contract,
        "Unknown underlying or missing contract",
      );
      const expiry = at(r.expiry),
        d = day(r.at);
      if (expiry >= at(q.at) || at(r.at) > expiry) {
        excluded++;
        continue;
      }
      const key = JSON.stringify([r.entity, r.contract, r.expiry]),
        k = key + d;
      requireValue(!seen.has(k), "Duplicate daily contract");
      seen.add(k);
      contracts.add(key);
      const row = daily.get(d) || {
        date: d,
        series: 0,
        volume: 0,
        openInterest: 0,
      };
      row.series++;
      for (const field of ["volume", "openInterest"]) {
        requireValue(
          Number.isSafeInteger(r[field]) && r[field] >= 0,
          "Invalid " + field,
        );
        row[field] += r[field];
      }
      daily.set(d, row);
    }
    const records = [...daily.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    return {
      summary: {
        expiredSeries: contracts.size,
        sessions: records.length,
        volume: records.reduce((s, x) => s + x.volume, 0),
        excluded,
      },
      records,
    };
  }

  const api = Object.freeze({ ...metadata, run });
  if (typeof module === "object" && module.exports) module.exports = api;
  else (globalThis.BloomModules ??= {})[metadata.id] = api;
})();
