import { clean, decodeEntities, fetchText, stripHtml } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

const FEEDS = [
  "https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss",
  "https://weworkremotely.com/categories/remote-management-and-finance-jobs.rss",
];

const MAX_AGE_DAYS = 30;

/** We Work Remotely RSS feeds (sales/marketing + management/finance). */
export async function fetchWWR(): Promise<RawJob[]> {
  const out: RawJob[] = [];
  const seen = new Set<string>();
  const cutoff = Date.now() - MAX_AGE_DAYS * 86400e3;

  for (const feed of FEEDS) {
    let res: { status: number; ok: boolean; text: string };
    try {
      res = await fetchText(feed, { timeoutMs: 25000 });
    } catch {
      continue;
    }
    if (!res.ok) continue;
    const items = res.text.match(/<item>([\s\S]*?)<\/item>/gi) || [];
    for (const chunk of items) {
      const tag = (name: string) =>
        clean(chunk.match(new RegExp(`<${name}>([\\s\\S]*?)<\\/${name}>`, "i"))?.[1] || "");
      const titleRaw = tag("title");
      const link = tag("link");
      if (!titleRaw || !link || seen.has(link)) continue;
      seen.add(link);

      const pub = tag("pubDate");
      const d = new Date(pub);
      const postedAt = isNaN(d.getTime()) ? null : d.toISOString();
      if (postedAt && Date.parse(postedAt) < cutoff) continue;

      const idx = titleRaw.indexOf(": ");
      const company = idx > 0 ? titleRaw.slice(0, idx).trim() : "";
      const title = idx > 0 ? titleRaw.slice(idx + 2).trim() : titleRaw;
      const region = tag("region") || "Remote";
      const descRaw = chunk.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || "";
      const description = stripHtml(decodeEntities(descRaw));
      const ev = evaluateJob({ title, company, location: region, description: description.slice(0, 2500), isRemote: true });
      if (!ev.accepted) continue;

      out.push({
        source: "wwr",
        externalId: link,
        title: clean(title),
        company: clean(company),
        location: clean(region),
        workType: "Remote",
        url: link,
        description: description.slice(0, 6000),
        postedAt,
        postedLabel: "",
        isRemote: true,
      });
    }
  }
  return out;
}
