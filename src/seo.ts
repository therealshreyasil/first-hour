import type { Job } from "./db";
import { getJob, listJobs } from "./db";
import { SOURCE_LABELS } from "./resume";

/**
 * Public, server-rendered pages for search engines and anonymous visitors:
 * landing page, job listings by role and location, job detail pages with
 * JobPosting structured data, sitemap.xml and robots.txt.
 */

/* ---------------- helpers ---------------- */

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clampText(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[,.;:\s]+$/, "") + "…";
}

/** Keep the company name and site name in the title tag even when the job title is long. */
function jobTitleTag(title: string, company: string): string {
  const max = 70;
  const suffix = " | First Hour";
  const companyPart = company ? ` at ${company}` : "";
  const base = `${title}${companyPart}`;
  if ((base + suffix).length <= max) return base + suffix;
  const room = max - (companyPart + suffix).length;
  if (room >= 24) return clampText(title, room) + companyPart + suffix;
  return clampText(base, max);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dateLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (isNaN(t)) return "";
  const d = new Date(t);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function jobDate(j: Job): string {
  return j.posted_at || j.fresh_at || (j.listed_date ? `${j.listed_date}T00:00:00.000Z` : j.first_seen_at);
}

/* ---------------- roles and locations ---------------- */

interface RoleDef {
  slug: string;
  label: string;
  title: string;
  blurb: string;
  keywords: string;
  match: (j: Job) => boolean;
}

function hasTag(j: Job, words: string[]): boolean {
  return (j.tags || []).some((t) => words.some((w) => String(t).toLowerCase().includes(w)));
}

export const ROLES: Record<string, RoleDef> = {
  "founders-office": {
    slug: "founders-office",
    label: "Founder's Office",
    title: "Founder's Office",
    blurb:
      "Founder's Office, Chief of Staff and special projects roles at startups. Strategy, fundraising support, research and running cross-team work directly with the founder.",
    keywords: "founder's office jobs, chief of staff jobs, special projects, founder's associate",
    match: (j) => hasTag(j, ["founder's office", "chief of staff"]),
  },
  "finance-operations": {
    slug: "finance-operations",
    label: "Finance & Operations",
    title: "Finance & Operations",
    blurb:
      "Finance & Operations and business operations roles at startups: reporting, MIS, runway, vendor and process ownership, and the finance side of day-to-day execution.",
    keywords: "finance and operations jobs, startup finance ops, business operations jobs",
    match: (j) => hasTag(j, ["finance & ops"]),
  },
  finance: {
    slug: "finance",
    label: "Finance",
    title: "Finance",
    blurb:
      "Finance, FP&A, investment and strategy roles at startups: financial modelling, MIS and cohort analysis, due diligence, budgeting and investor reporting.",
    keywords: "startup finance jobs, FP&A jobs, financial analyst jobs, investment analyst jobs",
    match: (j) => hasTag(j, ["finance"]) && !hasTag(j, ["finance & ops"]),
  },
  "fundraising-ir": {
    slug: "fundraising-ir",
    label: "Fundraising & Investor Relations",
    title: "Fundraising & IR",
    blurb:
      "Fundraising and Investor Relations roles at startups: investor decks, data rooms, due diligence, cap table work and investor updates.",
    keywords: "fundraising jobs, investor relations jobs, investment banking analyst startup jobs",
    match: (j) => hasTag(j, ["fundraising & ir"]),
  },
};

interface LocDef {
  slug: string;
  label: string;
  locType: string;
  inPhrase: string;
  blurb: string;
}

export const LOCATIONS: Record<string, LocDef> = {
  bangalore: {
    slug: "bangalore",
    label: "Bangalore",
    locType: "bangalore",
    inPhrase: "in Bangalore",
    blurb:
      "Startup roles in Bangalore (Bengaluru), India, across Founder's Office, Finance & Operations, Finance and Fundraising & Investor Relations.",
  },
  remote: {
    slug: "remote",
    label: "Remote",
    locType: "remote",
    inPhrase: "remote",
    blurb:
      "Remote-first startup roles open to people in India across Founder's Office, Finance & Operations, Finance and Fundraising & Investor Relations.",
  },
  india: {
    slug: "india",
    label: "India",
    locType: "india",
    inPhrase: "in India",
    blurb:
      "Startup roles in India across Founder's Office, Finance & Operations, Finance and Fundraising & Investor Relations.",
  },
};

export const ROLE_ORDER = ["founders-office", "finance-operations", "finance", "fundraising-ir"];
export const LOC_ORDER = ["bangalore", "remote", "india"];

function primaryRole(j: Job): RoleDef {
  for (const slug of ROLE_ORDER) {
    if (ROLES[slug].match(j)) return ROLES[slug];
  }
  return ROLES.finance;
}

function locLabel(j: Job): string {
  if (j.loc_type === "bangalore") return "Bangalore";
  if (j.loc_type === "remote") return "Remote";
  if (j.loc_type === "india") return "India";
  return j.location || "India";
}

function sourceLabel(id: string): string {
  return SOURCE_LABELS[id] || id || "the job page";
}

export function jobPath(j: { id: string }): string {
  return `/jobs/${encodeURIComponent(j.id)}`;
}

/* ---------------- public job pool ---------------- */

/** Jobs that are visible to anonymous visitors and search engines. */
export function publicJobs(): Job[] {
  return listJobs().filter((j) => j.status !== "hidden" && /^https?:/i.test(j.url || "") && j.title && j.company);
}

export function filterJobs(jobs: Job[], roleSlug?: string, locSlug?: string): Job[] {
  let list = jobs;
  if (roleSlug) {
    const role = ROLES[roleSlug];
    if (!role) return [];
    list = list.filter(role.match);
  }
  if (locSlug) {
    const loc = LOCATIONS[locSlug];
    if (!loc) return [];
    list = list.filter((j) => j.loc_type === loc.locType);
  }
  return list;
}

/* ---------------- shared layout ---------------- */

interface Meta {
  title: string;
  description: string;
  canonical: string;
  base: string;
  robots?: string;
  ogType?: string;
  jsonLd?: unknown[];
}

function layout(meta: Meta, body: string): string {
  const ld = (meta.jsonLd || [])
    .map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`)
    .join("\n  ");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="theme-color" content="#08090a">
  <title>${esc(meta.title)}</title>
  <meta name="description" content="${esc(meta.description)}">
  <meta name="robots" content="${esc(meta.robots || "index,follow,max-image-preview:large")}">
  <link rel="canonical" href="${esc(meta.canonical)}">
  <meta property="og:site_name" content="First Hour">
  <meta property="og:locale" content="en_IN">
  <meta property="og:type" content="${esc(meta.ogType || "website")}">
  <meta property="og:title" content="${esc(meta.title)}">
  <meta property="og:description" content="${esc(meta.description)}">
  <meta property="og:url" content="${esc(meta.canonical)}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${esc(meta.title)}">
  <meta name="twitter:description" content="${esc(meta.description)}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/seo.css">
  ${ld}
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="site-head">
    <div class="wrap head-in">
      <a class="brand" href="/">
        <span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="16" cy="16" r="11.5"/><path d="M16 9.5V16l4.5 3"/></svg></span>
        First Hour
      </a>
      <nav class="site-nav" aria-label="Main">
        <a href="/jobs">All jobs</a>
        <a href="/jobs/founders-office">Founder's Office</a>
        <a href="/jobs/finance">Finance</a>
        <a href="/jobs/finance-operations">Finance &amp; Ops</a>
        <a href="/jobs/fundraising-ir">Fundraising &amp; IR</a>
        <a href="/jobs/remote">Remote</a>
      </nav>
      <a class="head-cta" href="/app">Sign in</a>
    </div>
  </header>
  <main id="main">
${body}
  </main>
  <footer class="site-foot">
    <div class="wrap">
      <div class="foot-grid">
        <div>
          <p class="foot-brand">First Hour</p>
          <p class="foot-note">Startup roles in Founder's Office, Finance &amp; Operations, Finance and Fundraising &amp; IR, scanned every 15 minutes from public job boards.</p>
        </div>
        <div>
          <p class="foot-head">Roles</p>
          <a href="/jobs/founders-office">Founder's Office jobs</a>
          <a href="/jobs/finance-operations">Finance &amp; Operations jobs</a>
          <a href="/jobs/finance">Finance jobs</a>
          <a href="/jobs/fundraising-ir">Fundraising &amp; IR jobs</a>
        </div>
        <div>
          <p class="foot-head">Locations</p>
          <a href="/jobs/bangalore">Jobs in Bangalore</a>
          <a href="/jobs/remote">Remote jobs</a>
          <a href="/jobs/india">Jobs in India</a>
          <a href="/jobs">All startup jobs</a>
        </div>
        <div>
          <p class="foot-head">First Hour</p>
          <a href="/app">Sign in or create an account</a>
          <a href="/jobs/founders-office/bangalore">Founder's Office jobs in Bangalore</a>
          <a href="/jobs/finance/bangalore">Finance jobs in Bangalore</a>
        </div>
      </div>
      <p class="foot-legal">© ${new Date().getUTCFullYear()} First Hour. Job details come from public job boards and are linked to their source.</p>
    </div>
  </footer>
</body>
</html>`;
}

function breadcrumbLd(base: string, crumbs: { name: string; path: string }[]): unknown {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: base + c.path,
    })),
  };
}

