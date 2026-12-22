export interface Profile {
  name: string;
  headline: string;
  location: string;
  email: string;
  phone: string;
  linkedin: string;
  summary: string;
  currentRole: string;
  highlights: string[];
  skills: string[];
  education: string[];
}

export const PROFILE: Profile = {
  name: "Shreya Sil",
  headline: "Investment Banking Analyst · CFA Level III cleared · ACCA (12/13)",
  location: "Bangalore, India",
  email: "shreyasil777@gmail.com",
  phone: "+91 8217654055",
  linkedin: "",
  summary:
    "Junior Analyst at Dexter Capital (investment banking) with prior experience at JPMorgan Chase and Nuvama Wealth. Works directly with founders on fundraising, financial models, due diligence and investor decks. CFA Level III cleared, ACCA 12/13 (Global Rank 7, AIR 3 in APM), led an 80+ member finance cell at Christ University.",
  currentRole: "Junior Analyst – Investment Banking, Dexter Capital (Jun 2026 – Present)",
  highlights: [
    "Dexter Capital: built 5+ fundraising decks, ran MIS and cohort analysis, and executed legal and financial due diligence for investor mandates.",
    "Dexter Capital: drove business development with founders on business models, growth strategy and capital needs across fintech, EV, mobility, jewellery and more.",
    "JPMorgan Chase: solved complex Futures & Options trade breaks and worked with clients, exchanges and global teams across 6+ exchanges.",
    "Nuvama Wealth: onboarded 10+ B2B lending clients and ran field research across 20+ financial firms.",
    "President, Finance & Investment Cell at Christ University: led 80+ members across 7 divisions and hosted a summit for 2,500+ students.",
    "CFA Level I, II and III cleared (2024–2026). ACCA 12/13 papers cleared. BBA (Finance & Accountancy), CGPA 9.5/10.",
  ],
  skills: [
    "Financial modelling",
    "Due diligence (FDD/LDD)",
    "Pitch decks & investor positioning",
    "MIS & cohort analysis",
    "Equity research",
    "Business development",
    "Excel, PowerPoint, Tableau, Alteryx, Bloomberg Market Concepts",
  ],
  education: [
    "CFA Institute – Level I (Nov 2024), Level II (Nov 2025), Level III (Oct 2026) cleared",
    "ACCA – 12/13 papers cleared; Global Rank 7 and All India Rank 3 in Advanced Performance Management",
    "Christ (Deemed to be University) – BBA (Finance & Accountancy), Class of 2025, CGPA 9.5/10",
  ],
};

export const SOURCE_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  hn: "Hacker News",
  lever: "Lever job boards",
  ashby: "Ashby job boards",
  greenhouse: "Greenhouse job boards",
  smartrecruiters: "SmartRecruiters job boards",
  github: "GitHub hiring posts",
  websearch: "Web + social search (Serper)",
  remotive: "Remotive",
  remoteok: "Remote OK",
  wwr: "We Work Remotely",
  adzuna: "Adzuna",
  jsearch: "Google Jobs (JSearch)",
};

