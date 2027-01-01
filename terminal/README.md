# Bloom Terminal

[Open Bloom](https://samapth-003.github.io/bloom-infrastructure/) · [Gateway and setup](../README.md) · [Module manifest](modules.json)

This dashboard integrates 22 functions. The public site contains only fictional data. It runs in the browser and sends no account credentials or form contents to a server. Reload to reset the demonstration. Function 20, trade execution, is outside this project.

[Download the 13 Phase 2 and 3 packages with independent Git histories](https://samapth-003.github.io/bloom-infrastructure/Bloom-Modules.zip)

Extract the archive and run `git clone -b main history/bloom-ai-research.bundle bloom-ai-research` to restore one project. Substitute the desired module name. The ZIP also contains a ready-to-use source folder for each package. The archive is a release snapshot. The links in the table open the current source.

## Module directory

Each row links to source and a working demo screen. Phase 1 uses independently deployable Python services. Phases 2 and 3 use independent Node and browser libraries. A package can run directly from its directory without the dashboard, a network connection or a database.

| Phase | ID | Source | Demo | Inputs from |
| --- | --- | --- | --- | --- |
| 0 | 00 | [bloom-infrastructure](https://github.com/Samapth-003/bloom-infrastructure) | [Home](https://samapth-003.github.io/bloom-infrastructure/) | — |
| 1 | 01 | [bloom-real-time-market-data](https://github.com/Samapth-003/bloom-real-time-market-data) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=01) | — |
| 1 | 02 | [bloom-financial-news](https://github.com/Samapth-003/bloom-financial-news) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=02) | — |
| 1 | 03 | [bloom-fundamental-analysis](https://github.com/Samapth-003/bloom-fundamental-analysis) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=03) | — |
| 2 | 04 | [bloom-technical-analysis](https://github.com/Samapth-003/bloom-technical-analysis) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=04) | 01 |
| 2 | 05 | [bloom-stock-screening](https://github.com/Samapth-003/bloom-stock-screening) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=05) | 01, 03 |
| 2 | 06 | [bloom-company-valuation](https://github.com/Samapth-003/bloom-company-valuation) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=06) | 01, 03 |
| 2 | 07 | [bloom-portfolio-management](https://github.com/Samapth-003/bloom-portfolio-management) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=07) | 01 |
| 2 | 08 | [bloom-risk-management](https://github.com/Samapth-003/bloom-risk-management) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=08) | 01, 07 |
| 1 | 09 | [bloom-economic-analysis](https://github.com/Samapth-003/bloom-economic-analysis) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=09) | — |
| 1 | 10 | [bloom-institutional-ownership](https://github.com/Samapth-003/bloom-institutional-ownership) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=10) | — |
| 1 | 11 | [bloom-analyst-research](https://github.com/Samapth-003/bloom-analyst-research) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=11) | — |
| 2 | 12 | [bloom-bond-analysis](https://github.com/Samapth-003/bloom-bond-analysis) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=12) | 01, 09 |
| 2 | 13 | [bloom-derivatives-analysis](https://github.com/Samapth-003/bloom-derivatives-analysis) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=13) | 01 |
| 2 | 14 | [bloom-currency-monitoring](https://github.com/Samapth-003/bloom-currency-monitoring) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=14) | 01 |
| 2 | 15 | [bloom-commodity-monitoring](https://github.com/Samapth-003/bloom-commodity-monitoring) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=15) | 01 |
| 1 | 16 | [bloom-supply-chain-analysis](https://github.com/Samapth-003/bloom-supply-chain-analysis) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=16) | — |
| 1 | 17 | [bloom-corporate-event-tracking](https://github.com/Samapth-003/bloom-corporate-event-tracking) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=17) | — |
| 2 | 18 | [bloom-news-analytics](https://github.com/Samapth-003/bloom-news-analytics) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=18) | 02 |
| 1 | 19 | [bloom-financial-communication](https://github.com/Samapth-003/bloom-financial-communication) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=19) | — |
| 3 | 21 | [bloom-automated-alerts](https://github.com/Samapth-003/bloom-infrastructure/tree/bloom-automated-alerts) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=21) | 02, 17 |
| 3 | 22 | [bloom-excel-api-integration](https://github.com/Samapth-003/bloom-infrastructure/tree/bloom-excel-api-integration) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=22) | Selected view |
| 3 | 23 | [bloom-ai-research](https://github.com/Samapth-003/bloom-infrastructure/tree/bloom-ai-research) | [Open](https://samapth-003.github.io/bloom-infrastructure/?module=23) | 02, 03, 11, 17 |

## Check out one integration

The ten analysis packages have their own repositories. The three Phase 3 integrations have standalone branches in Bloom Infrastructure with independent commits, tests and examples. Each branch contains only that package. The main branch contains the integrated copies under `terminal/packages`. To work on a single integration, choose one command below.

```sh
git clone --single-branch -b bloom-automated-alerts https://github.com/Samapth-003/bloom-infrastructure.git bloom-automated-alerts
git clone --single-branch -b bloom-excel-api-integration https://github.com/Samapth-003/bloom-infrastructure.git bloom-excel-api-integration
git clone --single-branch -b bloom-ai-research https://github.com/Samapth-003/bloom-infrastructure.git bloom-ai-research
```

## Run the suite

Use Python 3.11 or newer, Node 20 or newer and Git. From the infrastructure checkout use a fresh Python virtual environment. The checkout step clones only missing Phase 1 services into sibling folders and verifies their file trees. Skip that step in the complete source archive, which already includes them.

```sh
python -m pip install -r requirements.txt
python terminal/build.py --checkout --install --check --test
python manage.py test
python terminal/tests/check_stack.py
python manage.py demo
```

The launcher opens a local signed-in demo on port 8300. Keep the printed session link private. Use the gateway instructions to create a clean workspace and import your own authorized datasets. The optional dashboard bundle includes sample inputs that it selects only in demo mode.

## Work on one module

For example, from the infrastructure directory run the following.

```sh
cd terminal/packages/bloom-technical-analysis
npm test
node cli.js example.json
```

Use `require("./terminal/packages/bloom-technical-analysis").run(data)` from a Node project in the infrastructure directory. The same entry point is bundled for browsers. Each package has a focused test suite, example input, versioned metadata and a workflow for its own checkout. The manifest records the component commits and file trees used for integration. When changing a package, update its source, tests and manifest before rebuilding.

## Test a local change

Clone any linked JavaScript package beside this repository, retaining its name. For example, run these commands inside the infrastructure repository to try a change to module 04 in a signed-in local demo.

```sh
git clone https://github.com/Samapth-003/bloom-technical-analysis.git ../bloom-technical-analysis
python terminal/build.py --local 04
python manage.py demo
```

The local build uses the sibling's `index.js` in place of the packaged copy. It tests that checkout before installing the bundle and leaves the public page and source pins unchanged. Supply multiple module IDs together to try a combined change. Run `python terminal/build.py --install --check` to restore the release version. Review sibling code before running it in your session.

## Phase 4 verification and deployment

Run `python terminal/build.py --install --test` to regenerate the demo in `docs/index.html` and install the local bundle. Run with `--check` in CI to reject outdated demo files. GitHub Pages serves the committed `docs` directory from main. The public page works from a local file too. The authenticated APIs and databases run only in the local or self-hosted deployment. Review gateway deployment instructions before hosting data.

The test suite covers each library, the complete dependency graph, reference calculations, partial inputs, source citations, alert deduplication, Excel output, role checks, imports, service outages and recovery. The public snapshot and extra reference series are stored separately in `src`. Keep them fictional. Never generate the public site from a private API session.

## Browser tests

Run these commands from the infrastructure repository to exercise all 22 screens at 1440, 390 and 320 pixels. The test changes a holding and reopens its downloaded workbook to verify the values.

```sh
python -m pip install -r terminal/tests/browser-requirements.txt
python -m playwright install chromium
python terminal/tests/browser.py
```

## What to expect

- The public dashboard contains one fictional intraday session plus extra example histories for selected analyses. No licensed feed is bundled. Use the company switcher for company views, or the scope controls inside research and alerts.
- Edit example holdings, bonds, archived contracts and reference series in the current tab. Session-only inputs reset on reload. Holdings feed the risk view. Daily analytics use the last price on each observed India date.
- Connected alerts check news and events every 30 seconds while this page is open and visible, after the alerts view is opened. The static site demonstrates filtering and acknowledgement on its snapshot. No external notifications are sent.
- Excel export uses native XLSX cells with literal text. The dataset selector includes data services and the last successful analysis results in this tab. The authenticated gateway supplies JSON. Large views are limited to 100,000 rows per upstream service.
- Research uses deterministic TF-IDF search over statements, news, reports and event notices. Results quote the source passage, include publication dates and can return no matches. Read the original context for interpretation.
