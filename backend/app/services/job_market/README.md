# Job market extractor

Collects Singapore job postings from Glassdoor and LinkedIn through
[CloakBrowser](https://github.com/CloakHQ/CloakBrowser) and stores them as
canonical rows in `job_market_postings`.

> **Terms of service.** Both boards restrict automated access in their terms.
> This feature ships disabled (`JOB_MARKET_ENABLED=false`) so each operator
> makes that call deliberately, after reviewing the boards' terms and robots
> policy for their jurisdiction.

## Enabling

1. Get a CloakBrowser licence key (free tier: <https://cloakbrowser.dev/free>) and
   put it in `backend/.env` as `CLOAKBROWSER_LICENSE_KEY`. It is only read by
   the sidecar container, never by the backend.
2. Start the sidecar: `docker compose --profile job-market up -d cloakbrowser`.
3. In `backend/.env`:

   ```dotenv
   JOB_MARKET_ENABLED=true
   JOB_MARKET_CLOAKBROWSER_CDP_URL=http://cloakbrowser:9222
   # Optional but recommended on these boards; passed to cloakserve per connection.
   JOB_MARKET_PROXY_URL=http://user:pass@residential-proxy:port
   ```

   Restart the API and worker. Outside compose, run
   `cloakserve --idle-timeout=600` yourself and point the URL at it.

The sidecar holds a patched Chromium per fingerprint seed
(`JOB_MARKET_FINGERPRINT_SEED`, default `12001`) with `timezone=Asia/Singapore`
and `locale=en-SG`, and reaps it ten minutes after the last run disconnects.

## API

All routes are under `/api/v1/job-market`.

| Method | Path | Permission | Purpose |
| --- | --- | --- | --- |
| GET | `/sources` | `job_market:view` | Boards known to this build, whether collection is on and configured, any run in flight |
| GET | `/postings` | `job_market:view` | Saved postings; filters `source`, `company`, `limit`, `offset` |
| GET | `/runs` | `job_market:view` | Recent runs; filters `source`, `limit` |
| GET | `/runs/{run_id}` | `job_market:view` | One run and how it ended |
| POST | `/runs` | `job_market:run` | Queue a collection for one board now (`{"source": "glassdoor"}` or `"linkedin"`) |

`job_market:view` is held by every role. `job_market:run` is granted to owner,
admin and operator; app admins hold it through their superuser context. A
second run for a board that already has one queued or running is refused with
409 `JOB_MARKET_RUN_IN_FLIGHT`; an unconfigured deployment answers 503 naming
the missing setting.

The worker also runs `collect-job-market` daily, which queues the same per-board
runs when the feature is enabled and configured. Nothing is queued while it is
off.

## How a run works

1. `POST /runs` inserts a `job_market_runs` row (status `queued`) and enqueues
   `run-job-market` in the same transaction.
2. The worker (`app/worker/tasks/job_market_tasks.py`) opens its own session and
   marks the run `running`.
3. `CloakBrowserFetcher` asks the sidecar's `/json/version` for the seed's
   browser WebSocket, opens a tab through raw CDP (`Target.createTarget`,
   `Page.navigate`, `Runtime.evaluate`), reads `outerHTML`, and closes the tab.
4. `parser.py` turns the listing into postings:
   - Glassdoor: `[data-test="jobListing"]` cards; `?jl=` / `data-jobid` as the
     board id; "30d+" ages resolved against the run start.
   - LinkedIn: `base-search-card` cards; the job urn or `/jobs/view/...-<id>`
     as the board id; ISO `<time datetime>` or relative ages.
   - JSON-LD `JobPosting`/`ItemList` as a fallback when no card matches.
   - Salaries (`$83K - $100K`, `S$5,000 - S$7,000 a month`, `Up to $9,000`)
     become `salary_min`/`salary_max` as `Numeric(12, 2)` plus `currency`
     (`SGD` by default, mapped from `S$`, `US$`, `HK$`, `A$`, `€`, `£`). The
     original text and pay period go into `raw`, because `raw` is where
     non-canonical material lives.
   - `posted_at` comes from `<time>`, `datePosted`, or the relative age.
5. Postings are upserted by `dedupe_key = sha256("<source>:<board id or url>")`,
   preserving `first_seen_at` and refreshing `last_seen_at`; the run records
   counts or the failure message.

`JOB_MARKET_MAX_POSTINGS` (default 100) caps how many postings one run saves.

## Layout

- `sources.py` — known boards and the settings holding their Singapore listing URLs.
- `cloakbrowser.py` — CDP fetcher (`CloakBrowserFetcher`, `JobMarketFetcher` protocol).
- `parser.py` — HTML/JSON-LD to `CollectedPosting`, salary/date helpers.
- `service.py` — `JobMarketService`: source state, queueing, `execute_run`.

Persistence lives in `app/db/models/job_market.py` and
`app/repositories/job_market.py`; HTTP in `app/api/routes/v1/job_market.py`;
schemas in `app/schemas/job_market.py`.