export const NOTE_TEMPLATES: { key: string; label: string; body: string }[] = [
  {
    key: "founders-office",
    label: "Founder's Office",
    body: `Hi {{company}} team,

I'm Shreya, a Bangalore-based analyst keen on the {{title}} role at {{company}}.

A quick snapshot:
- Currently a Junior Analyst at Dexter Capital (investment banking), where I work directly with founders on fundraising, financial models, due diligence and investor decks.
- Before that, one year at JPMorgan Chase in Commercial & Investment Banking, and an internship at Nuvama Wealth.
- CFA Level III cleared and ACCA (12/13 papers); I led an 80+ member finance cell at Christ University as President.

I like roles where the founder's agenda is the job: strategy, fundraising support, research and getting things done across teams. I'm based in Bangalore and would love to talk about where {{company}} is headed and how I can help.

Best,
Shreya Sil
+91 8217654055 | shreyasil777@gmail.com`,
  },
  {
    key: "finance-ops",
    label: "Finance & Ops",
    body: `Hi {{company}} team,

I'm applying for the {{title}} role at {{company}}. I'm a Bangalore-based finance analyst with hands-on startup fundraising and operations experience.

Why it fits:
- At Dexter Capital (investment banking) I work with founders every day: financial models, MIS and cohort analysis, legal and financial due diligence, and investor decks for live mandates.
- At JPMorgan Chase I fixed complex trade breaks across 6+ exchanges, working with clients and global teams under time pressure.
- At Nuvama Wealth I onboarded 10+ B2B clients and ran field research across 20+ financial firms.
- CFA Level III cleared, ACCA 12/13 (Global Rank 7 in APM), BBA Finance from Christ University (CGPA 9.5/10).

I'm comfortable owning whatever the founder needs that week: finance, reporting, ops, investor updates or special projects. Happy to walk you through my work in a short call.

Best,
Shreya Sil
+91 8217654055 | shreyasil777@gmail.com`,
  },
  {
    key: "strategy",
    label: "Strategy & Ops",
    body: `Hi {{company}} team,

I'd like to apply for the {{title}} role at {{company}}. I'm currently a Junior Analyst at Dexter Capital (investment banking), previously at JPMorgan Chase.

What I bring:
- Turning messy data into decisions: MIS, cohort analysis, financial models and investor decks for live fundraising mandates.
- Due diligence and root-cause problem solving: I ran FDD/LDD workstreams at Dexter and fixed complex trade breaks at JPMorgan.
- Structured communication: I present to founders, investors and global teams every week.
- CFA Level III cleared, ACCA 12/13, BBA Finance (CGPA 9.5/10) and President of Christ University's 80+ member finance cell.

I'm based in Bangalore and excited about building inside a startup. Look forward to speaking.

Best,
Shreya Sil
+91 8217654055 | shreyasil777@gmail.com`,
  },
  {
    key: "finance",
    label: "Finance / Investing",
    body: `Hi {{company}} team,

I'm writing to apply for the {{title}} role at {{company}}.

I'm a Junior Analyst at Dexter Capital (investment banking) and previously spent a year at JPMorgan Chase. My day job is fundraising support: financial models, cohort and MIS analysis, legal and financial due diligence, and decks that explain the equity story. I've authored sector research across fintech, EV & mobility, consumer and more, and I engage founders directly on business models and capital needs.

On the credentials side: CFA Level III cleared, ACCA 12/13 (Global Rank 7 in APM), and BBA in Finance & Accountancy from Christ University.

I'm based in Bangalore and would be glad to discuss how I can add value to {{company}}.

Best,
Shreya Sil
+91 8217654055 | shreyasil777@gmail.com`,
  },
];

/** Pick the best template for a job and fill in role + company. */
export function buildIntroNote(job: { title: string; company: string; tags?: string[] }): string {
  const title = job.title || "this role";
  const company = job.company && job.company !== "—" ? job.company : "your team";
  const probe = `${job.title} ${(job.tags || []).join(" ")}`;
  let key = "finance";
  if (/founder|chief\s+of\s+staff|special\s+projects|office\s+of\s+the/i.test(probe)) key = "founders-office";
  else if (/finance\s*(&|and|\+)\/?\s*(ops|operations)|business\s+operations/i.test(probe)) key = "finance-ops";
  else if (/finance|invest|venture|corporate\s+development|fundrais|investor\s+relations/i.test(probe)) key = "finance";
  const tpl = NOTE_TEMPLATES.find((t) => t.key === key) || NOTE_TEMPLATES[0];
  return tpl.body.replaceAll("{{title}}", title).replaceAll("{{company}}", company);
}

/** Cold email draft for a startup founder (used by the Cold email view). */
export function buildColdEmail(target: {
  name: string;
  one_liner?: string;
  founders?: { name: string; title?: string }[];
}): string {
  const company = target.name || "your startup";
  const first = (target.founders || []).map((f) => String(f.name || "").trim().split(/\s+/)[0]).find(Boolean) || "";
  const greet = first ? `Hi ${first},` : `Hi ${company} team,`;
  const hook = target.one_liner ? ` ${company} caught my attention: ${target.one_liner.replace(/[.\s]+$/, "")}.` : ` I came across ${company} and would love to help build it.`;
  return `${greet}

I'm Shreya, an investment banking analyst at Dexter Capital in Bangalore. I work with founders every day on fundraising, financial models, due diligence and investor decks, and I'm now looking for a Founder's Office or Finance & Operations role at an early-stage startup.${hook}

A quick snapshot:
- Junior Analyst at Dexter Capital: fundraising decks, MIS and cohort analysis, FDD/LDD for live investor mandates; I also work directly with founders on business models and capital needs.
- Before that: JPMorgan Chase (Commercial & Investment Banking) and an internship at Nuvama Wealth.
- CFA Level III cleared, ACCA 12/13 (Global Rank 7, AIR 3 in APM), BBA Finance from Christ University (CGPA 9.5/10).
- Led an 80+ member finance cell at Christ University as President.

I'm based in Bangalore and happy to work remotely or in person. Would you be open to a short call this week?

Best,
Shreya Sil
+91 8217654055 | shreyasil777@gmail.com`;
}
