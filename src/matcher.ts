import { clamp, clean } from "./util";

export type LocType = "bangalore" | "remote" | "india" | "other";

export interface EvalInput {
  title: string;
  company?: string;
  location?: string;
  description?: string;
  workType?: string;
  isRemote?: boolean;
}

export interface EvalResult {
  accepted: boolean;
  score: number;
  tags: string[];
  reasons: string[];
  locType: LocType;
}

/**
 * Target roles only: Founder's Office, Finance & Operations, Finance function,
 * and Fundraising / Investor Relations. Everything else is rejected.
 */
const ROLE_RULES: { tag: string; weight: number; re: RegExp }[] = [
  {
    tag: "Founder's Office",
    weight: 54,
    re: /founder'?s?\s*(office|associate|associates|team|staff|assistant)|founders?\s*(office|associate)|office\s+of\s+(the\s+)?founders?|founder\s+in\s+residence|founder'?s?\s+chief\s+of\s+staff/i,
  },
  {
    tag: "Founder's Office",
    weight: 50,
    re: /\b(office\s+of\s+the\s+(ceo|coo|cto|chairman)|ceo'?s?\s+office|special\s+projects|strategic\s+initiatives|entrepreneur\s+in\s+residence)\b/i,
  },
  { tag: "Chief of Staff", weight: 50, re: /chief\s+of\s+staff/i },
  {
    tag: "Finance & Ops",
    weight: 52,
    re: /\bfin(ance)?\s*(&|and|\+|\/)\s*(ops|operations|business\s+operations)\b|\b(ops|operations)\s*(&|and)\s*fin(ance)?\b|\bbusiness\s+operations\s*(&|and)\s+finance\b/i,
  },
  {
    tag: "Fundraising & IR",
    weight: 48,
    re: /\b(fundrais(ing|er)|fund\s+rais(ing|er)|capital\s+rais(ing|er)|investor\s+relations?|investor\s+communications|investor\s+outreach|lp\s+relations|limited\s+partner\s+relations|venture\s+relations)\b/i,
  },
  {
    tag: "Finance",
    weight: 48,
    re: /\b(strategic\s+finance|corporate\s+finance|business\s+finance|commercial\s+finance|financial\s+planning|fp\s*&?\s*a|finance\s+(associate|analyst|manager|executive|lead|business\s+partner|generalist|specialist|officer)|financial\s+analyst|finance\s+analyst|analyst\s*[-–,]?\s*finance|finance\s+controller|financial\s+controller|finance\s+lead)\b/i,
  },
  { tag: "Finance", weight: 44, re: /\bfinance\b/i },
];

const BAD_TITLE =
  /\b(engineer|engineering|developer|sde|devops|designer|architect|data\s+scientist|machine\s+learning|ml\s+engineer|scientist|qa|quality\s+assurance|recruiter|talent\s+acquisition|accountant|accounting|accounts|payroll|taxation|\btax\b|statutory\s+audit|internal\s+audit|\baudit(or|ing)?\b|bookkeep\w*|company\s+secretary|lawyer|legal\s+counsel|advocate|paralegal|nurse|doctor|clerk|driver|technician|electrician|video\s+editor|graphic\s+designer|content\s+(?:writer|creator|marketing|strategist|lead|specialist)|copywriter|social\s+media\s+manager|customer\s+support|support\s+agent|\bhr\b|human\s+resources|people\s+operations|face\s+to\s+face|individual\s+fundraising|csr\s+fundraising|corporate\s+partnerships?|sponsorship|donor|donation|charity|field\s+fundrais\w*)\b|\bfundraisers?\b/i;
/** Founder's Office / CoS in the title can override HR or finance-adjacent exclusions, but not a clearly different job function. */
const HARD_NON_ROLE = /\b(designer|engineer|developer|video\s+editor|graphic\s+designer|content\s+(?:writer|creator)|copywriter|social\s+media)\b/i;
const FRONT_LINE_SALES = /\b(sdr|bdr|representative|account\s+executive|inside\s+sales|tele\s*caller|field\s+sales|sales\s+executive|pre[\s-]sales|sales\s+development)\b/i;
const INTERN = /\b(intern|internship|apprentice|trainee)\b/i;

const REMOTE_HINT = /\b(remote|anywhere|worldwide|work\s+from\s+home|wfh|distributed|telecommute|global|hybrid)\b/i;
const BLR_RE = /\b(bengaluru|bangalore|\bblr\b|karnataka)\b/i;
const INDIA_RE =
  /\b(india|indian|bengaluru|bangalore|blr|karnataka|mumbai|hyderabad|chennai|pune|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad|jaipur|kochi|chandigarh)\b/i;
const RESTRICTED_RE =
  /\b(us|u\.s\.|usa|united\s+states|america|americas|north\s+america|canada|mexico|argentina|colombia|chile|peru|brazil|latam|latin\s+america|uk|united\s+kingdom|ireland|europe|emea|\beu\b|germany|france|netherlands|spain|portugal|italy|switzerland|austria|belgium|sweden|norway|denmark|finland|poland|israel|turkey|australia|new\s+zealand|africa|nigeria|kenya|egypt|south\s+africa|singapore|japan|south\s+korea|china|hong\s+kong|taiwan|malaysia|indonesia|philippines|vietnam|thailand|pakistan|bangladesh|sri\s+lanka|dubai|uae|saudi|new\s+york|nyc|san\s+francisco|bay\s+area|san\s+mateo|san\s+jose|palo\s+alto|mountain\s+view|sunnyvale|menlo\s+park|oakland|seattle|bellevue|portland|london|manchester|dublin|berlin|munich|paris|amsterdam|madrid|barcelona|stockholm|zurich|tel\s+aviv|toronto|vancouver|montreal|chicago|boston|cambridge|austin|dallas|houston|denver|atlanta|miami|washington|philadelphia|phoenix|san\s+diego|los\s+angeles|california|texas|new\s+jersey|virginia|massachusetts|illinois|colorado|georgia|florida|arizona|oregon|utah|north\s+carolina|ohio|michigan|minnesota|pennsylvania|maryland|connecticut)\b/i;
const RESTRICTED_TITLE_RE =
  /\b(eu|emea|us|usa|uk|europe|poland|taiwan|germany|france|canada|australia|latam|netherlands|spain|japan|singapore|dubai|uae|new\s+york|london|toronto)\b/i;

const STARTUP_RE =
  /\b(startup|start-up|early[\s-]stage|seed|pre[\s-]seed|series\s+[a-d]|founding\s+team|equity|esop|y\s*combinator|\byc\b|venture[\s-]backed|fast[\s-]paced|0\s*[-–to]+[–-]?\s*1|zero\s+to\s+one|high[\s-]growth|scaling)\b/i;
const FINANCE_RE =
  /\b(fundrais|due\s+diligence|financial\s+model|investor|board\s+deck|board\s+reporting|pitch\s+deck|valuation|unit\s+economics|cohort|mis\b|capital\s+raise|revenue\s+strategy|cash\s+flow|budgeting|forecast)\b/i;
const ENTRY_RE =
  /\b(0\s*[-–]\s*[23]|1\s*[-–]\s*[23]|0\s*to\s*2|1\s*to\s*3|fresher|entry[\s-]level|early[\s-]career|associate[\s-]level|recent\s+graduate)\b/i;

export function detectLocation(
  location: string,
  workType: string,
  isRemote: boolean,
): { locType: LocType; locScore: number; tag: string; reason: string } {
  const loc = location || "";
  const hay = `${loc} ${workType || ""}`;
  const remoteHint = isRemote || REMOTE_HINT.test(loc) || /\bremote\b/i.test(workType || "");
  // "Hybrid" / "On-site" alone does not say which country. Skip it instead of guessing.
  if (/^(hybrid|on[\s-]?site|in[\s-]?office)$/i.test(loc.trim())) {
    return { locType: "other", locScore: 0, tag: "", reason: "Location not specific enough" };
  }
  if (!loc.trim() && isRemote) {
    return { locType: "remote", locScore: 21, tag: "Remote", reason: "Remote role" };
  }
  if (BLR_RE.test(hay)) {
    return { locType: "bangalore", locScore: 26, tag: "Bangalore", reason: "Bangalore / Bengaluru based" };
  }
  if (remoteHint) {
    const restricted = RESTRICTED_RE.test(loc) && !/india|asia|apac|anywhere|worldwide|global|international/i.test(loc);
    if (restricted) {
      return { locType: "other", locScore: 0, tag: "", reason: "Remote but limited to another region" };
    }
    const openToIndia = /india|asia|apac/i.test(loc);
    return {
      locType: "remote",
      locScore: 21,
      tag: "Remote",
      reason: openToIndia ? "Remote, open to India" : "Remote-friendly",
    };
  }
  if (INDIA_RE.test(loc)) {
    return { locType: "india", locScore: 14, tag: "India", reason: "India based" };
  }
  if (!loc.trim()) {
    return { locType: "remote", locScore: 12, tag: "Remote", reason: "Location not stated (treated as remote)" };
  }
  return { locType: "other", locScore: 0, tag: "", reason: "Outside Bangalore / remote" };
}

export function matchRole(title: string): { score: number; tags: string[] } {
  let score = 0;
  const tags: string[] = [];
  for (const rule of ROLE_RULES) {
    if (rule.re.test(title)) {
      if (!tags.includes(rule.tag)) tags.push(rule.tag);
      if (rule.weight > score) score = rule.weight;
    }
  }
  return { score, tags };
}

function minYearsRequired(desc: string): number {
  let max = 0;
  const re = /(\d{1,2})\s*(?:\+|plus)?\s*(?:to|-|–)\s*(\d{1,2})\s*(?:\+)?\s*(?:years?|yrs?)|(\d{1,2})\s*\+\s*(?:years?|yrs?)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(desc))) {
    const a = parseInt(m[1] ?? m[3] ?? "0", 10);
    max = Math.max(max, a);
  }
  return max;
}

