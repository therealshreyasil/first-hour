import { clean, fetchJson, stripHtml } from "../util";
import { matchRole } from "../matcher";
import type { RawJob } from "./types";

const ROLE_LINE =
  /(founder'?s?\s*(?:office|associate)|chief\s+of\s+staff|finance\s*(?:&|and|\+)\s*operations|strategic\s+finance|corporate\s+finance|business\s+finance|finance\s+(?:associate|analyst|manager|lead)|financial\s+analyst|fp\s*&?\s*a|investor\s+relations|fundrais(?:ing|er)|capital\s+raising|office\s+of\s+the\s+ceo|special\s+projects)/i;

const NOT_COMPANY =
  /^(remote|on[\s-]?site|hybrid|india|bangalore|bengaluru|usa|us|uk|europe|worldwide|anywhere|location|full[\s-]?time|part[\s-]?time|contract|internship|we are hiring|hiring)/i;

/** Latest "Ask HN: Who is hiring?" thread, filtered for Founder's Office / GTM roles in India or remote. */
export async function fetchHN(): Promise<RawJob[]> {
  const stories = await fetchJson<any>(
    "https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&query=" +
      encodeURIComponent("Who is hiring") +
      "&hitsPerPage=5",
    { timeoutMs: 20000 },
  );
  const story = (stories?.hits || []).find((h: any) => /who is hiring/i.test(h.title || ""));
  if (!story) return [];

  const data = await fetchJson<any>(
    `https://hn.algolia.com/api/v1/search_by_date?tags=comment,story_${story.objectID}&hitsPerPage=1000`,
    { timeoutMs: 25000 },
  );

  const out: RawJob[] = [];
  for (const hit of data?.hits || []) {
    if (Number(hit.parent_id) !== Number(story.objectID)) continue;
    const text = stripHtml(hit.comment_text || "");
    if (!text) continue;

    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    const firstLine = lines[0] || "";
    const parts = firstLine.split("|").map((p) => p.trim()).filter(Boolean);

    let title = "";
    for (const p of parts) {
      if (p.length <= 90 && matchRole(p).score >= 18) {
        title = p;
        break;
      }
    }
    if (!title) {
      const head = lines.slice(0, 3).join(" | ");
      const m = head.match(ROLE_LINE);
      if (m) title = m[0].replace(/\b\w/g, (c) => c.toUpperCase());
    }
    if (!title) continue;
    title = title.replace(/^[-–•\s]+|[-–•\s]+$/g, "").slice(0, 120);

    let company =
      parts.find(
        (p) =>
          p !== title &&
          p.length <= 48 &&
          !NOT_COMPANY.test(p) &&
          !/^https?:/i.test(p) &&
          !/^[\w ]{2,18}:\s/.test(p) &&
          !/\b(india|bangalore|bengaluru|remote|mumbai|delhi|pune|nyc|usa|europe|worldwide)\b/i.test(p),
      ) || "";
    if (!company) {
      const compLine = text.match(/Company:\s*([^\n]+)/i)?.[1];
      if (compLine) company = clean(compLine).slice(0, 80);
    }

    const locLine = text.match(/Location:\s*([^\n]+)/i)?.[1] || "";
    const remoteLine = text.match(/Remote:\s*([^\n]+)/i)?.[1] || "";
    const remoteYes = /^\s*(yes|hybrid|partial|negotiable)/i.test(remoteLine);
    const locParts = parts.filter(
      (p) =>
        p !== title &&
        p !== company &&
        /\b(remote|on[\s-]?site|hybrid|india|bangalore|bengaluru|mumbai|delhi|pune|hyderabad|chennai|kolkata|usa|united states|uk|europe|worldwide|anywhere|global|canada|asia|apac|germany|france|singapore|dubai|uae|new york|london|san francisco|toronto|australia|japan)\b/i.test(
          p,
        ),
    );
    const location = [...locParts, locLine ? clean(locLine) : "", remoteYes ? "Remote" : ""]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 160);

    out.push({
      source: "hn",
      externalId: String(hit.objectID),
      title: clean(title),
      company: clean(company) || "—",
      location,
      workType: remoteYes ? "Remote" : "",
      url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
      description: text.slice(0, 6000),
      postedAt: hit.created_at || null,
      postedLabel: "",
      isRemote: remoteYes,
    });
  }
  return out;
}