function jobCard(j: Job): string {
  const role = primaryRole(j);
  const posted = dateLabel(jobDate(j));
  return `<article class="job-card">
      <div class="job-top"><span class="job-role">${esc(role.label)}</span><span class="job-loc">${esc(j.location || locLabel(j))}</span></div>
      <h3 class="job-title"><a href="${esc(jobPath(j))}">${esc(j.title)}</a></h3>
      <p class="job-co">${esc(j.company)}</p>
      <div class="job-meta">${j.salary ? `<span>${esc(j.salary)}</span>` : ""}${posted ? `<span>Posted ${esc(posted)}</span>` : ""}${j.applicants ? `<span>${esc(j.applicants)}</span>` : ""}</div>
    </article>`;
}

function ctaBox(): string {
  return `<section class="cta-box">
      <div>
        <h2>Track every role in one place.</h2>
        <p>Create a free account with your email. Shortlist roles, keep notes and next steps, and draft cold emails to startup founders.</p>
      </div>
      <a class="btn primary" href="/app">Create a free account</a>
    </section>`;
}

const FAQ = [
  {
    q: "What is First Hour?",
    a: "First Hour is a job radar for startup roles in Founder's Office, Finance & Operations, Finance and Fundraising & Investor Relations. It scans public job boards every 15 minutes and shows roles in Bangalore, India and remote.",
  },
  {
    q: "Which roles does First Hour list?",
    a: "Founder's Office roles (including Chief of Staff and special projects), Finance & Operations, Finance, and Fundraising & Investor Relations. It skips unrelated functions like sales, marketing, HR and design.",
  },
  {
    q: "Where are the jobs located?",
    a: "The listings focus on startups in Bangalore (Bengaluru), other cities in India, and remote-first startups that hire in India.",
  },
  {
    q: "Is First Hour free?",
    a: "Yes. Create an account with your email and a password. Each account keeps its own shortlist, notes and application pipeline.",
  },
  {
    q: "How fresh are the job listings?",
    a: "First Hour checks job sources every 15 minutes. Roles are flagged when they are found within their first hour of going live, and the public pages refresh as new roles arrive.",
  },
];

