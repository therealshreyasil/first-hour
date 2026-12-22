import { clean, fetchJson, safeIso } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

/**
 * Greenhouse public job boards (no API key needed).
 * Covers global startups and India-based product companies.
 */
const BOARDS: { token: string; name: string }[] = [
  { token: "stripe", name: "Stripe" },
  { token: "databricks", name: "Databricks" },
  { token: "figma", name: "Figma" },
  { token: "airtable", name: "Airtable" },
  { token: "gitlab", name: "GitLab" },
  { token: "discord", name: "Discord" },
  { token: "robinhood", name: "Robinhood" },
  { token: "instacart", name: "Instacart" },
  { token: "coinbase", name: "Coinbase" },
  { token: "reddit", name: "Reddit" },
  { token: "dropbox", name: "Dropbox" },
  { token: "cloudflare", name: "Cloudflare" },
  { token: "twilio", name: "Twilio" },
  { token: "samsara", name: "Samsara" },
  { token: "flexport", name: "Flexport" },
  { token: "brex", name: "Brex" },
  { token: "datadog", name: "Datadog" },
  { token: "mongodb", name: "MongoDB" },
  { token: "snowflake", name: "Snowflake" },
  { token: "hashicorp", name: "HashiCorp" },
  { token: "elastic", name: "Elastic" },
  { token: "confluent", name: "Confluent" },
  { token: "postman", name: "Postman" },
  { token: "grafanalabs", name: "Grafana Labs" },
  { token: "betterment", name: "Betterment" },
  { token: "chime", name: "Chime" },
  { token: "affirm", name: "Affirm" },
  { token: "klarna", name: "Klarna" },
  { token: "revolut", name: "Revolut" },
  { token: "monzo", name: "Monzo" },
  { token: "nubank", name: "Nubank" },
  { token: "freshworks", name: "Freshworks" },
  { token: "browserstack", name: "BrowserStack" },
  { token: "chargebee", name: "Chargebee" },
  { token: "hasura", name: "Hasura" },
  { token: "vercel", name: "Vercel" },
  { token: "netlify", name: "Netlify" },
  { token: "render", name: "Render" },
  { token: "ghost", name: "Ghost" },
  { token: "remote", name: "Remote" },
  { token: "mattermost", name: "Mattermost" },
  { token: "bitwarden", name: "Bitwarden" },
  { token: "klaviyo", name: "Klaviyo" },
  { token: "mixpanel", name: "Mixpanel" },
  { token: "gusto", name: "Gusto" },
  { token: "carta", name: "Carta" },
  { token: "anthropic", name: "Anthropic" },
  { token: "groww", name: "Groww" },
  { token: "porter", name: "Porter" },
  { token: "slice", name: "Slice" },
];

export async function fetchGreenhouse(): Promise<RawJob[]> {
  const out: RawJob[] = [];
  const results = await Promise.allSettled(
    BOARDS.map(async (b) => {
      const data = await fetchJson<any>(
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(b.token)}/jobs`,
        { timeoutMs: 15000 },
      );
      return { b, jobs: Array.isArray(data?.jobs) ? data.jobs : [] };
    }),
  );

  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    const { b, jobs } = r.value;
    for (const j of jobs) {
      if (!j || !j.id || !j.title) continue;
      const url = j.absolute_url || "";
      if (!/^https?:\/\//i.test(url)) continue;
      const location = clean(j.location?.name || "");
      const firstPub = safeIso(j.first_published);
      const updated = safeIso(j.updated_at);
      const raw: RawJob = {
        source: "greenhouse",
        externalId: String(j.id),
        title: clean(j.title),
        company: b.name,
        location,
        workType: "",
        url,
        description: "",
        postedAt: firstPub,
        postedLabel: "",
        listedDate: !firstPub && updated ? updated.slice(0, 10) : null,
        isRemote: /\bremote\b/i.test(location),
      };
      if (evaluateJob(raw).accepted) out.push(raw);
    }
  }
  return out;
}
