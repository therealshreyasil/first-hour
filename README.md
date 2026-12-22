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