/* ---------------- landing page ---------------- */

export function renderLanding(base: string): string {
  const jobs = publicJobs();
  const latest = jobs.slice(0, 12);
  const roleLinks = ROLE_ORDER.map((s) => ROLES[s])
    .map(
      (r) => `<a class="tile" href="/jobs/${r.slug}">
        <strong>${esc(r.label)} jobs</strong>
        <span>${esc(r.blurb)}</span>
      </a>`,
    )
    .join("\n    ");
  const locLinks = LOC_ORDER.map((s) => LOCATIONS[s])
    .map(
      (l) => `<a class="tile" href="/jobs/${l.slug}">
        <strong>${l.slug === "remote" ? "Remote startup jobs" : `Startup jobs in ${esc(l.label)}`}</strong>
        <span>${esc(l.blurb)}</span>
      </a>`,
    )
    .join("\n    ");

  const body = `
    <section class="hero">
      <div class="wrap">
        <p class="eyebrow">Startup job radar · Bangalore, India and remote</p>
        <h1>Founder's Office and Finance jobs at startups, found in their first hour.</h1>
        <p class="lede">First Hour scans public job boards every 15 minutes for Founder's Office, Finance &amp; Operations, Finance and Fundraising &amp; Investor Relations roles. See new openings at startups in Bangalore, across India and remote — minutes after they go live.</p>
        <div class="hero-actions">
          <a class="btn primary" href="/jobs">Browse open roles</a>
          <a class="btn ghost" href="/app">Create a free account</a>
        </div>
        <p class="hero-note">${jobs.length} open role${jobs.length === 1 ? "" : "s"} tracked right now · free to use</p>
      </div>
    </section>

    <section class="wrap section">
      <div class="sec-head">
        <h2>Latest startup roles</h2>
        <a class="sec-link" href="/jobs">See all jobs</a>
      </div>
      <div class="job-grid">
        ${latest.length ? latest.map(jobCard).join("\n        ") : `<p class="empty">New roles are being scanned right now. Check the <a href="/jobs">jobs page</a> in a minute.</p>`}
      </div>
    </section>

    <section class="wrap section">
      <h2>Browse by role</h2>
      <div class="tile-grid">
    ${roleLinks}
      </div>
    </section>

    <section class="wrap section">
      <h2>Browse by location</h2>
      <div class="tile-grid">
    ${locLinks}
      </div>
    </section>

    <section class="wrap section">
      <h2>How First Hour works</h2>
      <div class="steps">
        <div class="step"><span>01</span><h3>Scans public job boards</h3><p>LinkedIn public search, company career boards (Greenhouse, Ashby, Lever, SmartRecruiters), Hacker News, GitHub hiring posts and remote boards.</p></div>
        <div class="step"><span>02</span><h3>Scores the right roles</h3><p>Only Founder's Office, Finance &amp; Operations, Finance and Fundraising &amp; IR roles that fit early-stage startups in Bangalore, India or remote.</p></div>
        <div class="step"><span>03</span><h3>Helps you apply first</h3><p>Create an account to shortlist roles, track your pipeline, keep notes and draft cold emails to startup founders.</p></div>
      </div>
    </section>

    <section class="wrap section">
      <h2>Questions</h2>
      <dl class="faq">
        ${FAQ.map((f) => `<dt>${esc(f.q)}</dt><dd>${esc(f.a)}</dd>`).join("\n        ")}
      </dl>
    </section>

    <div class="wrap section">
      ${ctaBox()}
    </div>`;

  return layout(
    {
      title: "Founder's Office & Finance jobs at startups | First Hour",
      description:
        "Find Founder's Office, Chief of Staff, Finance & Operations, Finance and IR jobs at startups in Bangalore, India and remote. Scanned every 15 minutes.",
      canonical: base + "/",
      base,
      ogType: "website",
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "First Hour",
          url: base + "/",
          description:
            "Startup job radar for Founder's Office, Finance & Operations, Finance and Fundraising & Investor Relations roles in Bangalore, India and remote.",
          inLanguage: "en-IN",
        },
        {
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "First Hour",
          url: base + "/",
          logo: base + "/favicon.svg",
        },
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: FAQ.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        },
      ],
    },
    body,
  );
}

