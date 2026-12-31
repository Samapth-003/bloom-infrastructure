// The same pure function runs in Node and the integrated Bloom dashboard.
(function () {
  "use strict";
  const metadata = {
    id: "12",
    name: "Bond Analysis",
    title: "Bonds",
    repository: "bloom-bond-analysis",
    dependencies: ["01", "09"],
    inputs: ["quotes", "economics", "bonds"],
    description:
      "Annual coupon cash flows discounted at each supplied yield on a coupon date. Macaulay duration is in years. The latest available policy rate is shown separately for context.",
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
    const end = cutoff(data.quotes);
    const policy = rows(data.economics, "economics")
      .filter(
        (r) =>
          r.entity === "IN" &&
          r.indicator === "Policy rate" &&
          r.unit === "%" &&
          at(r.at) <= end,
      )
      .sort(
        (a, b) => b.period.localeCompare(a.period) || at(b.at) - at(a.at),
      )[0];
    const records = rows(data.bonds, "bonds").map(
      ({ name, face, years, couponPct, yieldPct }) => {
        number(face, "face value", Number.MIN_VALUE);
        number(couponPct, "coupon", 0);
        number(yieldPct, "yield", -99);
        requireValue(
          Number.isInteger(years) && years > 0 && years <= 100,
          "Use 1 to 100 annual periods",
        );
        let price = 0,
          weighted = 0;
        for (let i = 1; i <= years; i++) {
          const cash = face * (couponPct / 100 + (i === years ? 1 : 0));
          const pv = cash / (1 + yieldPct / 100) ** i;
          price += pv;
          weighted += i * pv;
        }
        return {
          name,
          years,
          faceINR: face,
          couponPct,
          yieldPct,
          priceINR: price,
          durationYears: weighted / price,
        };
      },
    );
    return {
      summary: {
        bonds: records.length,
        policyRatePct: policy?.value ?? null,
        ratePeriod: policy?.period ?? null,
        asOf: day(new Date(end).toISOString()),
      },
      records,
    };
  }

  const api = Object.freeze({ ...metadata, run });
  if (typeof module === "object" && module.exports) module.exports = api;
  else (globalThis.BloomModules ??= {})[metadata.id] = api;
})();
