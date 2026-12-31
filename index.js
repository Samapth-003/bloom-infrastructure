// The same pure function runs in Node and the integrated Bloom dashboard.
(function () {
  "use strict";
  const metadata = {
    id: "23",
    name: "AI Research",
    title: "Research search",
    repository: "bloom-ai-research",
    dependencies: ["02", "03", "11", "17"],
    inputs: [
      "news",
      "research",
      "events",
      "statements",
      "companies",
      "query",
      "watch",
    ],
    description:
      "Local extractive search ranks source passages with TF-IDF cosine similarity. Each result identifies its source and date. No external model, generated claims or recommendations.",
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
    const stop = new Set(
      "is are and what when of in from with for the or on to a an did how where which was does do show me about".split(
        " ",
      ),
    );
    function terms(text) {
      const counts = new Map();
      for (const word of String(text)
        .normalize("NFKC")
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) || []) {
        if (!stop.has(word)) counts.set(word, (counts.get(word) || 0) + 1);
      }
      return counts;
    }
    const index = new Map(
      rows(data.companies, "companies").map((x) => [
        x.id,
        x.name + " " + x.symbol,
      ]),
    );
    const docs = [],
      df = new Map();
    for (const [kind, items] of [
      ["News", data.news],
      ["Research", data.research],
      ["Event", data.events],
      ["Statement", data.statements],
    ]) {
      for (const r of rows(items, kind)) {
        if (data.watch && data.watch !== r.entity) continue;
        requireValue(r.uid && r.source, "Missing citation");
        at(r.at);
        const title = r.title || r.period + " statement";
        const excerpt =
          kind === "Statement"
            ? "Revenue ₹" +
              r.revenue +
              " crore and profit ₹" +
              r.profit +
              " crore. Equity ₹" +
              r.equity +
              " crore."
            : r.body || r.abstract || r.detail || "";
        const tf = terms(
          [index.get(r.entity), title, excerpt, r.category, r.tags].join(" "),
        );
        for (const word of tf.keys()) df.set(word, (df.get(word) || 0) + 1);
        docs.push({
          tf,
          kind,
          entity: r.entity,
          title,
          excerpt,
          source: r.source,
          at: r.at,
          uid: r.uid,
          url: r.url ?? null,
        });
      }
    }
    function vector(tf) {
      const weights = new Map();
      let norm = 0;
      for (const [word, n] of tf) {
        const w =
          (1 + Math.log(n)) *
          (1 + Math.log((docs.length + 1) / ((df.get(word) || 0) + 1)));
        weights.set(word, w);
        norm += w * w;
      }
      return { weights, norm: Math.sqrt(norm) };
    }
    const q = vector(terms(data.query ?? "")),
      matches = [];
    for (const { tf, ...doc } of docs) {
      const v = vector(tf);
      let dot = 0;
      for (const [word, w] of q.weights) dot += w * (v.weights.get(word) || 0);
      if (dot > 0) matches.push({ ...doc, score: dot / (q.norm * v.norm) });
    }
    const records = matches
      .sort((a, b) => b.score - a.score || at(b.at) - at(a.at))
      .slice(0, 8);
    return {
      summary: {
        indexed: docs.length,
        matches: matches.length,
        shown: records.length,
      },
      records,
      answer: records[0]?.excerpt || null,
    };
  }

  const api = Object.freeze({ ...metadata, run });
  if (typeof module === "object" && module.exports) module.exports = api;
  else (globalThis.BloomModules ??= {})[metadata.id] = api;
})();
