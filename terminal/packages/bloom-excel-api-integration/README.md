# Bloom Excel/API Integration

Phase 3 · Function 22 · [Open the fictional demo](https://samapth-003.github.io/bloom-infrastructure/?module=22)

Turn a Bloom API view into rows for JSON or an Excel workbook. Text is stored as inline strings. Nested fields become JSON. The export uses the selected data only.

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

`node cli.js` also reads one input object on standard input. In a browser load `index.js` as a classic script and use `window.BloomModules["22"].run(data)`. The module has no storage or network side effects.

## Data contract

Upstream data comes from Any Phase 1 view. Supply `records` as illustrated in [example.json](example.json). Use the `records` arrays from version 1 views and timezone-qualified timestamps. Dates in daily series use India time. Monetary amounts use INR unless labeled otherwise. Missing metrics use null. Invalid inputs may throw TypeError.

Run `node cli.js example.json --xlsx > bloom.xlsx` in a binary-safe shell. The library also exposes `workbook({records})` as a Uint8Array and `await fromAPI(getView, id)`. Pass a function that requests a relative API v1 path in your own authenticated client. The helper follows offsets up to 100,000 rows. Export a stable snapshot to avoid concurrent updates between pages.

[The integrated dashboard](https://github.com/Samapth-003/bloom-infrastructure/tree/main/terminal) includes this package. Test changes here, update the copy under `terminal/packages` and rebuild the dashboard. Examples are fictional and for descriptive research only.
