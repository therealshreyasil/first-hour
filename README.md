# First Hour

A private, passcode-protected job radar for Founder's Office, Finance & Operations, Finance and Fundraising / Investor Relations roles at startups in Bangalore, India and remote.

It scans many job sources every 15 minutes, flags roles first seen within their first hour, and keeps a simple application pipeline. It also lists early-stage YC startups in Bangalore, India and remote, with founder names and links, so you can send cold emails.

## Run

Requires [Bun](https://bun.sh). There are no other dependencies.

```bash
bun run server.ts
```

Then open http://127.0.0.1:4321 and set a passcode on first use.

On Windows you can also use `start.cmd`. The scheduled task helper is `daily-scan.cmd`; it runs one full scan and writes to `data/daily-scan.log`.

## Data and privacy

All data stays in a local SQLite file at `data/firsthour.db`. This folder is ignored by git, so jobs, notes, passcode hash and API keys never go to the repository.

## Sources

- LinkedIn public job search (fresh roles plus a weekly 7-day sweep)
- Company job boards: Greenhouse, Ashby, Lever, SmartRecruiters
- Hacker News, GitHub hiring issues
- Remote boards: Remotive, Remote OK, We Work Remotely
- YC startup directory for cold-email targets
- Optional: Adzuna, JSearch and Serper (web and social search) keys can be added in Settings

## Roles

The matcher keeps only Founder's Office (including Chief of Staff and special projects), Finance & Operations, Finance and Fundraising / Investor Relations roles. It rejects unrelated functions such as sales, marketing, HR, accounting, tax, audit and design.

## Files

- `server.ts` — HTTP server, API and auth
- `src/` — matcher, scanner, database, sources, YC targets and cold-email builder
- `public/` — single-page web UI (Geist fonts, dark theme)
