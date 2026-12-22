import { clean, fetchJson, safeIso } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

/**
 * Ashby public job boards (no API key needed).
 * Many global, remote-first and early-stage startups post on Ashby.
 */
const BOARDS: { token: string; name: string }[] = [
  { token: "openai", name: "OpenAI" },
  { token: "notion", name: "Notion" },
  { token: "ramp", name: "Ramp" },
  { token: "linear", name: "Linear" },
  { token: "supabase", name: "Supabase" },
  { token: "elevenlabs", name: "ElevenLabs" },
  { token: "replit", name: "Replit" },
  { token: "railway", name: "Railway" },
  { token: "attio", name: "Attio" },
  { token: "harvey", name: "Harvey" },
  { token: "temporal", name: "Temporal" },
  { token: "glean", name: "Glean" },
  { token: "abridge", name: "Abridge" },
  { token: "browserbase", name: "Browserbase" },
  { token: "hex", name: "Hex" },
  { token: "huggingface", name: "Hugging Face" },
  { token: "weightsandbiases", name: "Weights & Biases" },
  { token: "modal", name: "Modal" },
  { token: "baseten", name: "Baseten" },
  { token: "navan", name: "Navan" },
  { token: "mercury", name: "Mercury" },
  { token: "zapier", name: "Zapier" },
  { token: "helpscout", name: "Help Scout" },
  { token: "ghost", name: "Ghost" },
  { token: "amplitude", name: "Amplitude" },
  { token: "webflow", name: "Webflow" },
  { token: "miro", name: "Miro" },
  { token: "clickup", name: "ClickUp" },
  { token: "framer", name: "Framer" },
  { token: "lovable", name: "Lovable" },
  { token: "sierra", name: "Sierra" },
  { token: "gamma", name: "Gamma" },
  { token: "raycast", name: "Raycast" },
  { token: "superhuman", name: "Superhuman" },
  { token: "buffer", name: "Buffer" },
  { token: "atlan", name: "Atlan" },
  { token: "navi", name: "Navi" },
  { token: "scaler", name: "Scaler" },
  { token: "perplexity", name: "Perplexity" },
  { token: "cohere", name: "Cohere" },
  { token: "fireworks", name: "Fireworks AI" },
  { token: "suno", name: "Suno" },
  { token: "sentry", name: "Sentry" },
  { token: "clerk", name: "Clerk" },
  { token: "prefect", name: "Prefect" },
  { token: "posthog", name: "PostHog" },
  { token: "astronomer", name: "Astronomer" },
  { token: "airbyte", name: "Airbyte" },
  { token: "snyk", name: "Snyk" },
];

export async function fetchAshby(): Promise<RawJob[]> {
  const out: RawJob[] = [];
  const results = await Promise.allSettled(
    BOARDS.map(async (b) => {
      const data = await fetchJson<any>(
        `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(b.token)}`,
        { timeoutMs: 15000 },
      );
      return { b, jobs: Array.isArray(data?.jobs) ? data.jobs : [] };
    }),
  );

  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    const { b, jobs } = r.value;
    for (const j of jobs) {
      if (!j || !j.id || !j.title || j.isListed === false) continue;
      const url = j.jobUrl || j.applyUrl || "";
      if (!/^https?:\/\//i.test(url)) continue;
      const secondary = Array.isArray(j.secondaryLocations)
        ? j.secondaryLocations.map((s: any) => clean(s?.location || "")).filter(Boolean)
        : [];
      const location = [clean(j.location || ""), ...secondary.filter((s: string) => s !== clean(j.location || ""))]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 180);
      const description = clean(j.descriptionPlain || "");
      const workType = clean(j.workplaceType || "");
      const raw: RawJob = {
        source: "ashby",
        externalId: String(j.id),
        title: clean(j.title),
        company: b.name,
        location,
        workType,
        url,
        description: description.slice(0, 7000),
        postedAt: safeIso(j.publishedAt),
        postedLabel: "",
        isRemote: !!j.isRemote || /remote/i.test(workType),
      };
      if (evaluateJob(raw).accepted) out.push(raw);
    }
  }
  return out;
}
