# First Hour

A job radar for Founder's Office, Finance & Operations, Finance and Fundraising / Investor Relations roles at startups in Bangalore, India and remote.

It scans many job sources every 15 minutes, flags roles first seen within their first hour, and keeps a simple application pipeline. It also lists early-stage YC startups in Bangalore, India and remote, with founder names and links, so you can send cold emails.

## Accounts

Anyone can create an account with an email and a password (8+ characters). Each account keeps its own shortlist, notes, next steps, pipeline, cold-email status and CSV export. Jobs and startups are scanned once for the whole app; the tracking data is separate for every account.

The server owner (passcode mode) keeps the existing single-user data in `data/firsthour.db`. Passcode setup on a fresh database is off unless `ALLOW_PASSCODE_SETUP=1` is set, so a public server cannot be claimed by a stranger.

There is no password reset email yet. Account users can change their password in Settings.

## Run locally

Requires [Bun](https://bun.sh). There are no other dependencies.

```bash
bun run server.ts
```

Then open http://127.0.0.1:4321 and create an account with your email.

On Windows you can also use `start.cmd`. The scheduled task helper is `daily-scan.cmd`; it runs one full scan and writes to `data/daily-scan.log`.

## Deploy

The repo has a `Dockerfile` that runs the app on Bun and stores SQLite in `/data`. On Railway (or any container host):

1. Create a project from this repo or run `railway up`.
2. Add a volume mounted at `/data`.
3. Set `HOST=0.0.0.0` and `DATA_DIR=/data` (the host sets `PORT`).
4. Create a public domain.

## Public pages and SEO

Anonymous visitors and search engines get server-rendered pages:

- `/` — landing page for Founder's Office, Finance & Operations, Finance and Fundraising & IR startup jobs
- `/jobs`, `/jobs/<role>`, `/jobs/<location>`, `/jobs/<role>/<location>` — listings (roles: `founders-office`, `finance-operations`, `finance`, `fundraising-ir`; locations: `bangalore`, `remote`, `india`)
- `/jobs/<job id>` — job detail page with `JobPosting` and breadcrumb structured data
- `/sitemap.xml` and `/robots.txt`

Signed-in users still get the app at `/`; `/app` always serves the app and is marked `noindex`. Set `PUBLIC_URL` (for example `https://first-hour-production.up.railway.app`) so canonical links and the sitemap use the public address.

## Traffic (footfall)

Every public page view and app load is counted on the server in the `page_views` table. The owner sees views today, last 30 days, all time, top pages and top referrers in Settings → Traffic, and can read the raw numbers at `GET /api/analytics?days=30`.

No cookies and no third-party analytics scripts are used. Visitors are counted with a daily salted hash of IP and user agent; raw IP addresses are not stored. Bot and uptime hits are stored separately and left out of the reported visit counts.

## Data and privacy

All data stays in a SQLite file at `data/firsthour.db` (or `DATA_DIR/firsthour.db`). This folder is ignored by git, so jobs, notes, password hashes, sessions and API keys never go to the repository.

## Sources

- LinkedIn public job search (fresh roles plus a weekly 7-day sweep)
- Company job boards: Greenhouse, Ashby, Lever, SmartRecruiters
- Hacker News, GitHub hiring issues
- Remote boards: Remotive, Remote OK, We Work Remotely
- YC startup directory for cold-email targets
- Optional: Adzuna, JSearch and Serper (web and social search) keys can be added in Settings by the app owner

## Roles

The matcher keeps only Founder's Office (including Chief of Staff and special projects), Finance & Operations, Finance and Fundraising / Investor Relations roles. It rejects unrelated functions such as sales, marketing, HR, accounting, tax, audit and design.

## Files

- `server.ts` — HTTP server, API, auth routes and ownership checks
- `src/` — auth (email accounts and owner passcode), matcher, scanner, database, sources, YC targets and cold-email builder
- `public/` — single-page web UI (Geist fonts, dark theme)
- `Dockerfile` — container build for hosting
