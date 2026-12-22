export type SourceId =
  | "linkedin"
  | "hn"
  | "lever"
  | "ashby"
  | "greenhouse"
  | "smartrecruiters"
  | "github"
  | "websearch"
  | "remotive"
  | "remoteok"
  | "wwr"
  | "adzuna"
  | "jsearch";

export interface RawJob {
  source: SourceId;
  externalId: string;
  title: string;
  company: string;
  location: string;
  workType?: string;
  url: string;
  description?: string;
  salary?: string;
  applicants?: string;
  postedAt?: string | null;
  postedLabel?: string;
  listedDate?: string | null;
  isRemote?: boolean;
  /** True only when the source query itself guarantees the job was posted inside the last hour. */
  freshHint?: boolean;
}