export function evaluateJob(input: EvalInput): EvalResult {
  const title = clean(input.title);
  const company = clean(input.company);
  const description = (input.description || "").slice(0, 8000);
  const location = clean(input.location);

  const reject: EvalResult = { accepted: false, score: 0, tags: [], reasons: [], locType: "other" };
  if (!title) return reject;

  const loc = detectLocation(location, input.workType || "", !!input.isRemote);
  if (loc.locScore === 0) return { ...reject, locType: loc.locType };

  if (INTERN.test(title)) return reject;
  // Region-locked roles: e.g. "[EU] Business Development Specialist, Poland" or "Growth Manager (Taiwan)".
  if (RESTRICTED_TITLE_RE.test(title) && !/india|apac|asia|worldwide|global|remote/i.test(title)) return reject;

  const role = matchRole(title);
  if (role.score === 0) return reject;

  const isCos = /chief\s+of\s+staff/i.test(title);
  const founderBypass = (/founder/i.test(title) || isCos) && !HARD_NON_ROLE.test(title);
  if (BAD_TITLE.test(title) && !founderBypass) return reject;
  if (FRONT_LINE_SALES.test(title) && !/finance|founder|chief\s+of\s+staff|operations/i.test(title)) {
    return reject;
  }

  const reasons: string[] = [`Title match: ${role.tags[0]}`];
  let score = role.score + loc.locScore;
  reasons.push(loc.reason);

  // Seniority penalties.
  let penalty = 0;
  if (/\b(head\s+of|director|vp|vice\s+president|avp|svp|cxo|president|chief\s+(?!of\s+staff))\b/i.test(title)) {
    penalty -= 34;
  } else if (!isCos && /\b(senior|sr\.?|principal|lead)\b/i.test(title)) {
    penalty -= 24;
  }
  if (penalty < 0) {
    score += penalty;
    reasons.push("Seniority in title (role may ask for more experience)");
  }

  // Experience asked in the description.
  const yrs = minYearsRequired(description);
  if (yrs >= 6) {
    score -= 26;
    reasons.push(`Asks for ${yrs}+ years`);
  } else if (yrs >= 4) {
    score -= 15;
    reasons.push(`Asks for ${yrs}+ years`);
  }
  if (ENTRY_RE.test(description)) {
    score += 5;
    reasons.push("Early-career friendly");
  }

  const corpus = `${title} ${company} ${description}`;
  if (STARTUP_RE.test(corpus)) {
    score += 6;
    reasons.push("Startup / early-stage signal");
  }
  if (FINANCE_RE.test(description)) {
    score += 4;
    reasons.push("Finance & fundraising fit");
  }

  score = clamp(Math.round(score), 0, 100);
  const tags = [...new Set([...role.tags.slice(0, 2), loc.tag].filter(Boolean))];
  return { accepted: score >= 46, score, tags, reasons, locType: loc.locType };
}

export function inferWorkType(location: string, locType: LocType): string {
  const loc = location || "";
  if (/hybrid/i.test(loc)) return "Hybrid";
  if (locType === "remote" || /\bremote\b/i.test(loc)) return "Remote";
  if (/\bon[\s-]?site\b/i.test(loc)) return "On-site";
  return "";
}
