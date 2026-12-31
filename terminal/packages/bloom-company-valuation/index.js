// The same pure function runs in Node and the integrated Bloom dashboard.
(function () {
  "use strict";
  const metadata = {
    id: "06",
    name: "Company Valuation",
    title: "Valuation",
    repository: "bloom-company-valuation",
    dependencies: ["01", "03"],
    inputs: ["quotes", "statements", "entity", "sharesCrore"],
    description:
      "Historical multiples from the latest quote, reported equity and an assumed share count in crore. Earnings require four consecutive quarters. Losses and nonpositive equity leave the corresponding multiple blank.",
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
  function reports(statements, id, cutoff) {
    const periods = new Map();
    for (const r of rows(statements, "statements")) {
      if (r.entity !== id || at(r.at) > at(cutoff)) continue;
      requireValue(
        /^\d{4}-Q[1-4]$/.test(r.period),
        "Expected a YYYY-Qn period",
      );
      const old = periods.get(r.period);
      if (!old || at(old.at) < at(r.at)) periods.set(r.period, r);
    }
    return [...periods.values()].sort((a, b) =>
      b.period.localeCompare(a.period),
    );
  }

  function run(data) {
    requireValue(
      data && typeof data === "object" && !Array.isArray(data),
      "Expected an input object",
    );
    const q = closes(data.quotes).get(data.entity)?.at(-1);
    requireValue(q, "Missing company quote");
    const shares = number(
      data.sharesCrore,
      "shares in crore",
      Number.MIN_VALUE,
    );
    const r = reports(data.statements, data.entity, q.at).slice(0, 4);
    requireValue(r.length, "Missing company statements");
    const serial = (x) =>
      Number(x.period.slice(0, 4)) * 4 + Number(x.period.at(-1));
    const full = r.length === 4 && serial(r[0]) - serial(r[3]) === 3;
    const records = r.map((x) => ({
      period: x.period,
      profitCr: number(x.profit, "profit"),
      equityCr: number(x.equity, "equity"),
      reported: day(x.at),
    }));
    const cap = q.price * shares,
      earnings = full ? records.reduce((sum, x) => sum + x.profitCr, 0) : null;
    return {
      summary: {
        marketCapCr: cap,
        epsINR: full ? earnings / shares : null,
        pe: earnings > 0 ? cap / earnings : null,
        pb: r[0].equity > 0 ? cap / r[0].equity : null,
        asOf: day(q.at),
      },
      records,
    };
  }

  const api = Object.freeze({ ...metadata, run });
  if (typeof module === "object" && module.exports) module.exports = api;
  else (globalThis.BloomModules ??= {})[metadata.id] = api;
})();
