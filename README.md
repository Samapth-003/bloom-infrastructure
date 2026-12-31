# Bloom Infrastructure

[Open the public Bloom demo](https://samapth-003.github.io/bloom-infrastructure/) · [All 22 functions](terminal/README.md) · [Integration tests](terminal/tests)

Run `python terminal/build.py --checkout --install` from this Git checkout to add all phases to the local launcher. The complete source archive already contains all nine sibling services.

Phase 0 provides the central directory, roles, sessions, write audit, data validation and collection API, dashboard, local launcher and deployment configuration. Nine Phase 1 services can be checked out, changed, tested and released separately. The gateway calls their versioned HTTP interfaces. It imports no feature implementation.

## Run locally

Python 3.12 is recommended. Place any feature repositories next to this repository under their original names. From this folder run the following with a clean Python environment.

```sh
python -m pip install -r requirements.txt
python manage.py demo --only 01
```

Use `python manage.py demo` for all nine services. The launcher opens a loopback dashboard at port 8300 with a temporary demo session. Use `--no-browser` on a headless machine. Keep the printed link private. Change the base port with `--port 8400`. Module ports equal the base plus the module number. Press Ctrl+C to stop. A restart preserves the data.

Only the gateway and selected services are required. For instance `python manage.py demo --only 02 11` runs news and research. Disabled features are greyed out. To develop the gateway alone, install requirements and run `python -m unittest discover -s tests -v`. Run `python manage.py test` with all ten checkouts for the complete unit suite.

## Data boundaries

| ID | Repository | Default port | Owns |
| --- | --- | --- | --- |
| 00 | bloom-infrastructure | 8300 | User access, company IDs, audit and last collected views |
| 01 | bloom-real-time-market-data | 8301 | INR quotes, session statistics, server-sent events |
| 02 | bloom-financial-news | 8302 | Articles, publication times, countries and topics |
| 03 | bloom-fundamental-analysis | 8303 | Quarterly statements and financial ratios |
| 09 | bloom-economic-analysis | 8309 | Country indicators, revisions and changes |
| 10 | bloom-institutional-ownership | 8310 | FPI, DII, promoter and other shareholdings |
| 11 | bloom-analyst-research | 8311 | Report metadata, abstracts and tags |
| 16 | bloom-supply-chain-analysis | 8316 | Directed supplier and customer links |
| 17 | bloom-corporate-event-tracking | 8317 | Publication and event schedules |
| 19 | bloom-financial-communication | 8319 | Team messages and replies |

The directory in `bloom_infrastructure/registry.json` is the integration contract. Additions require an explicit registry entry and a compatible dashboard view. The gateway checks module ID, mode and API major version. Each service owns one SQLite file, independent key, build, API and package. No cross-module SQL or shared writable tables are used.

The gateway saves a read-through snapshot of the first unfiltered page per data service. When a service becomes unreachable that snapshot is marked stale and includes its capture time. Successful gateway writes invalidate the snapshot. There is no fallback for filtered pages, messages or authentication failures. The gateway records successful imports in its central audit table. A direct trusted-service write bypasses that audit. A service write and central audit update are separate transactions. Retry an uncertain data import using the same stable UIDs.

## Start with empty data

Create a local administrator once. Account changes use the local command line.

```sh
python manage.py user --name admin --role admin
python manage.py user --name research --role editor
python manage.py user --name viewer --role reader
python manage.py start
```

Running the user command again with the same name resets the password and revokes previous sessions. Reader access covers all modules and rooms. Editors can import records and post messages. Administrators also maintain the directory and inspect the audit. Sessions expire after eight hours. Sign out when finished. One edit or query never requires credentials for the other feature repositories.

Demo and empty-data profiles use separate state directories. Use only synthetic records in the demo. In empty-data mode register companies before importing. The following example uses a fictional company and price.

```python
from getpass import getpass
from bloom_infrastructure.client import Client

client = Client()
client.login("admin", getpass())
try:
    client.company(id="IN-0999", symbol="EXAMPLE", name="Example Systems", sector="Technology")
    print(client.ingest("01", [{
        "uid": "example-001", "entity": "IN-0999", "source": "Example feed",
        "at": "2026-12-30T10:15:00+05:30", "price": 120.25,
        "previous_close": 119.30, "volume": 400
    }]))
    print(client.view("01", entity="IN-0999")["summary"])
finally:
    client.logout()
    client.close()
```

Click Refresh to reload the directory. Integrate a provider by mapping its records to the module schema. Feed a single JSON array to `python -m bloom_infrastructure.client 02 --user research` on standard input. For continuous input, set the short-lived BLOOM_TOKEN environment variable in the trusted adapter and pipe newline-delimited JSON into `python -m bloom_infrastructure.client 01 --jsonl`. Each line is a record or batch. The client stops on the first rejected batch. Renew sessions when they expire. There is no built-in exchange, publisher or proprietary research subscription.

## Gateway API

Open `/docs` on the gateway for the request shapes. Send the session token as an Authorization header using the Bearer scheme. Module IDs have two digits.

| Method and path | Purpose |
| --- | --- |
| POST /api/v1/login | Exchange name and password for a temporary token |
| POST /api/v1/logout | Revoke the current token |
| GET /api/v1/workspace | Company directory, enabled modules, data mode and current user |
| POST /api/v1/companies | Register a stable ID or update its symbol, name and sector |
| GET /api/v1/{id}/schema | Read the record schema |
| POST /api/v1/{id}/ingest | Upsert 1–5,000 records with a maximum body of 4 MiB |
| GET /api/v1/{id}/view | Records and summary with optional entity, offset and limit |
| POST /api/v1/messages | Post to a company room with optional reply_to |
| GET /api/v1/audit | Most recent 100 successful directory and ingest operations |

Use a source-specific UID within each entity. The same payload is idempotent. A changed payload updates that record, except for immutable messages. Keep separate IDs for distinct disclosures or observations. A complete batch is validated before persistence. Use ISO 8601 timestamps with an offset. Stores use UTC and the UI uses IST. Module 09 takes two-letter country identifiers. Supply chain references must name registered companies.

The dashboard polls the quote and message views every three seconds. The quote service also supports server-sent events for trusted backend clients. Data pages default to 2,000 records. Summaries, charts, filters and exports apply to the returned page. For a long series page through the records and aggregate the required window in your consumer. The sample records and company names are fictional.

## Containers and deployment

Each service can run on its own host. To run a local Docker Compose stack, first create the administrator with `python manage.py user`. Then run `python manage.py compose` and copy the command it prints. Add `--only 01` to build a subset. Use `python manage.py user --demo --name tester` and `python manage.py compose --demo` for a separate sample installation. Sign in as tester. Keep generated state files private. Compose uses named module volumes, separate from native module databases. The central state directory is mounted into the gateway. Use separate `--state` directories for container and native deployments. Back up SQLite files consistently before upgrading.

For individually hosted services, supply the gateway process with SETTINGS pointing to a private JSON file and CENTRAL_DB pointing to its central SQLite file. Prepare the account in that database with `python manage.py user --state PATH`. Launch with `python -m bloom_infrastructure.app`. A one-service settings file has this shape.

```json
{
  "demo": false,
  "services": {
    "01": {
      "url": "https://quotes.example.invalid",
      "key": "replace-with-the-same-random-service-key-as-module-01"
    }
  }
}
```

Generate a different high-entropy service key for every module. Never expose a service key to the browser. Keep module ports private and use TLS, access controls, isolated storage, backups and monitoring before a network rollout. Replace the placeholder URL and key with infrastructure you control. Each workflow builds its own service on main and pull requests. A vX.Y.Z tag requests a versioned image publication in GitHub Container Registry. A registry image still needs a running host.

## Updating one module

1. Create a branch in the module repository. Change its domain logic and tests there.
2. Run that repository's tests and the gateway with just that service enabled.
3. Preserve the v1 response fields or introduce a new version and update the consumer first.
4. Merge the module branch into its own main and tag its release. Update its service deployment and verify the health response and a view.
5. Roll back by restoring its earlier compatible image and, if required, its own storage snapshot.

This is a local development release. Multi-tenant isolation, licensed data connectors, capacity planning, disaster recovery and a public production rollout remain separate work. Trade execution is excluded.


## Integrated dashboard

[Bloom Terminal](terminal/README.md) integrates the nine services and the thirteen additional research and integration packages. Its builder writes an optional browser bundle to `bloom_infrastructure/static/terminal.js`. The gateway works independently without this file. Only install bundles built from trusted code. The dashboard runs the bundle in the signed-in session. The public demo uses fictional records and requires no account.