/* ---------------- listing pages ---------------- */

function headingFor(roleSlug?: string, locSlug?: string): { h1: string; intro: string } {
  const role = roleSlug ? ROLES[roleSlug] : null;
  const loc = locSlug ? LOCATIONS[locSlug] : null;
  if (role && loc) {
    const place =
      loc.slug === "remote" ? "remote startups" : loc.slug === "bangalore" ? "startups in Bangalore" : "startups in India";
    return {
      h1: `${role.label} jobs at ${place}`,
      intro: `${role.blurb} This page lists ${role.label} roles at ${place}, updated as new openings are found.`,
    };
  }
  if (role) {
    return {
      h1: `${role.label} jobs at startups`,
      intro: `${role.blurb} Listings cover startups in Bangalore, India and remote-first teams that hire in India.`,
    };
  }
  if (loc) {
    const place = loc.slug === "remote" ? "remote-first startups" : `startups in ${loc.label}`;
    return {
      h1:
        loc.slug === "remote"
          ? "Remote startup jobs — Founder's Office, Finance & Operations, Finance and IR"
          : `Startup jobs in ${loc.label} — Founder's Office, Finance & Operations, Finance and IR`,
      intro: `${loc.blurb} Every role is checked every 15 minutes, so new ${place} openings show up here first.`,
    };
  }
  return {
    h1: "Startup jobs — Founder's Office, Finance & Operations, Finance and Fundraising & IR",
    intro:
      "Open roles at startups in Bangalore, across India and remote-first teams. Browse every Founder's Office, Chief of Staff, Finance & Operations, Finance and Fundraising & Investor Relations role found by First Hour.",
  };
}

