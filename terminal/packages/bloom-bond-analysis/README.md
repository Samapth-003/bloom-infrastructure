# Bloom Bond Analysis

Phase 2 · Function 12 · [Open the fictional demo](https://samapth-003.github.io/bloom-infrastructure/?module=12)

Annual coupon cash flows discounted at each supplied yield on a coupon date. Macaulay duration is in years. The latest available policy rate is shown separately for context.

## Run or import

Use Node 20 or later. No external packages or account are required. Run from this checkout.

```sh
npm test
node cli.js example.json
```

```js
const bloom = require('./index.js')
const data = require('./example.json')
const {summary, records} = bloom.run(data)
console.table(records)
```

`node cli.js` also reads one input object on standard input. In a browser load `index.js` as a classic script and use `window.BloomModules["12"].run(data)`. The module has no storage or network side effects.

## Data contract

Upstream data comes from [01](https://github.com/Samapth-003/bloom-real-time-market-data) · [09](https://github.com/Samapth-003/bloom-economic-analysis). Supply `quotes`, `economics`, `bonds` as illustrated in [example.json](example.json). Use the `records` arrays from version 1 views and timezone-qualified timestamps. Dates in daily series use India time. Monetary amounts use INR unless labeled otherwise. Missing metrics use null. Invalid inputs may throw TypeError.



[The integrated dashboard](https://github.com/Samapth-003/bloom-infrastructure/tree/main/terminal) includes this package. Test changes here, update the copy under `terminal/packages` and rebuild the dashboard. Examples are fictional and for descriptive research only.
