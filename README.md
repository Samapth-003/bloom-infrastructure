# Bloom: gateway and dashboard

Bloom is a workspace for Indian markets. This repository is function 00: sign-in and roles, the company list, the registry that connects the other functions, and the dashboard for phones, tablets and computers.

Each of the other functions has its own repository and works without this one. Bloom gives information only. It does not give investment advice or place trades.

## Start

You need [Node.js](https://nodejs.org) 22.13 or newer. There is nothing else to install.

```sh
node bloom.js demo     # invented companies and numbers, to look around
node bloom.js start    # your own empty workspace
```

The window prints the address to open. The first `start` prints a setup link where you create the administrator account.

**On a phone or tablet:** add `--lan` and open the printed Wi-Fi address. In the browser menu choose *Add to Home screen*. The Wi-Fi connection is not encrypted, so use it only on a network you trust. For use over the internet, put Bloom behind an HTTPS proxy on the same machine and set `PUBLIC_URL=https://your-address`.

**Online sample:** the `docs` folder is a complete static site. Without a gateway it runs on built-in sample data.

## Connect functions

Put any function's folder beside this one, under its repository name. `bloom.js` starts it and connects it. `--only 01,04` picks some. A function that stops does not affect the others, and its last good data is shown as out of date.

For a function that runs elsewhere, open Manage and enter its address and service key. The gateway checks its id, contract version and data mode before it connects.

## Companies and data

A new workspace has no companies. In Manage, import the CSV of listed securities that NSE or BSE lets you download, or add companies one by one. Rows that share an ISIN become one company with both listings.

Bloom does not include an exchange feed, and nothing here collects data from an exchange website. Import or connect data that you have the right to use.

## Roles

| | Reader | Editor | Administrator |
|---|---|---|---|
| See everything, keep a watchlist | yes | yes | yes |
| Add companies and data, post messages | | yes | yes |
| Remove companies, connect functions, manage people, see activity | | | yes |

## How it is built

| Path | What it holds |
|---|---|
| `docs/shared/` | The files every function copies: rules, server, page style |
| `docs/` | The dashboard, with no build step |
| `gateway/` | Accounts, company list, registry and the door to each function |
| `bloom.js` | The starter |

Passwords are stored as scrypt hashes. Sessions last 12 hours in an HttpOnly cookie. Service keys stay on the server. Function pages run in a sandboxed frame that cannot use the person's session.

API clients post a name and password to `/api/v2/login` and send the returned token as `Authorization: Bearer`. The main addresses are `/api/v2/workspace`, `/api/v2/{id}/view`, `/api/v2/{id}/ingest`, `/api/v2/{id}/run` and `/api/v2/{id}/stream`.

Your data is in `.bloom/`. To back it up, stop Bloom and copy that folder.

## Check

```sh
npm test
npm install --no-save playwright && npx playwright install chromium && npm run test:browser
```

## Yearly update

`docs/shared/bloom-core.js` holds the NSE and BSE holidays and trading hours for 2026 and 2027, checked on 1 January 2027 against [NSE's 2027 circular](https://nsearchives.nseindia.com/content/circulars/CMTR78111.pdf). Exchanges can change a date. Add the next year when its circular comes out, and the Muhurat trading times when they are announced. Outside those years Bloom says it does not know the hours.