export function renderJobsList(base: string, roleSlug?: string, locSlug?: string): string | null {
  if (roleSlug && !ROLES[roleSlug]) return null;
  if (locSlug && !LOCATIONS[locSlug]) return null;
  const jobs = filterJobs(publicJobs(), roleSlug, locSlug);
  const { h1, intro } = headingFor(roleSlug, locSlug);
  const shown = jobs.slice(0, 90);

  const roleChips = [
    `<a class="chip${!roleSlug ? " active" : ""}" href="/jobs${locSlug ? "/" + locSlug : ""}">All roles</a>`,
    ...ROLE_ORDER.map(
      (s) =>
        `<a class="chip${roleSlug === s ? " active" : ""}" href="/jobs/${s}${locSlug ? "/" + locSlug : ""}">${esc(ROLES[s].label)}</a>`,
    ),
  ].join("\n        ");
  const locChips = LOC_ORDER.map(
    (s) => `<a class="chip${locSlug === s ? " active" : ""}" href="/jobs${roleSlug ? "/" + roleSlug : ""}/${s}">${esc(LOCATIONS[s].label)}</a>`,
  ).join("\n        ");

  const canonical = base + (roleSlug ? `/jobs/${roleSlug}${locSlug ? "/" + locSlug : ""}` : locSlug ? `/jobs/${locSlug}` : "/jobs");
  const crumbs = [{ name: "Home", path: "/" }, { name: "Jobs", path: "/jobs" }];
  if (roleSlug) crumbs.push({ name: ROLES[roleSlug].label, path: `/jobs/${roleSlug}` });
  if (locSlug) crumbs.push({ name: LOCATIONS[locSlug].label, path: `/jobs${roleSlug ? "/" + roleSlug : ""}/${locSlug}` });

  const title = clampText(`${h1} | First Hour`, 68);
  const description = clampText(
    `${jobs.length ? `${jobs.length} open` : "Open"} ${headingFor(roleSlug, locSlug).h1.toLowerCase()} roles, refreshed every 15 minutes. See details, salary and how to apply.`,
    158,
  );

  const itemList = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: h1,
    url: canonical,
    description,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: jobs.length,
      itemListElement: shown.slice(0, 20).map((j, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: base + jobPath(j),
        name: `${j.title} at ${j.company}`,
      })),
    },
  };

  const body = `
    <section class="wrap page-head">
      <nav class="crumbs" aria-label="Breadcrumb">${crumbs
        .map((c, i) => (i === crumbs.length - 1 ? `<span>${esc(c.name)}</span>` : `<a href="${esc(c.path)}">${esc(c.name)}</a>`))
        .join(" › ")}</nav>
      <h1>${esc(h1)}</h1>
      <p class="lede">${esc(intro)}</p>
      <div class="chips" aria-label="Filter by role">
        ${roleChips}
      </div>
      <div class="chips" aria-label="Filter by location">
        ${locChips}
      </div>
    </section>

    <section class="wrap section">
      <p class="count">${jobs.length} open role${jobs.length === 1 ? "" : "s"}${roleSlug ? "" : " in total"}</p>
      <div class="job-grid">
        ${shown.length ? shown.map(jobCard).join("\n        ") : `<p class="empty">No open roles in this view right now. First Hour scans job boards every 15 minutes. <a href="/jobs">See all jobs</a> or check back soon.</p>`}
      </div>
      ${jobs.length > shown.length ? `<p class="count">Showing the latest ${shown.length} of ${jobs.length} roles. <a href="/app">Sign in</a> to search every role.</p>` : ""}
    </section>

    <div class="wrap section">
      ${ctaBox()}
    </div>`;

  return layout(
    {
      title,
      description,
      canonical,
      base,
      ogType: "website",
      jsonLd: [itemList, breadcrumbLd(base, crumbs)],
    },
    body,
  );
}

/* ---------------- job detail page ---------------- */

function descriptionHtml(desc: string): string {
  const text = (desc || "").trim();
  if (!text) return "";
  return text
    .split(/\n{2,}/)
    .slice(0, 12)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n        ");
}

export function renderJobDetail(base: string, id: string): string | null {
  const job = getJob(id);
  if (!job || job.status === "hidden" || !/^https?:/i.test(job.url || "")) return null;
  const role = primaryRole(job);
  const all = publicJobs();
  const similar = all
    .filter((j) => j.id !== job.id && (primaryRole(j).slug === role.slug || j.company === job.company))
    .slice(0, 6);

  const canonical = base + jobPath(job);
  const locText = job.location || locLabel(job);
  const postedIso = jobDate(job);
  const posted = dateLabel(postedIso);
  const descriptionMeta = clampText(
    `${job.title} at ${job.company}${locText ? ` in ${locText}` : ""}. ${role.label} role${job.salary ? ` · ${job.salary}` : ""}. See the details and apply on First Hour.`,
    158,
  );
  const title = jobTitleTag(job.title, job.company);
  const descText = (job.description || "").replace(/\s+/g, " ").trim();
  const ldDesc = descText
    ? descriptionHtml(job.description).slice(0, 4000)
    : `${esc(job.title)} at ${esc(job.company)}. ${esc(role.label)} role listed on First Hour.`;

  const isRemote = job.loc_type === "remote" || /remote/i.test(job.work_type || "");
  const jobLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description: ldDesc,
    datePosted: postedIso ? postedIso.slice(0, 10) : undefined,
    hiringOrganization: {
      "@type": "Organization",
      name: job.company,
    },
    identifier: { "@type": "PropertyValue", name: "First Hour", value: job.id },
    url: canonical,
    directApply: false,
    occupationalCategory: role.label,
  };
  if (isRemote) {
    jobLd.jobLocationType = "TELECOMMUTE";
    jobLd.applicantLocationRequirements = { "@type": "Country", name: "India" };
  } else {
    jobLd.jobLocation = {
      "@type": "Place",
      address: {
        "@type": "PostalAddress",
        addressLocality: locText || "Bangalore",
        addressRegion: job.loc_type === "bangalore" ? "Karnataka" : undefined,
        addressCountry: "IN",
      },
    };
  }
  if (job.salary) {
    jobLd.baseSalary = { "@type": "MonetaryAmount", description: job.salary };
  }

  const metaRows: [string, string][] = [
    ["Role", role.label],
    ["Location", locText || "—"],
    ["Work type", job.work_type || (isRemote ? "Remote" : "—")],
    ["Salary", job.salary || "Not listed"],
    ["Applicants", job.applicants || "Not listed"],
    ["Source", sourceLabel(job.source)],
    ["Posted", posted || "Recently"],
  ];

  const crumbs = [
    { name: "Home", path: "/" },
    { name: "Jobs", path: "/jobs" },
    { name: role.label, path: `/jobs/${role.slug}` },
    { name: job.title, path: jobPath(job) },
  ];

  const body = `
    <section class="wrap page-head">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/jobs">Jobs</a> › <a href="/jobs/${role.slug}">${esc(role.label)}</a> › <span>${esc(job.title)}</span></nav>
      <p class="eyebrow">${esc(role.label)} · ${esc(locLabel(job))}</p>
      <h1>${esc(job.title)}</h1>
      <p class="lede"><strong>${esc(job.company)}</strong>${locText ? ` · ${esc(locText)}` : ""}</p>
      <div class="job-tags">${(job.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>
      <div class="hero-actions">
        <a class="btn primary" href="${esc(job.url)}" target="_blank" rel="nofollow noopener">Apply on ${esc(sourceLabel(job.source))}</a>
        <a class="btn ghost" href="/app">Save and track this role</a>
      </div>
    </section>

    <div class="wrap detail-grid">
      <article class="detail-main">
        <h2>About this role</h2>
        ${descText ? descriptionHtml(job.description) : `<p>${esc(job.company)} has not shared a full description on the public listing. Open the job page for the complete role details.</p>`}
        <h2>How to apply</h2>
        <p>Open the listing on ${esc(sourceLabel(job.source))} and apply there. On First Hour you can save this role, mark it as applied, and keep notes and next steps in your pipeline.</p>
        <p class="source-note">Source: <a href="${esc(job.url)}" target="_blank" rel="nofollow noopener">${esc(sourceLabel(job.source))}</a>. Details come from a public job listing and can change or close at any time.</p>
      </article>
      <aside class="detail-side">
        <dl class="meta-list">
          ${metaRows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("\n          ")}
        </dl>
        <div class="side-cta">
          <p><strong>Applying for ${esc(role.label)} roles?</strong> First Hour finds them within the first hour and keeps your whole pipeline in one place.</p>
          <a class="btn primary small" href="/app">Create a free account</a>
        </div>
      </aside>
    </div>

    ${
      similar.length
        ? `<section class="wrap section">
      <h2>Similar roles</h2>
      <div class="job-grid">
        ${similar.map(jobCard).join("\n        ")}
      </div>
    </section>`
        : ""
    }

    <div class="wrap section">
      ${ctaBox()}
    </div>`;

  return layout(
    {
      title,
      description: descriptionMeta,
      canonical,
      base,
      ogType: "article",
      jsonLd: [jobLd, breadcrumbLd(base, crumbs)],
    },
    body,
  );
}

/* ---------------- sitemap and robots ---------------- */

function xmlEsc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function sitemapXml(base: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const urls: { loc: string; lastmod: string; changefreq: string; priority: string }[] = [
    { loc: base + "/", lastmod: today, changefreq: "daily", priority: "1.0" },
    { loc: base + "/jobs", lastmod: today, changefreq: "daily", priority: "0.9" },
  ];
  for (const s of ROLE_ORDER) {
    urls.push({ loc: `${base}/jobs/${s}`, lastmod: today, changefreq: "daily", priority: "0.8" });
    for (const l of LOC_ORDER) {
      urls.push({ loc: `${base}/jobs/${s}/${l}`, lastmod: today, changefreq: "daily", priority: "0.7" });
    }
  }
  for (const s of LOC_ORDER) {
    urls.push({ loc: `${base}/jobs/${s}`, lastmod: today, changefreq: "daily", priority: "0.7" });
  }
  for (const j of publicJobs().slice(0, 2000)) {
    const lastmod = (j.last_seen_at || j.updated_at || j.first_seen_at || "").slice(0, 10) || today;
    urls.push({ loc: base + jobPath(j), lastmod, changefreq: "weekly", priority: "0.6" });
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) =>
      `  <url><loc>${xmlEsc(u.loc)}</loc><lastmod>${u.lastmod}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`,
  )
  .join("\n")}
</urlset>
`;
}

export function robotsTxt(base: string): string {
  return `User-agent: *
Allow: /
Disallow: /api/
Disallow: /app
Sitemap: ${base}/sitemap.xml
`;
}
