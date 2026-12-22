/* First Hour — single-page app (no dependencies) */
(() => {
  "use strict";

  /* ============================== helpers ============================== */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const HOUR = 3600000;
  const DAY = 86400000;
  const STATUS_LABELS = { new: "New", saved: "Shortlisted", applied: "Applied", interview: "Interview", offer: "Offer", rejected: "Closed", hidden: "Hidden" };
  const PIPE_COLS = [
    ["saved", "Shortlisted"],
    ["applied", "Applied"],
    ["interview", "Interview"],
    ["offer", "Offer"],
    ["rejected", "Closed"],
  ];
  const LOC_TAGS = ["Bangalore", "Remote", "India"];
  const SOURCE_FALLBACK = {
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
  const SOURCE_HINTS = {
    linkedin: "Public LinkedIn search. Founder's office, finance & ops, finance and IR queries every scan, plus a daily 7-day sweep, paced to avoid rate limits.",
    hn: "Latest 'Ask HN: Who is hiring?' thread, filtered for India / remote roles.",
    lever: "Public job boards of CRED, Meesho, Neon, Outreach, Brilliant and Palantir.",
    ashby: "Public job boards of 49 global and Indian startups (OpenAI, Notion, Ramp, Atlan, Navi, Scaler and more).",
    greenhouse: "Public job boards of 50 global and Indian startups (Stripe, Figma, GitLab, Groww, Porter, Slice and more).",
    smartrecruiters: "Public job boards of Freshworks, Swiggy, Unacademy and Upstox.",
    github: "Public GitHub issues that mention hiring for these roles (last 14 days). Runs every 6 hours.",
    websearch: "Needs a free Serper key (below). Searches Google for hiring posts on X/Twitter, Instagram, LinkedIn posts, Wellfound and Cutshort.",
    remotive: "Remote-first startup jobs.",
    remoteok: "Remote OK public job feed.",
    wwr: "We Work Remotely — sales, marketing and finance feeds.",
    adzuna: "Needs an Adzuna API key (below). Runs about once an hour.",
    jsearch: "Needs a RapidAPI JSearch key (below). Runs every 4 hours.",
  };
  const ICONS = {
    arrow: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9"/></svg>`,
    bookmark: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12v16l-6-4-6 4z"/></svg>`,
    bookmarkOn: `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12v16l-6-4-6 4z"/></svg>`,
    note: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14v12l-4 4H5z"/><path d="M9 9h6M9 13h4"/></svg>`,
    x: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
    search: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
    copy: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>`,
    download: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>`,
    logout: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/></svg>`,
    bell: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 21h4"/></svg>`,
  };

  /* ============================== state ============================== */
  const state = {
    authed: false,
    needsSetup: false,
    passcodeAvailable: false,
    passcodeSetupAllowed: false,
    account: null,
    loginMode: null,
    view: "inbox",
    jobs: [],
    targets: [],
    offset: 0,
    filters: { q: "", loc: "all", role: "all", source: "all", sort: "newest", window: "all" },
    targetFilters: { bucket: "all", status: "all", q: "" },
    status: null,
    settings: null,
    selectedId: null,
    lastRunId: -1,
    freshSig: "",
    dragId: null,
  };
  let pollTimer = null;
  let clockTimer = null;
  let toastTimer = null;

  const nowMs = () => Date.now() + (state.offset || 0);
  const sourceLabel = (s) =>
    (state.settings && state.settings.sourceLabels && state.settings.sourceLabels[s]) || SOURCE_FALLBACK[s] || s;

  function rel(iso) {
    if (!iso) return "";
    const t = Date.parse(iso);
    if (isNaN(t)) return "";
    const d = nowMs() - t;
    if (d < 45e3) return "just now";
    if (d < 3600e3) return `${Math.max(1, Math.round(d / 60e3))}m ago`;
    if (d < DAY) return `${Math.round(d / 3600e3)}h ago`;
    if (d < 30 * DAY) return `${Math.round(d / DAY)}d ago`;
    return new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  }

  function fmtShortDate(ymd) {
    const t = Date.parse(`${ymd}T00:00:00Z`);
    if (isNaN(t)) return ymd;
    return new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  }

  function fmtCountdown(ms) {
    if (ms <= 0) return "any second";
    if (ms < 60e3) return `${Math.ceil(ms / 1000)}s`;
    return `${Math.round(ms / 60e3)} min`;
  }

  function fmtLeft(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    return `${m} min`;
  }

  function freshInfo(job) {
    if (!job || job.status === "hidden") return { fresh: false, leftMs: 0 };
    const anchor = job.posted_at || job.fresh_at;
    if (!anchor) return { fresh: false, leftMs: 0 };
    const t = Date.parse(anchor);
    if (isNaN(t)) return { fresh: false, leftMs: 0 };
    const leftMs = t + HOUR - nowMs();
    return { fresh: leftMs > 0, leftMs };
  }

  function freshEnd(job) {
    const anchor = job.posted_at || job.fresh_at;
    return anchor ? Date.parse(anchor) + HOUR : Infinity;
  }

  function freshSignature() {
    return state.jobs
      .filter((j) => ["new", "saved"].includes(j.status) && freshInfo(j).fresh)
      .map((j) => j.id)
      .join("|");
  }

  function postedHTML(job) {
    if (job.posted_at) return `Posted <span data-rel="${esc(job.posted_at)}">${esc(rel(job.posted_at))}</span>`;
    if (job.fresh_at) return "Posted in the last hour";
    if (job.listed_date) {
      const today = new Date(nowMs()).toISOString().slice(0, 10);
      if (job.listed_date === today) return "Listed today";
      return `Listed ${esc(fmtShortDate(job.listed_date))}`;
    }
    return `Found <span data-rel="${esc(job.first_seen_at)}">${esc(rel(job.first_seen_at))}</span>`;
  }

  function isEditing() {
    const ae = document.activeElement;
    if (!ae) return false;
    const tag = ae.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      const t = (ae.type || "text").toLowerCase();
      return !["checkbox", "radio", "button", "submit"].includes(t);
    }
    return false;
  }

  /* ============================== api ============================== */
  async function api(path, opts = {}) {
    const init = { credentials: "same-origin", ...opts, headers: { ...(opts.body ? { "Content-Type": "application/json" } : {}), ...(opts.headers || {}) } };
    const res = await fetch(path, init);
    let data = null;
    try {
      data = await res.json();
    } catch {}
    if (res.status === 401) {
      if (state.authed) {
        state.authed = false;
        showLogin();
      }
      throw new Error("Please sign in again.");
    }
    if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
    return data;
  }

  /* ============================== auth ============================== */
  function setLoginMode(mode) {
    state.loginMode = mode;
    renderLogin();
  }

  function showLogin() {
    $("#app").classList.add("hidden");
    $("#login").classList.remove("hidden");
    $("#drawer-root").innerHTML = "";
    document.body.classList.remove("drawer-open");
    const canPasscode = !!state.passcodeAvailable || !!state.passcodeSetupAllowed;
    if (!state.loginMode) state.loginMode = canPasscode ? "passcode" : "signin";
    if (state.loginMode === "passcode" && !canPasscode) state.loginMode = "signin";
    renderLogin();
  }

  function renderLogin() {
    const mode = state.loginMode || "signin";
    const isPasscode = mode === "passcode";
    const setup = isPasscode && !!state.needsSetup;
    const canPasscode = !!state.passcodeAvailable || !!state.passcodeSetupAllowed;
    const errEl = $("#login-error");
    $("#login-tabs").classList.toggle("hidden", isPasscode);
    $("#login-email-field").classList.toggle("hidden", isPasscode);
    $("#login-tab-signin").classList.toggle("active", mode === "signin");
    $("#login-tab-signup").classList.toggle("active", mode === "signup");
    if (isPasscode) {
      $("#login-title").textContent = setup ? "Create your private passcode." : "Your private job radar.";
      $("#login-sub").textContent = setup
        ? "Single-user access. Set a passcode now — you will use it every time you open the radar."
        : "Founder's Office, Finance & Operations and Finance roles in Bangalore, India and remote — found minutes after they go live.";
      $("#login-label").textContent = setup ? "New passcode (8+ characters)" : "Passcode";
      $("#login-submit").textContent = setup ? "Create passcode & enter" : "Unlock";
      $("#login-pw").setAttribute("autocomplete", setup ? "new-password" : "current-password");
      $("#login-foot").textContent = "Single-user access. Your jobs, notes and pipeline stay in your own database on this machine.";
    } else {
      const signup = mode === "signup";
      $("#login-title").textContent = signup ? "Create your account." : "Your job radar.";
      $("#login-sub").textContent = signup
        ? "Sign up with your email to keep your own shortlist, notes and pipeline. One account per email."
        : "Founder's Office, Finance & Operations and Finance roles in Bangalore, India and remote — found minutes after they go live.";
      $("#login-label").textContent = "Password";
      $("#login-submit").textContent = signup ? "Create account" : "Sign in";
      $("#login-pw").setAttribute("autocomplete", signup ? "new-password" : "current-password");
      $("#login-foot").textContent = "Your jobs, notes and pipeline stay in your own account, linked to your email. Other people cannot see them.";
    }
    $("#login-pw").value = "";
    errEl.textContent = "";
    const sw = $("#login-switch");
    sw.classList.toggle("hidden", !canPasscode);
    sw.textContent = isPasscode ? "Sign in with email instead" : "Use passcode instead";
    setTimeout(() => {
      const el = isPasscode ? $("#login-pw") : $("#login-email");
      if (el) el.focus();
    }, 60);
  }

  function applyAccountUI() {
    const mini = $(".profile-mini");
    if (!mini) return;
    const av = $(".profile-mini .avatar");
    const pn = $(".profile-mini .p-name");
    const ps = $(".profile-mini .p-sub");
    if (state.account) {
      const email = state.account.email || "";
      const handle = email.split("@")[0] || "You";
      const initials = handle.replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "ME";
      if (av) av.textContent = initials;
      if (pn) pn.textContent = handle;
      if (ps) ps.textContent = email;
    } else {
      if (av) av.textContent = "SS";
      if (pn) pn.textContent = "Shreya Sil";
      if (ps) ps.textContent = "Bangalore · CFA L3 · ACCA";
    }
  }

  async function boot() {
    try {
      const me = await fetch("/api/auth/me", { credentials: "same-origin" }).then((r) => r.json());
      state.authed = !!me.authed;
      state.needsSetup = !!me.needsSetup;
      state.passcodeAvailable = !!me.passcodeAvailable;
      state.passcodeSetupAllowed = !!me.passcodeSetupAllowed;
      state.account = me.account || null;
      if (me.authed) await enterApp();
      else showLogin();
    } catch {
      showLogin();
      $("#login-error").textContent = "Cannot reach the server. Is it running?";
    }
  }

  async function enterApp() {
    $("#login").classList.add("hidden");
    $("#app").classList.remove("hidden");
    applyAccountUI();
    try {
      await loadAll();
    } catch (e) {
      showToast(e.message || "Could not load data");
    }
    if (pollTimer) clearInterval(pollTimer);
    if (clockTimer) clearInterval(clockTimer);
    pollTimer = setInterval(pollStatus, 10000);
    clockTimer = setInterval(tick, 15000);
  }

  async function loadAll() {
    const [jobsRes, statusRes, settingsRes, targetsRes] = await Promise.all([
      api("/api/jobs"),
      api("/api/status"),
      api("/api/settings"),
      api("/api/targets").catch(() => ({ targets: [] })),
    ]);
    state.jobs = jobsRes.jobs || [];
    state.targets = targetsRes.targets || [];
    state.offset = (jobsRes.now || Date.now()) - Date.now();
    state.status = statusRes;
    state.lastRunId = statusRes.lastRun && statusRes.lastRun.finished_at ? statusRes.lastRun.id : -1;
    state.settings = settingsRes.settings;
    state.freshSig = freshSignature();
    renderAll();
  }

  async function refreshJobs() {
    const res = await api("/api/jobs");
    state.jobs = (res.jobs || []).map((j) => {
      const prev = state.jobs.find((p) => p.id === j.id);
      return prev && prev._note ? Object.assign({}, j, { _note: prev._note }) : j;
    });
    state.offset = (res.now || Date.now()) - Date.now();
  }

  async function signOut() {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {}
    state.authed = false;
    state.account = null;
    state.loginMode = null;
    state.jobs = [];
    state.selectedId = null;
    state.status = null;
    state.settings = null;
    if (pollTimer) clearInterval(pollTimer);
    if (clockTimer) clearInterval(clockTimer);
    state.needsSetup = false;
    showLogin();
    showToast("Signed out.");
  }

  /* ============================== polling & clock ============================== */
  async function pollStatus() {
    if (!state.authed || document.hidden) return;
    try {
      const st = await api("/api/status");
      const prev = state.status;
      state.offset = (st.now || Date.now()) - Date.now();
      state.status = st;
      const run = st.lastRun;
      const completed = run && run.finished_at && run.id !== state.lastRunId;
      if (completed) {
        state.lastRunId = run.id;
        await refreshJobs();
        void loadTargets();
        state.freshSig = freshSignature();
        if (isEditing()) {
          renderNav();
          renderScanCard();
          refreshKpis();
        } else {
          renderAll();
        }
        if (run.inserted > 0) notify(`${run.inserted} new job${run.inserted > 1 ? "s" : ""} found`, run.inserted);
        else showToast("Scan finished. No new matches this round.");
      } else {
        if (run && run.finished_at) state.lastRunId = run.id;
        renderScanCard();
        if (prev && prev.scanning && !st.scanning) {
          refreshKpis();
          if (!isEditing() && state.view !== "settings") renderView();
        }
      }
    } catch {}
  }

  function tick() {
    if (!state.authed) return;
    $$("[data-rel]").forEach((el) => {
      const t = rel(el.dataset.rel);
      if (t && el.textContent !== t) el.textContent = t;
    });
    $$("[data-fresh]").forEach((el) => {
      const job = state.jobs.find((j) => j.id === el.dataset.fresh);
      if (!job) return;
      const fi = freshInfo(job);
      el.textContent = fi.fresh ? `${fmtLeft(fi.leftMs)} left` : "window closed";
    });
    $$("[data-drawer-fresh]").forEach((el) => {
      const job = state.jobs.find((j) => j.id === el.dataset.drawerFresh);
      if (!job) return;
      const fi = freshInfo(job);
      el.textContent = fi.fresh ? `${fmtLeft(fi.leftMs)} left` : "window closed";
    });
    renderScanCard();
    const sig = freshSignature();
    if (sig !== state.freshSig) {
      state.freshSig = sig;
      if (!isEditing() && !state.dragId) renderAll();
    }
  }

  function notify(message, count) {
    showToast(`${message} — check the inbox.`);
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification("First Hour — new roles", { body: message, tag: "first-hour-jobs" });
      } catch {}
    }
  }

  function showToast(message, actionLabel, actionFn) {
    const root = $("#toast-root");
    if (!root) return;
    root.innerHTML = `<div class="toast"><span>${esc(message)}</span>${actionLabel ? `<button class="toast-act" id="toast-act">${esc(actionLabel)}</button>` : ""}</div>`;
    if (actionLabel && actionFn) {
      const b = $("#toast-act");
      if (b) b.onclick = () => {
        root.innerHTML = "";
        actionFn();
      };
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      root.innerHTML = "";
    }, 6000);
  }

  /* ============================== stats ============================== */
  function stats() {
    const jobs = state.jobs.filter((j) => j.status !== "hidden");
    const fresh = jobs.filter((j) => ["new", "saved"].includes(j.status) && freshInfo(j).fresh).length;
    const newToday = jobs.filter((j) => j.status === "new" && nowMs() - Date.parse(j.first_seen_at) < DAY).length;
    const inPipe = jobs.filter((j) => ["saved", "applied", "interview", "offer"].includes(j.status)).length;
    const interviews = jobs.filter((j) => ["interview", "offer"].includes(j.status)).length;
    const applied = jobs.filter((j) => ["applied", "interview", "offer"].includes(j.status) || j.applied_at).length;
    return { fresh, newToday, inPipe, interviews, applied };
  }

  function kpiHTML() {
    const s = stats();
    return `
      <div class="kpi"><div class="kpi-num">${s.newToday}</div><div class="kpi-label">New in the last 24h</div></div>
      <div class="kpi accent"><div class="kpi-num">${s.fresh}</div><div class="kpi-label">In their 1-hour window</div><small>Apply before the clock runs out</small></div>
      <div class="kpi"><div class="kpi-num">${s.inPipe}</div><div class="kpi-label">In your pipeline</div><small>${s.applied} applied so far</small></div>
      <div class="kpi"><div class="kpi-num">${s.interviews}</div><div class="kpi-label">Interviews &amp; offers</div></div>`;
  }

  function refreshKpis() {
    const el = $("#kpis");
    if (el) el.innerHTML = kpiHTML();
  }

  /* ============================== nav & scan card ============================== */
  function renderNav() {
    $$(".nav-item").forEach((el) => el.classList.toggle("active", el.dataset.view === state.view));
    const s = stats();
    const newCount = state.jobs.filter((j) => j.status === "new").length;
    const pipeCount = state.jobs.filter((j) => ["saved", "applied", "interview", "offer"].includes(j.status)).length;
    setCount($("#nav-inbox-count"), newCount);
    setCount($("#nav-fresh-count"), s.fresh);
    setCount($("#nav-pipe-count"), pipeCount);
    setCount($("#nav-targets-count"), state.targets.filter((t) => t.status === "new").length);
  }

  function setCount(el, n) {
    if (!el) return;
    el.textContent = String(n);
    el.classList.toggle("zero", !n);
  }

  function renderScanCard() {
    const st = state.status;
    if (!st) return;
    const dot = $("#scan-dot");
    const title = $("#scan-title");
    const meta = $("#scan-meta");
    const last = $("#scan-last");
    const btn = $("#refresh-btn");
    const srcEl = $("#scan-sources");
    if (!dot) return;

    dot.className = "dot " + (st.scanning ? "scanning" : "idle");
    title.textContent = st.scanning ? "Scanning the internet…" : "Scanner on watch";
    if (st.scanning) meta.textContent = "Checking fresh roles across sources. Takes about a minute.";
    else if (st.nextRunAt) {
      const ms = Date.parse(st.nextRunAt) - nowMs();
      meta.textContent = `Next scan ${ms <= 500 ? "any second" : "in " + fmtCountdown(ms)} · every ${st.pollMinutes} min`;
    } else meta.textContent = `Every ${st.pollMinutes} min`;

    if (btn) {
      btn.disabled = !!st.scanning;
      btn.textContent = st.scanning ? "Scanning…" : "Scan now";
    }

    const finished = st.lastRun && st.lastRun.finished_at ? st.lastRun : null;
    if (finished) {
      const found = (finished.results || []).reduce((a, r) => a + (r.found || 0), 0);
      const errs = (finished.results || []).filter((r) => r.error).length;
      last.textContent = `Last scan ${rel(finished.finished_at)}: ${finished.inserted} new from ${found} listings${errs ? ` · ${errs} source issue${errs > 1 ? "s" : ""}` : ""}`;
    } else last.textContent = st.scanning ? "First scan is running…" : "";

    const sstatus = st.sourceStatus || {};
    const show = (st.enabledSources || []).filter(
      (s) => (s !== "adzuna" || st.integrations.adzuna) && (s !== "jsearch" || st.integrations.jsearch),
    );
    srcEl.innerHTML = show
      .map((s) => {
        const x = sstatus[s];
        const cls = !x || !x.lastAt ? "" : x.error ? "warn" : "ok";
        const val = x && x.lastAt ? (x.error ? "retry" : `${x.inserted} new`) : "—";
        const tip = x && x.error ? x.error : x && x.lastAt ? `Checked ${rel(x.lastAt)} · ${x.found} listings scanned` : "Not checked yet";
        return `<div class="src-row" title="${esc(tip)}"><span class="src-dot ${cls}"></span>${esc(sourceLabel(s))}<b>${esc(val)}</b></div>`;
      })
      .join("");
  }

  /* ============================== inbox ============================== */
  function inboxJobs() {
    let list = state.jobs.filter((j) => j.status !== "hidden");
    if (state.view === "fresh") list = list.filter((j) => ["new", "saved"].includes(j.status) && freshInfo(j).fresh);
    else list = list.filter((j) => ["new", "saved"].includes(j.status));

    const f = state.filters;
    const anchorMs = (j) => Date.parse(j.posted_at || j.fresh_at || (j.listed_date ? `${j.listed_date}T00:00:00.000Z` : "") || j.first_seen_at || 0) || 0;
    if (f.window === "fresh") list = list.filter((j) => freshInfo(j).fresh);
    else if (f.window === "week") list = list.filter((j) => nowMs() - anchorMs(j) <= 7 * DAY);
    if (f.loc !== "all") list = list.filter((j) => j.loc_type === f.loc);
    if (f.role && f.role !== "all") {
      const has = (j, words) => (j.tags || []).some((t) => words.some((w) => t.toLowerCase().includes(w)));
      if (f.role === "founders") list = list.filter((j) => has(j, ["founder's office", "chief of staff"]));
      else if (f.role === "financeops") list = list.filter((j) => has(j, ["finance & ops"]));
      else if (f.role === "finance") list = list.filter((j) => has(j, ["finance"]) && !has(j, ["finance & ops"]));
      else if (f.role === "fundraising") list = list.filter((j) => has(j, ["fundraising & ir"]));
    }
    if (f.source !== "all") list = list.filter((j) => j.source === f.source);
    if (f.q.trim()) {
      const q = f.q.trim().toLowerCase();
      list = list.filter((j) =>
        `${j.title} ${j.company} ${j.location} ${(j.tags || []).join(" ")} ${j.description || ""}`.toLowerCase().includes(q),
      );
    }
    if (f.sort === "score") list.sort((a, b) => b.score - a.score || Date.parse(b.sort_at || b.first_seen_at) - Date.parse(a.sort_at || a.first_seen_at));
    else if (state.view === "fresh" || f.window === "fresh") list.sort((a, b) => freshEnd(a) - freshEnd(b));
    else list.sort((a, b) => Date.parse(b.sort_at || b.first_seen_at) - Date.parse(a.sort_at || a.first_seen_at));
    return list;
  }

  function chipBtn(chip, value, label, active, extraClass = "") {
    return `<button class="chip ${extraClass} ${active ? "active" : ""}" data-action="chip" data-chip="${chip}" data-value="${value}">${esc(label)}</button>`;
  }

  function renderInbox() {
    const root = $("#view-root");
    const isFresh = state.view === "fresh";
    const st = state.status;
    const dateLabel = new Date(nowMs()).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }).toUpperCase();
    const sub = isFresh
      ? "Every open role first seen inside its first hour. Sorted by time left — apply first, research after."
      : `Founder's Office, Finance & Operations and Finance roles in Bangalore, India and remote — scored against your resume. Scanning every ${st ? st.pollMinutes : 15} minutes, with a daily sweep of active roles from the past 7 days.`;

    const presentSources = [...new Set(state.jobs.map((j) => j.source))].sort((a, b) => sourceLabel(a).localeCompare(sourceLabel(b)));
    const f = state.filters;

    root.innerHTML = `
      <header class="view-head">
        <div>
          <div class="eyebrow">${isFresh ? "1-hour window" : "Inbox"} · ${esc(dateLabel)}</div>
          <h1>${isFresh ? "Apply before the crowd." : "Founder's Office &amp; Finance radar."}</h1>
          <p class="sub">${esc(sub)}</p>
        </div>
        <button class="btn btn-ghost head-refresh" data-action="refresh">Scan now</button>
      </header>

      <section class="kpis" id="kpis">${kpiHTML()}</section>

      <section class="toolbar">
        <div class="search-box">${ICONS.search}<input id="search-input" type="search" placeholder="Search title, company, skill…" value="${esc(f.q)}" autocomplete="off" spellcheck="false"></div>
        <div class="chips">
          ${chipBtn("loc", "all", "All", f.loc === "all")}
          ${chipBtn("loc", "bangalore", "Bangalore", f.loc === "bangalore")}
          ${chipBtn("loc", "remote", "Remote", f.loc === "remote")}
          ${chipBtn("loc", "india", "India", f.loc === "india")}
          ${chipBtn("window", "fresh", "Apply now", f.window === "fresh", "chip-fresh")}
          ${chipBtn("window", "week", "This week", f.window === "week")}
        </div>
        <select id="filter-role" class="select" aria-label="Role">
          <option value="all" ${f.role === "all" ? "selected" : ""}>All target roles</option>
          <option value="founders" ${f.role === "founders" ? "selected" : ""}>Founder's Office</option>
          <option value="financeops" ${f.role === "financeops" ? "selected" : ""}>Finance &amp; Ops</option>
          <option value="finance" ${f.role === "finance" ? "selected" : ""}>Finance</option>
          <option value="fundraising" ${f.role === "fundraising" ? "selected" : ""}>Fundraising &amp; IR</option>
        </select>
        <select id="filter-source" class="select" aria-label="Source">
          <option value="all" ${f.source === "all" ? "selected" : ""}>All sources</option>
          ${presentSources.map((s) => `<option value="${esc(s)}" ${f.source === s ? "selected" : ""}>${esc(sourceLabel(s))}</option>`).join("")}
        </select>
        <select id="filter-sort" class="select" aria-label="Sort">
          <option value="newest" ${f.sort === "newest" ? "selected" : ""}>Newest first</option>
          <option value="score" ${f.sort === "score" ? "selected" : ""}>Best match</option>
        </select>
      </section>

      <div class="list-head"><span id="list-count"></span><span class="list-hint">Invite-only radar · data stays in your own database</span></div>
      <section class="jobs" id="job-list"></section>`;

    renderJobList();
  }

  function emptyHTML() {
    const st = state.status;
    const scanning = st && st.scanning;
    const total = state.jobs.filter((j) => j.status !== "hidden").length;
    if (scanning && (state.view === "fresh" || !total)) {
      return `<div class="empty"><div class="spinner"></div><div class="empty-title">Scanning the internet…</div><p class="empty-sub">Pulling fresh roles from LinkedIn, global startup job boards, Hacker News and more. First results appear in about a minute.</p></div>`;
    }
    if (state.view === "fresh") {
      return `<div class="empty"><div class="empty-title">Nothing in the 1-hour window right now.</div><p class="empty-sub">The scanner checks every ${st ? st.pollMinutes : 15} minutes. When a matching role goes live, it lands here first.</p></div>`;
    }
    if (!total) {
      return `<div class="empty"><div class="empty-title">No jobs yet.</div><p class="empty-sub">Hit "Scan now" to pull the latest Founder's Office, Finance & Ops and Finance roles. New scans also run automatically.</p><button class="btn btn-primary btn-sm" data-action="refresh">Scan now</button></div>`;
    }
    return `<div class="empty"><div class="empty-title">No jobs match these filters.</div><p class="empty-sub">Try clearing the search or switching back to All locations.</p><button class="btn btn-ghost btn-sm" data-action="clear-filters">Clear filters</button></div>`;
  }

  function renderJobList() {
    const listEl = $("#job-list");
    if (!listEl) return;
    const list = inboxJobs();
    const countEl = $("#list-count");
    if (countEl) countEl.textContent = `${list.length} job${list.length === 1 ? "" : "s"}`;
    if (!list.length) {
      listEl.innerHTML = emptyHTML();
      return;
    }
    listEl.innerHTML = list.map((j, i) => jobCardHTML(j, i)).join("");
  }

  function jobCardHTML(job, idx) {
    const fi = freshInfo(job);
    const tags = job.tags || [];
    const roleTags = tags.filter((t) => !LOC_TAGS.includes(t));
    const locTag = tags.find((t) => LOC_TAGS.includes(t));
    const isNew = job.status === "new" && !job.viewed_at;
    const statusBadge = ["saved", "applied", "interview", "offer", "rejected"].includes(job.status)
      ? `<span class="badge badge-status st-${job.status}">${STATUS_LABELS[job.status]}</span>`
      : "";
    const freshBadge =
      fi.fresh && ["new", "saved"].includes(job.status)
        ? `<span class="fresh-badge"><span class="fresh-dot"></span>APPLY NOW · <span data-fresh="${esc(job.id)}">${fmtLeft(fi.leftMs)} left</span></span>`
        : "";
    const saved = job.status === "saved";
    return `
      <article class="job-card ${fi.fresh && ["new", "saved"].includes(job.status) ? "is-fresh" : ""} ${saved ? "is-saved" : ""}" data-id="${esc(job.id)}" style="--i:${Math.min(idx, 8)};--score:${Number(job.score) || 0}">
        <button class="score-ring ${job.score >= 75 ? "hi" : job.score >= 60 ? "mid" : ""}" data-action="open" data-id="${esc(job.id)}" title="Match score ${job.score}/100">
          <span class="score-num">${job.score}</span><span class="score-lbl">match</span>
        </button>
        <div class="job-body" data-action="open" data-id="${esc(job.id)}" role="button" tabindex="0">
          <div class="job-top">
            <h3 class="job-title">${esc(job.title)}</h3>
            <div class="badges">${freshBadge}${isNew ? `<span class="badge badge-new">NEW</span>` : ""}${statusBadge}</div>
          </div>
          <div class="job-co">
            <span>${esc(job.company)}</span><span class="co-sep">·</span>
            <span class="job-loc">${esc(job.location || "Location not stated")}</span>
            ${job.work_type ? `<span class="meta-item">· ${esc(job.work_type)}</span>` : ""}
          </div>
          <div class="job-tags">
            ${roleTags.map((t) => `<span class="tag tag-role">${esc(t)}</span>`).join("")}
            ${locTag ? `<span class="tag tag-loc">${esc(locTag)}</span>` : ""}
            <span class="tag tag-src">${esc(sourceLabel(job.source))}</span>
            ${job.salary ? `<span class="meta-item">${esc(job.salary)}</span>` : ""}
            ${job.applicants ? `<span class="meta-item">· ${esc(job.applicants)}</span>` : ""}
            <span class="meta-item meta-time">${postedHTML(job)}</span>
          </div>
        </div>
        <div class="job-actions">
          <button class="btn btn-primary btn-apply" data-action="apply" data-id="${esc(job.id)}">Apply ${ICONS.arrow}</button>
          <div class="job-actions-row">
            <button class="icon-btn ${saved ? "is-on" : ""}" data-action="toggle-save" data-id="${esc(job.id)}" title="${saved ? "Remove from shortlist" : "Shortlist"}">${saved ? ICONS.bookmarkOn : ICONS.bookmark}</button>
            <button class="icon-btn" data-action="open" data-id="${esc(job.id)}" title="Open details">${ICONS.note}</button>
            <button class="icon-btn" data-action="hide" data-id="${esc(job.id)}" title="Hide this job">${ICONS.x}</button>
          </div>
        </div>
      </article>`;
  }

  /* ============================== cold email targets ============================== */
  function targetBucketLabel(b) {
    return b === "bangalore" ? "Bangalore" : b === "india" ? "India" : b === "remote" ? "Remote global" : b;
  }

  function targetCardHTML(t) {
    const founders = (t.founders || []).filter((f) => f && f.name);
    const site = /^https?:\/\//i.test(t.website || "") ? t.website : "";
    const dir = /^https?:\/\//i.test(t.directory_url || "") ? t.directory_url : "";
    const opts = [["new", "To email"], ["emailed", "Emailed"], ["replied", "Replied"], ["closed", "Closed"]]
      .map(([v, l]) => `<option value="${v}" ${t.status === v ? "selected" : ""}>${l}</option>`)
      .join("");
    const founderHTML = founders.length
      ? founders
          .map(
            (f) =>
              `<span class="t-founder"><b>${esc(f.name)}</b>${f.title ? `<small>${esc(f.title)}</small>` : ""}${/^https?:\/\//i.test(f.linkedin || "") ? `<a href="${esc(f.linkedin)}" target="_blank" rel="noopener noreferrer">LinkedIn ↗</a>` : ""}${/^https?:\/\//i.test(f.twitter || "") ? `<a href="${esc(f.twitter)}" target="_blank" rel="noopener noreferrer">X ↗</a>` : ""}</span>`,
          )
          .join("")
      : `<span class="meta-item">Founder names load on the next scan. Open the YC page to see the team.</span>`;
    return `
      <article class="target-card" data-id="${esc(t.id)}">
        <div class="t-head">
          <div>
            <h3 class="job-title">${esc(t.name)}</h3>
            <div class="job-co">
              ${t.batch ? `<span>${esc(t.batch)}</span><span class="co-sep">·</span>` : ""}
              <span>${t.team_size ? `${esc(t.team_size)} people` : "Team size n/a"}</span>
              <span class="co-sep">·</span>
              <span class="job-loc">${esc(t.location || "—")}</span>
              <span class="tag tag-loc">${esc(targetBucketLabel(t.bucket))}</span>
            </div>
          </div>
          <select class="select" data-target-status="${esc(t.id)}" aria-label="Outreach status">${opts}</select>
        </div>
        ${t.one_liner ? `<p class="t-desc">${esc(t.one_liner)}</p>` : ""}
        <div class="t-founders">${founderHTML}</div>
        <div class="t-actions">
          <button class="btn btn-primary btn-sm" data-action="copy-cold" data-id="${esc(t.id)}">${ICONS.copy} Copy cold email</button>
          ${dir ? `<a class="btn btn-ghost btn-sm" href="${esc(dir)}" target="_blank" rel="noopener noreferrer">YC page ↗</a>` : ""}
          ${site ? `<a class="btn btn-ghost btn-sm" href="${esc(site)}" target="_blank" rel="noopener noreferrer">Website ↗</a>` : ""}
        </div>
      </article>`;
  }

  function visibleTargets() {
    const f = state.targetFilters;
    let list = state.targets.slice();
    if (f.bucket !== "all") list = list.filter((t) => t.bucket === f.bucket);
    if (f.status !== "all") list = list.filter((t) => t.status === f.status);
    if (f.q.trim()) {
      const q = f.q.trim().toLowerCase();
      list = list.filter((t) =>
        `${t.name} ${t.one_liner} ${t.location} ${(t.founders || []).map((x) => x.name).join(" ")}`.toLowerCase().includes(q),
      );
    }
    const rank = { new: 0, emailed: 1, replied: 2, closed: 3 };
    list.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || String(b.batch).localeCompare(String(a.batch)) || String(a.name).localeCompare(String(b.name)));
    return list;
  }

  function renderTargets() {
    const root = $("#view-root");
    const f = state.targetFilters;
    const all = state.targets;
    const meta = (state.status && state.status.targets) || {};
    const counts = {
      all: all.length,
      bangalore: all.filter((t) => t.bucket === "bangalore").length,
      india: all.filter((t) => t.bucket === "india").length,
      remote: all.filter((t) => t.bucket === "remote").length,
    };
    root.innerHTML = `
      <header class="view-head">
        <div>
          <div class="eyebrow">Cold email</div>
          <h1>Founders you can email.</h1>
          <p class="sub">Early-stage YC startups in Bangalore, India and remote-first worldwide. Founder names and LinkedIn links come from their public YC pages. Copy a cold email, send it, then mark it emailed.</p>
        </div>
        <button class="btn btn-ghost head-refresh" data-action="refresh">Scan now</button>
      </header>
      <section class="toolbar">
        <div class="search-box">${ICONS.search}<input id="target-search" type="search" placeholder="Search startup, founder, sector…" value="${esc(f.q)}" autocomplete="off" spellcheck="false"></div>
        <div class="chips">
          ${["all", "bangalore", "india", "remote"]
            .map((b) => `<button class="chip ${f.bucket === b ? "active" : ""}" data-action="target-chip" data-value="${b}">${b === "all" ? "All" : targetBucketLabel(b)} ${counts[b] || 0}</button>`)
            .join("")}
        </div>
        <select id="target-status-filter" class="select" aria-label="Status">
          ${[["all", "All statuses"], ["new", "To email"], ["emailed", "Emailed"], ["replied", "Replied"], ["closed", "Closed"]]
            .map(([v, l]) => `<option value="${v}" ${f.status === v ? "selected" : ""}>${l}</option>`)
            .join("")}
        </select>
      </section>
      <div class="list-head"><span id="target-count"></span><span class="list-hint">${meta.refreshedAt ? `Targets refreshed ${esc(rel(meta.refreshedAt))}` : "Targets refresh on the next scan"}</span></div>
      <section class="targets" id="target-list"></section>`;
    renderTargetList();
  }

  function renderTargetList() {
    const el = $("#target-list");
    if (!el) return;
    const list = visibleTargets();
    const c = $("#target-count");
    if (c) c.textContent = `${list.length} startup${list.length === 1 ? "" : "s"}`;
    if (!list.length) {
      el.innerHTML = `<div class="empty"><div class="empty-title">${state.targets.length ? "No startups match these filters." : "Cold-email targets are loading."}</div><p class="empty-sub">${state.targets.length ? "Try clearing the filters." : "Run a scan to pull YC startups from India, Bangalore and remote-first teams worldwide."}</p></div>`;
      return;
    }
    el.innerHTML = list.map(targetCardHTML).join("");
  }

  async function loadTargets() {
    try {
      const res = await api("/api/targets");
      state.targets = res.targets || [];
      if (state.view === "targets") renderTargetList();
      renderNav();
    } catch {}
  }

  async function copyColdEmail(id) {
    try {
      const res = await api(`/api/targets/${encodeURIComponent(id)}/email`);
      const text = res.note || "";
      if (!text) return;
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
      else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      showToast("Cold email copied. Paste it into Gmail or LinkedIn, then mark it emailed.");
    } catch (e) {
      showToast(e.message || "Could not copy the cold email.");
    }
  }

  /* ============================== pipeline ============================== */
  function renderPipeline() {
    const root = $("#view-root");
    const tracked = state.jobs.filter((j) => ["saved", "applied", "interview", "offer", "rejected"].includes(j.status));
    const count = (st) => tracked.filter((j) => j.status === st).length;
    const cols = PIPE_COLS.map(([status, label]) => {
      const items = tracked.filter((j) => j.status === status).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
      return `
        <div class="pipe-col" data-drop-status="${status}">
          <div class="pipe-head"><span class="pipe-dot st-${status}"></span><span class="pipe-title">${label}</span><span class="pipe-count">${items.length}</span></div>
          <div class="pipe-items">
            ${items.length ? items.map((j) => pipeCardHTML(j)).join("") : `<div class="pipe-empty">Drop a card here</div>`}
          </div>
        </div>`;
    }).join("");

    root.innerHTML = `
      <header class="view-head">
        <div>
          <div class="eyebrow">Tracker</div>
          <h1>Your pipeline.</h1>
          <p class="sub">Drag cards between stages, or use the stage menu on each card. Notes, next steps and intro notes are saved on the job.</p>
        </div>
        <button class="btn btn-ghost head-refresh" data-action="refresh">Scan now</button>
      </header>
      <div class="pipe-stats">
        <span class="pipe-stat">Shortlisted <b>${count("saved")}</b></span>
        <span class="pipe-stat">Applied <b>${count("applied")}</b></span>
        <span class="pipe-stat">Interviewing <b>${count("interview")}</b></span>
        <span class="pipe-stat">Offers <b>${count("offer")}</b></span>
      </div>
      <div class="pipe-board">${cols}</div>`;
  }

  function pipeCardHTML(job) {
    const submitted = job.applied_at ? `Applied <span data-rel="${esc(job.applied_at)}">${esc(rel(job.applied_at))}</span>` : `Found <span data-rel="${esc(job.first_seen_at)}">${esc(rel(job.first_seen_at))}</span>`;
    const nextDate = job.next_step_at ? fmtShortDate(String(job.next_step_at).slice(0, 10)) : "";
    const options = [["saved", "Shortlisted"], ["applied", "Applied"], ["interview", "Interview"], ["offer", "Offer"], ["rejected", "Closed"], ["new", "Back to inbox"]]
      .map(([v, l]) => `<option value="${v}" ${job.status === v ? "selected" : ""}>${l}</option>`)
      .join("");
    return `
      <div class="p-card" draggable="true" data-drag-id="${esc(job.id)}">
        <h4 class="p-title" data-action="open" data-id="${esc(job.id)}">${esc(job.title)}</h4>
        <div class="p-co">${esc(job.company)} · ${esc(job.location || "—")}</div>
        <div class="p-meta">
          <span class="tag tag-role">${Number(job.score) || 0} match</span>
          ${job.applicants ? `<span class="meta-item">· ${esc(job.applicants)}</span>` : ""}
          <span class="meta-item meta-time">${submitted}</span>
        </div>
        ${job.next_step || job.next_step_at ? `<div class="p-next"><b>Next step${nextDate ? " · " + esc(nextDate) : ""}</b>${esc(job.next_step || "—")}</div>` : ""}
        <div class="p-actions">
          <select class="select" data-stage-select="${esc(job.id)}" aria-label="Change stage">${options}</select>
          <button class="icon-btn" data-action="open" data-id="${esc(job.id)}" title="Open details">${ICONS.note}</button>
        </div>
      </div>`;
  }

  /* ============================== settings ============================== */
  function renderSettings() {
    const root = $("#view-root");
    const s = state.settings;
    if (!s) return;
    if (state.account) {
      root.innerHTML = `
        <header class="view-head">
          <div>
            <div class="eyebrow">Account</div>
            <h1>Settings.</h1>
            <p class="sub">Signed in as ${esc(state.account.email)}. Your shortlist, notes, next steps and pipeline are saved to your account.</p>
          </div>
        </header>
        <div class="settings-grid">
          <section class="card">
            <h2 class="card-title">Your account</h2>
            <p class="card-sub">You are signed in as <strong>${esc(state.account.email)}</strong>. Jobs are scanned once for everyone. Your tracking data is linked to your email only and is not visible to other people.</p>
            <form id="acct-pw-form" class="key-block" autocomplete="off">
              <label class="field"><span>Current password</span><input id="s-acct-cur" type="password" autocomplete="current-password"></label>
              <label class="field"><span>New password (8+ characters)</span><input id="s-acct-new" type="password" autocomplete="new-password"></label>
              <div class="field-actions"><button class="btn btn-ghost btn-sm" type="submit">Update password</button><span class="muted-note" id="s-acct-hint"></span></div>
            </form>
            <div class="data-row">
              <a class="btn btn-ghost btn-sm" href="/api/export.csv" download>${ICONS.download} Export CSV</a>
              <button class="btn btn-ghost btn-sm" data-action="signout">${ICONS.logout} Sign out</button>
            </div>
            <p class="card-sub small">Forgot your password? There is no reset email yet. Ask the app owner to help, or create a new account with another email.</p>
          </section>
        </div>`;
      return;
    }
    const p = s.profile || {};
    const notifSupported = "Notification" in window;
    const notifOn = notifSupported && Notification.permission === "granted";

    root.innerHTML = `
      <header class="view-head">
        <div>
          <div class="eyebrow">Config</div>
          <h1>Settings.</h1>
          <p class="sub">Sources, scan speed, optional API keys and the profile used to score jobs and draft intro notes.</p>
        </div>
      </header>

      <div class="settings-grid">
        <section class="card" id="traffic-card">
          <h2 class="card-title">Traffic</h2>
          <p class="card-sub">Footfall on the public pages and the app, counted on the server.</p>
          <div id="traffic-body" class="traffic-body"><p class="card-sub">Loading traffic…</p></div>
        </section>

        <section class="card">
          <h2 class="card-title">Scanner</h2>
          <p class="card-sub">The radar checks for new roles on a timer. For LinkedIn, 15 minutes is the sweet spot: it stays under the rate limit and still catches jobs inside their first hour.</p>
          <label class="field"><span>Scan interval</span>
            <select id="s-poll" class="select">
              ${[5, 10, 15, 30, 60].map((m) => `<option value="${m}" ${Number(s.pollMinutes) === m ? "selected" : ""}>Every ${m} minutes</option>`).join("")}
            </select>
          </label>
          <div class="toggle-list">
            ${s.allSources
              .map(
                (src) => `
              <label class="toggle-row">
                <span><strong>${esc(sourceLabel(src))}</strong><small>${esc(SOURCE_HINTS[src] || "")}</small></span>
                <input type="checkbox" data-source-toggle value="${esc(src)}" ${s.enabledSources.includes(src) ? "checked" : ""}>
                <span class="toggle"></span>
              </label>`,
              )
              .join("")}
          </div>
          <div class="field-actions">
            <button class="btn btn-primary btn-sm" data-action="save-scanner">Save scanner settings</button>
            <span class="muted-note" id="s-scan-hint"></span>
          </div>
          <div class="field-actions">
            ${
              notifSupported && !notifOn
                ? `<button class="btn btn-ghost btn-sm" data-action="enable-notifs">${ICONS.bell} Enable browser alerts</button><span class="muted-note">Pings you when a scan finds new roles.</span>`
                : `<span class="muted-note">${notifOn ? "Browser alerts are on for new roles." : "Browser alerts are not supported in this browser."}</span>`
            }
          </div>
        </section>

        <section class="card">
          <h2 class="card-title">Optional boosters</h2>
          <p class="card-sub">LinkedIn, Hacker News, Lever, Ashby, Greenhouse, SmartRecruiters, GitHub, Remotive, Remote OK and We Work Remotely work with no keys. Add free keys below for wider coverage — they are stored in your local database.</p>

          <div class="key-block">
            <div class="key-head"><strong>Adzuna India</strong><span class="pill ${s.hasAdzunaKey ? "on" : "off"}">${s.hasAdzunaKey ? "Connected" : "Not connected"}</span></div>
            <p class="card-sub">Adds Indian job boards (Naukri-style listings). Free app_id and app_key from developer.adzuna.com. Runs about once an hour to stay inside the free quota.</p>
            <label class="field"><span>App ID</span><input id="s-adzuna-id" type="text" value="${esc(s.adzunaAppId || "")}" placeholder="app_id" autocomplete="off" spellcheck="false"></label>
            <label class="field"><span>App key${s.hasAdzunaKey ? " — leave blank to keep the saved key" : ""}</span><input id="s-adzuna-key" type="password" placeholder="${s.hasAdzunaKey ? "•••••••• (saved)" : "app_key"}" autocomplete="off"></label>
          </div>

          <div class="key-block">
            <div class="key-head"><strong>JSearch — Google Jobs</strong><span class="pill ${s.hasJsearchKey ? "on" : "off"}">${s.hasJsearchKey ? "Connected" : "Not connected"}</span></div>
            <p class="card-sub">Searches Google for Jobs (LinkedIn, Indeed, Naukri, Wellfound and more). Get a key on RapidAPI (JSearch). Runs every 4 hours to limit quota use.</p>
            <label class="field"><span>RapidAPI key${s.hasJsearchKey ? " — leave blank to keep the saved key" : ""}</span><input id="s-jsearch-key" type="password" placeholder="${s.hasJsearchKey ? "•••••••• (saved)" : "X-RapidAPI-Key"}" autocomplete="off"></label>
          </div>

          <div class="key-block">
            <div class="key-head"><strong>Web + social search (Serper)</strong><span class="pill ${s.hasSerperKey ? "on" : "off"}">${s.hasSerperKey ? "Connected" : "Not connected"}</span></div>
            <p class="card-sub">Searches Google for hiring posts on X/Twitter, Instagram, LinkedIn posts, Wellfound and Cutshort — sites that block direct scraping. Free key from serper.dev (2,500 queries, no card). Runs 4 queries every 12 hours.</p>
            <label class="field"><span>Serper API key${s.hasSerperKey ? " — leave blank to keep the saved key" : ""}</span><input id="s-serper-key" type="password" placeholder="${s.hasSerperKey ? "•••••••• (saved)" : "X-API-KEY"}" autocomplete="off"></label>
          </div>

          <div class="field-actions">
            <button class="btn btn-primary btn-sm" data-action="save-keys">Save keys</button>
            ${s.hasAdzunaKey || s.hasJsearchKey || s.hasSerperKey ? `<button class="btn btn-ghost btn-sm" data-action="clear-keys">Remove saved keys</button>` : ""}
            <span class="muted-note" id="s-keys-hint"></span>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title">Your profile</h2>
          <p class="card-sub">Used to score jobs and draft intro notes. To edit it, change <code>src/resume.ts</code> and restart the server.</p>
          <div class="profile-block">
            <div class="p-big">${esc(p.name || "—")}</div>
            <div>${esc(p.headline || "")}</div>
            <div>${esc(p.location || "")} · ${esc(p.email || "")} · ${esc(p.phone || "")}</div>
          </div>
          <ul class="profile-list">${(p.highlights || []).map((h) => `<li>${esc(h)}</li>`).join("")}</ul>
        </section>

        <section class="card">
          <h2 class="card-title">Access &amp; data</h2>
          <p class="card-sub">This site is private to you. ${s.envPassword ? "The passcode is set by the APP_PASSWORD environment variable." : "Your passcode protects every page and API route."}</p>
          ${
            s.envPassword
              ? ""
              : `<form id="pw-form" class="key-block" autocomplete="off">
                  <label class="field"><span>Current passcode</span><input id="s-pw-cur" type="password" autocomplete="current-password"></label>
                  <label class="field"><span>New passcode (8+ characters)</span><input id="s-pw-new" type="password" autocomplete="new-password"></label>
                  <div class="field-actions"><button class="btn btn-ghost btn-sm" type="submit">Update passcode</button><span class="muted-note" id="s-pw-hint"></span></div>
                </form>`
          }
          <div class="data-row">
            <a class="btn btn-ghost btn-sm" href="/api/export.csv" download>${ICONS.download} Export CSV</a>
            <button class="btn btn-ghost btn-sm" data-action="signout">${ICONS.logout} Sign out</button>
          </div>
          <p class="card-sub small">Data lives in <code>data/firsthour.db</code> on the machine running the server. Forgot the passcode? Set <code>APP_PASSWORD</code> before starting and sign in with that, or delete the database file (this erases all tracking data).</p>
        </section>
      </div>`;
    void loadTraffic();
  }

  async function loadTraffic() {
    const el = $("#traffic-body");
    if (!el) return;
    try {
      const res = await api("/api/analytics?days=30");
      const a = res.analytics;
      if (!a) throw new Error("No data");
      const days = (a.byDay || []).slice().reverse().slice(-14);
      const max = Math.max(1, ...days.map((d) => Number(d.views) || 0));
      const bars = days
        .map(
          (d) =>
            `<div class="traffic-bar" title="${esc(d.day)}: ${d.views} views, ${d.uniques} visitors"><span style="height:${Math.max(4, Math.round(((Number(d.views) || 0) / max) * 100))}%"></span><small>${esc(String(d.day).slice(8, 10))}</small></div>`,
        )
        .join("");
      el.innerHTML = `
        <div class="traffic-kpis">
          <div><b>${a.today.views}</b><span>views today · ${a.today.uniques} visitors</span></div>
          <div><b>${a.range.views}</b><span>views in ${a.days} days · ${a.range.uniques} visitors</span></div>
          <div><b>${a.total.views}</b><span>views all time · ${a.total.bots} bot hits skipped</span></div>
        </div>
        ${days.length ? `<div class="traffic-chart" aria-label="Views per day">${bars}</div>` : `<p class="card-sub">No visits recorded yet. Open the public page to see counts here.</p>`}
        <div class="traffic-lists">
          <div><h3>Top pages</h3>${(a.topPages || []).length ? `<ul>${a.topPages.slice(0, 8).map((p) => `<li><span>${esc(p.path)}</span><b>${p.views}</b></li>`).join("")}</ul>` : `<p class="card-sub">No page views in this period.</p>`}</div>
          <div><h3>Top referrers</h3>${(a.topReferrers || []).length ? `<ul>${a.topReferrers.slice(0, 8).map((r) => `<li><span>${esc(r.host)}</span><b>${r.views}</b></li>`).join("")}</ul>` : `<p class="card-sub">No referrers yet.</p>`}</div>
        </div>
        <p class="card-sub small">Counted on the server in your own database. Search bots, curl and uptime checks are counted separately and left out of these numbers. No cookies and no raw IP addresses are stored.</p>`;
    } catch (e) {
      el.innerHTML = `<p class="card-sub">Could not load traffic: ${esc(e.message || "error")}</p>`;
    }
  }

  function setHint(sel, msg, cls) {
    const el = $(sel);
    if (!el) return;
    el.textContent = msg || "";
    el.className = "muted-note" + (cls ? " " + cls : "");
    if (msg) {
      setTimeout(() => {
        if (el.textContent === msg) el.textContent = "";
      }, 5000);
    }
  }

  async function saveScannerSettings() {
    const pollEl = $("#s-poll");
    const pollMinutes = Number(pollEl ? pollEl.value : 15);
    const enabledSources = $$("[data-source-toggle]").filter((el) => el.checked).map((el) => el.value);
    if (!enabledSources.length) {
      setHint("#s-scan-hint", "Keep at least one source switched on.", "err");
      return;
    }
    try {
      const res = await api("/api/settings", { method: "POST", body: JSON.stringify({ pollMinutes, enabledSources }) });
      state.settings = res.settings;
      state.status = res.status;
      renderScanCard();
      renderNav();
      if (res.status.nextRunAt) setHint("#s-scan-hint", `Saved. Next scan in ${fmtCountdown(Math.max(0, Date.parse(res.status.nextRunAt) - nowMs()))}.`, "ok");
      else setHint("#s-scan-hint", "Saved. It applies after the current scan.", "ok");
    } catch (e) {
      setHint("#s-scan-hint", e.message || "Could not save.", "err");
    }
  }

  async function saveKeys(clear) {
    const body = {};
    if (clear) {
      body.adzunaAppId = "";
      body.adzunaAppKey = "";
      body.jsearchKey = "";
      body.serperKey = "";
    } else {
      body.adzunaAppId = ($("#s-adzuna-id") || {}).value || "";
      const ak = (($("#s-adzuna-key") || {}).value || "").trim();
      if (ak) body.adzunaAppKey = ak;
      const jk = (($("#s-jsearch-key") || {}).value || "").trim();
      if (jk) body.jsearchKey = jk;
      const sk = (($("#s-serper-key") || {}).value || "").trim();
      if (sk) body.serperKey = sk;
    }
    try {
      const res = await api("/api/settings", { method: "POST", body: JSON.stringify(body) });
      state.settings = res.settings;
      state.status = res.status;
      renderAll();
      showToast(clear ? "Saved keys removed." : "Keys saved. They are used on the next scan.");
    } catch (e) {
      setHint("#s-keys-hint", e.message || "Could not save.", "err");
    }
  }

  /* ============================== view switch ============================== */
  function renderView() {
    if (state.view === "pipeline") renderPipeline();
    else if (state.view === "settings") renderSettings();
    else if (state.view === "targets") renderTargets();
    else renderInbox();
  }

  function renderAll() {
    renderNav();
    renderScanCard();
    renderView();
    renderDrawer();
  }

  /* ============================== job actions ============================== */
  async function patchJob(id, patch, opts = {}) {
    const rerender = opts.rerender !== false;
    try {
      const res = await api(`/api/jobs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
      if (res && res.job) {
        state.jobs = state.jobs.map((j) =>
          j.id === id ? Object.assign({}, res.job, j._note ? { _note: j._note } : {}) : j,
        );
      }
      state.freshSig = freshSignature();
      if (rerender) renderAll();
      else {
        renderNav();
        renderScanCard();
      }
      return res ? res.job : null;
    } catch (e) {
      showToast(e.message || "Could not save");
      return null;
    }
  }

  async function applyToJob(id) {
    const job = state.jobs.find((j) => j.id === id);
    if (!job) return;
    window.open(job.url, "_blank", "noopener,noreferrer");
    if (job.status === "applied") {
      showToast("Opening the application page…");
      return;
    }
    const prev = job.status === "hidden" ? "new" : job.status;
    const updated = await patchJob(id, { status: "applied" });
    if (updated) {
      showToast("Marked as applied. Go get it.", "Undo", async () => {
        await patchJob(id, { status: prev });
        showToast("Moved back.");
      });
    }
  }

  async function toggleSave(id) {
    const job = state.jobs.find((j) => j.id === id);
    if (!job) return;
    const next = job.status === "saved" ? "new" : "saved";
    const updated = await patchJob(id, { status: next });
    if (updated) showToast(next === "saved" ? "Shortlisted. Find it in your pipeline." : "Moved back to the inbox.");
  }

  async function hideJob(id) {
    const job = state.jobs.find((j) => j.id === id);
    if (!job) return;
    const prev = job.status === "hidden" ? "new" : job.status;
    if (state.selectedId === id) state.selectedId = null;
    const updated = await patchJob(id, { status: "hidden" });
    if (updated) {
      showToast("Job hidden.", "Undo", async () => {
        await patchJob(id, { status: prev });
      });
    }
  }

  async function triggerRefresh() {
    if (state.status && state.status.scanning) {
      showToast("A scan is already running. Give it a moment.");
      return;
    }
    try {
      const res = await api("/api/refresh", { method: "POST" });
      state.status = res.status;
      state.offset = (res.now || Date.now()) - Date.now();
      renderScanCard();
      if (!res.started) showToast("A scan is already running. Give it a moment.");
      else showToast("Scan started. New roles show up in about a minute.");
      if (!isEditing() && (state.view === "inbox" || state.view === "fresh" || state.view === "pipeline")) renderView();
    } catch (e) {
      showToast(e.message || "Could not start a scan.");
    }
  }

  /* ============================== drawer ============================== */
  async function loadNote(id) {
    try {
      const res = await api(`/api/jobs/${encodeURIComponent(id)}/note`);
      const job = state.jobs.find((j) => j.id === id);
      if (job) job._note = res.note;
      const pre = $("#intro-note");
      if (pre && state.selectedId === id) pre.textContent = res.note;
    } catch {}
  }

  async function openDrawer(id) {
    const job = state.jobs.find((j) => j.id === id);
    if (!job) return;
    state.selectedId = id;
    renderDrawer();
    if (!job._note) loadNote(id);
    if (!job.viewed_at) {
      try {
        const res = await api(`/api/jobs/${encodeURIComponent(id)}/viewed`, { method: "POST" });
        if (res && res.job) {
          state.jobs = state.jobs.map((j) =>
            j.id === id ? Object.assign({}, res.job, j._note ? { _note: j._note } : {}) : j,
          );
          renderNav();
          if (state.view === "pipeline") renderView();
          else {
            renderJobList();
            refreshKpis();
          }
        }
      } catch {}
    }
  }

  function closeDrawer() {
    state.selectedId = null;
    renderDrawer();
  }

  function renderDrawer() {
    const root = $("#drawer-root");
    if (!root) return;
    const job = state.selectedId ? state.jobs.find((j) => j.id === state.selectedId) : null;
    if (!job) {
      root.innerHTML = "";
      document.body.classList.remove("drawer-open");
      return;
    }
    document.body.classList.add("drawer-open");

    const drawerEl = root.querySelector(".drawer");
    const same = drawerEl && drawerEl.dataset.id === job.id;
    const draft = {
      notes: same && $("#d-notes") ? $("#d-notes").value : job.notes || "",
      next: same && $("#d-next") ? $("#d-next").value : job.next_step || "",
      nextAt: same && $("#d-next-at") ? $("#d-next-at").value : (job.next_step_at || "").slice(0, 10),
      contact: same && $("#d-contact") ? $("#d-contact").value : job.contact || "",
    };

    const tags = job.tags || [];
    const fi = freshInfo(job);
    const freshOn = fi.fresh && ["new", "saved"].includes(job.status);
    const stages = ["new", "saved", "applied", "interview", "offer", "rejected"];
    const metaRows = [
      ["Posted", job.posted_at ? `${rel(job.posted_at)}${job.posted_label ? ` (${job.posted_label})` : ""}` : job.posted_label || (job.fresh_at ? "In the last hour" : job.listed_date ? fmtShortDate(job.listed_date) : "—")],
      ["First found", `${rel(job.first_seen_at)} · ${new Date(Date.parse(job.first_seen_at)).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`],
      ["Source", sourceLabel(job.source)],
      ["Work type", job.work_type || "Not stated"],
      ["Applicants", job.applicants || "Not shown"],
      ["Salary", job.salary || "Not listed"],
      ["Location", job.location || "Not stated"],
      ["Match score", `${job.score}/100`],
    ];

    root.innerHTML = `
      <div class="drawer-overlay" data-action="close-drawer"></div>
      <aside class="drawer" data-id="${esc(job.id)}" role="dialog" aria-modal="true" aria-label="Job details">
        <header class="drawer-head">
          <div class="drawer-head-top">
            <div class="eyebrow">${esc(sourceLabel(job.source))} · Match ${Number(job.score) || 0}/100</div>
            <button class="icon-btn" data-action="close-drawer" aria-label="Close details">${ICONS.x}</button>
          </div>
          <h2 class="drawer-title">${esc(job.title)}</h2>
          <div class="drawer-co">${esc(job.company)} · ${esc(job.location || "Location not stated")}</div>
          <div class="drawer-badges">
            ${freshOn ? `<span class="fresh-badge"><span class="fresh-dot"></span>APPLY NOW · <span data-drawer-fresh="${esc(job.id)}">${fmtLeft(fi.leftMs)} left</span></span>` : ""}
            ${tags.map((t) => `<span class="tag ${LOC_TAGS.includes(t) ? "tag-loc" : "tag-role"}">${esc(t)}</span>`).join("")}
            <span class="tag tag-src">${esc(job.applicants || postedHTML(job).replace(/<[^>]+>/g, ""))}</span>
          </div>
        </header>
        <div class="drawer-body">
          ${freshOn ? `<div class="fresh-callout"><strong>Apply now.</strong> This role was first found inside its 1-hour window. <span data-drawer-fresh="${esc(job.id)}">${fmtLeft(fi.leftMs)} left</span>.</div>` : ""}
          ${!freshOn && job.posted_at && nowMs() - Date.parse(job.posted_at) > 7 * DAY ? `<div class="fresh-callout old"><strong>Older listing.</strong> Posted ${esc(rel(job.posted_at))}. Confirm on the job page that it is still open before you spend time on it.</div>` : ""}

          <div class="apply-row">
            <button class="btn btn-primary btn-lg" data-action="apply" data-id="${esc(job.id)}">Apply on ${esc(sourceLabel(job.source))} ${ICONS.arrow}</button>
            ${job.applied_at ? `<span class="applied-note">Applied <span data-rel="${esc(job.applied_at)}">${esc(rel(job.applied_at))}</span></span>` : ""}
          </div>

          <section class="dsec">
            <div class="dsec-title">Track this job</div>
            <div class="stage-row" role="group" aria-label="Application stage">
              ${stages.map((st) => `<button class="stage-btn st-${st} ${job.status === st ? "active" : ""}" data-action="set-status" data-id="${esc(job.id)}" data-status="${st}">${STATUS_LABELS[st]}</button>`).join("")}
            </div>
            <div class="field-grid">
              <label class="field"><span>Next step</span><input id="d-next" type="text" placeholder="e.g. Follow up with the founder on LinkedIn" value="${esc(draft.next)}" maxlength="300"></label>
              <label class="field"><span>Next step date</span><input id="d-next-at" type="date" value="${esc(draft.nextAt)}"></label>
              <label class="field"><span>Contact / referral</span><input id="d-contact" type="text" placeholder="Recruiter, founder, referral…" value="${esc(draft.contact)}" maxlength="300"></label>
            </div>
            <label class="field"><span>Notes</span><textarea id="d-notes" rows="3" placeholder="Who you spoke to, what they said, follow-up details…">${esc(draft.notes)}</textarea></label>
            <div class="field-actions">
              <button class="btn btn-ghost btn-sm" data-action="save-details" data-id="${esc(job.id)}">Save details</button>
              <span class="muted-note" id="d-saved-hint"></span>
            </div>
          </section>

          <section class="dsec">
            <div class="dsec-title">Intro note <span class="dsec-sub">written from your resume — edit after pasting</span></div>
            <pre class="note-box" id="intro-note">${esc(job._note || "Writing a tailored note from your resume…")}</pre>
            <div class="field-actions">
              <button class="btn btn-ghost btn-sm" data-action="copy-note" data-id="${esc(job.id)}">${ICONS.copy} Copy intro note</button>
              <span class="muted-note">Paste it into the application form, LinkedIn message or email.</span>
            </div>
          </section>

          <section class="dsec">
            <div class="dsec-title">Why it matched</div>
            <ul class="reasons">${(job.reasons || []).map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
            <div class="meta-grid">
              ${metaRows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}
            </div>
          </section>

          <section class="dsec">
            <div class="dsec-title">Job description</div>
            <div class="desc">${esc(job.description || "No description was provided by the source. Open the job page to read the full role.")}</div>
          </section>
        </div>
      </aside>`;

    // Auto-save tracking fields when the user leaves a field.
    const saveSilently = () => saveDetails(job.id, { silent: true });
    ["d-notes", "d-next", "d-next-at", "d-contact"].forEach((fid) => {
      const el = $("#" + fid);
      if (el) el.addEventListener("change", saveSilently);
    });
  }

  async function saveDetails(id, opts = {}) {
    const val = (sel) => {
      const el = $(sel);
      return el ? el.value : null;
    };
    const patch = {};
    const notes = val("#d-notes");
    const next = val("#d-next");
    const nextAt = val("#d-next-at");
    const contact = val("#d-contact");
    if (notes !== null) patch.notes = notes;
    if (next !== null) patch.next_step = next;
    if (nextAt !== null) patch.next_step_at = nextAt || null;
    if (contact !== null) patch.contact = contact;
    const updated = await patchJob(id, patch, { rerender: false });
    if (updated && !opts.silent) {
      const hint = $("#d-saved-hint");
      if (hint) {
        hint.textContent = "Saved";
        hint.className = "muted-note ok";
        setTimeout(() => {
          if (hint.textContent === "Saved") hint.textContent = "";
        }, 2500);
      }
    }
  }

  async function copyNote(id) {
    let job = state.jobs.find((j) => j.id === id);
    if (!job) return;
    if (!job._note) {
      await loadNote(id);
      job = state.jobs.find((j) => j.id === id);
    }
    const text = (job && job._note) || ($("#intro-note") || {}).textContent || "";
    try {
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
      else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      showToast("Intro note copied. Paste it into your application.");
    } catch {
      showToast("Could not copy automatically. Select the note text and copy it.");
    }
  }

  /* ============================== events ============================== */
  document.addEventListener("click", (e) => {
    const modeBtn = e.target.closest("[data-login-mode]");
    if (modeBtn) {
      setLoginMode(modeBtn.dataset.loginMode);
      return;
    }
    if (e.target.id === "login-switch") {
      setLoginMode(state.loginMode === "passcode" ? "signin" : "passcode");
      return;
    }
    const el = e.target.closest("[data-action]");
    if (!el) {
      const card = e.target.closest(".job-card");
      if (card && !e.target.closest("button,a,input,select,textarea")) openDrawer(card.dataset.id);
      return;
    }
    const a = el.dataset.action;
    const id = el.dataset.id;

    if (a === "nav") {
      state.view = el.dataset.view;
      state.selectedId = null;
      renderAll();
      if (state.view === "targets") void loadTargets();
      window.scrollTo(0, 0);
      return;
    }
    if (a === "chip") {
      if (el.dataset.chip === "loc") state.filters.loc = el.dataset.value;
      else if (el.dataset.chip === "window") {
        const v = el.dataset.value;
        state.filters.window = state.filters.window === v ? "all" : v;
      }
      renderView();
      return;
    }
    if (a === "target-chip") {
      state.targetFilters.bucket = el.dataset.value || "all";
      renderTargets();
      return;
    }
    if (a === "copy-cold") return void copyColdEmail(id);
    if (a === "clear-filters") {
      state.filters = { q: "", loc: "all", role: "all", source: "all", sort: state.filters.sort, window: "all" };
      renderView();
      return;
    }
    if (a === "refresh") return void triggerRefresh();
    if (a === "apply") return void applyToJob(id);
    if (a === "toggle-save") return void toggleSave(id);
    if (a === "hide") return void hideJob(id);
    if (a === "open") return void openDrawer(id);
    if (a === "close-drawer") return void closeDrawer();
    if (a === "copy-note") return void copyNote(id);
    if (a === "save-details") return void saveDetails(id, { silent: false });
    if (a === "set-status") {
      const status = el.dataset.status;
      patchJob(id, { status }).then(() => showToast(`Moved to ${STATUS_LABELS[status]}.`));
      return;
    }
    if (a === "save-scanner") return void saveScannerSettings();
    if (a === "save-keys") return void saveKeys(false);
    if (a === "clear-keys") return void saveKeys(true);
    if (a === "signout") return void signOut();
    if (a === "enable-notifs") {
      if ("Notification" in window) {
        Notification.requestPermission().then((p) => {
          renderView();
          showToast(p === "granted" ? "Browser alerts enabled." : "Browser alerts were not enabled.");
        });
      }
      return;
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "login-form") {
      e.preventDefault();
      const pwEl = $("#login-pw");
      const emailEl = $("#login-email");
      const errEl = $("#login-error");
      const btn = $("#login-submit");
      const mode = state.loginMode || "signin";
      const pw = pwEl.value;
      errEl.textContent = "";
      if (mode === "passcode") {
        if (pw.length < 8) {
          errEl.textContent = state.needsSetup ? "Use at least 8 characters for your passcode." : "Enter your passcode.";
          pwEl.focus();
          return;
        }
      } else {
        const email = (emailEl.value || "").trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
          errEl.textContent = "Enter a valid email address.";
          emailEl.focus();
          return;
        }
        if (!pw) {
          errEl.textContent = mode === "signup" ? "Use at least 8 characters for your password." : "Enter your password.";
          pwEl.focus();
          return;
        }
        if (mode === "signup" && pw.length < 8) {
          errEl.textContent = "Use at least 8 characters for your password.";
          pwEl.focus();
          return;
        }
      }
      btn.disabled = true;
      try {
        let endpoint;
        let payload;
        if (mode === "passcode") {
          endpoint = state.needsSetup ? "/api/auth/setup" : "/api/auth/login";
          payload = { password: pw };
        } else {
          endpoint = mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
          payload = { email: (emailEl.value || "").trim(), password: pw };
        }
        const res = await fetch(endpoint, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          errEl.textContent = data.error || "Something went wrong. Try again.";
          pwEl.select();
          return;
        }
        state.authed = true;
        state.needsSetup = false;
        state.account = data.account || (mode === "passcode" ? null : { email: (emailEl.value || "").trim().toLowerCase() });
        state.loginMode = null;
        pwEl.value = "";
        if (emailEl) emailEl.value = "";
        await enterApp();
      } catch {
        errEl.textContent = "Cannot reach the server. Is it running?";
      } finally {
        btn.disabled = false;
      }
      return;
    }
    if (e.target.id === "acct-pw-form") {
      e.preventDefault();
      const current = ($("#s-acct-cur") || {}).value || "";
      const next = ($("#s-acct-new") || {}).value || "";
      try {
        await api("/api/auth/account/password", { method: "POST", body: JSON.stringify({ current, next }) });
        if ($("#s-acct-cur")) $("#s-acct-cur").value = "";
        if ($("#s-acct-new")) $("#s-acct-new").value = "";
        setHint("#s-acct-hint", "Password updated.", "ok");
      } catch (err) {
        setHint("#s-acct-hint", err.message || "Could not update password.", "err");
      }
      return;
    }
    if (e.target.id === "pw-form") {
      e.preventDefault();
      const current = ($("#s-pw-cur") || {}).value || "";
      const next = ($("#s-pw-new") || {}).value || "";
      try {
        await api("/api/auth/password", { method: "POST", body: JSON.stringify({ current, next }) });
        if ($("#s-pw-cur")) $("#s-pw-cur").value = "";
        if ($("#s-pw-new")) $("#s-pw-new").value = "";
        setHint("#s-pw-hint", "Passcode updated.", "ok");
      } catch (err) {
        setHint("#s-pw-hint", err.message || "Could not update passcode.", "err");
      }
    }
  });

  document.addEventListener("input", (e) => {
    if (e.target.id === "search-input") {
      state.filters.q = e.target.value;
      renderJobList();
    }
    if (e.target.id === "target-search") {
      state.targetFilters.q = e.target.value;
      renderTargetList();
    }
  });

  document.addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-stage-select]");
    if (sel) {
      const id = sel.dataset.stageSelect;
      const status = sel.value;
      patchJob(id, { status }).then(() => showToast(`Moved to ${STATUS_LABELS[status]}.`));
      return;
    }
    const tSel = e.target.closest("[data-target-status]");
    if (tSel) {
      const id = tSel.dataset.targetStatus;
      try {
        const res = await api(`/api/targets/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status: tSel.value }) });
        if (res && res.target) state.targets = state.targets.map((t) => (t.id === id ? res.target : t));
        renderTargets();
        renderNav();
        showToast(`Marked ${tSel.options[tSel.selectedIndex].text.toLowerCase()}.`);
      } catch (err) {
        showToast(err.message || "Could not update the startup.");
      }
      return;
    }
    if (e.target.id === "target-status-filter") {
      state.targetFilters.status = e.target.value;
      renderTargetList();
      return;
    }
    if (e.target.id === "filter-role") {
      state.filters.role = e.target.value;
      renderJobList();
      return;
    }
    if (e.target.id === "filter-source") {
      state.filters.source = e.target.value;
      renderJobList();
      return;
    }
    if (e.target.id === "filter-sort") {
      state.filters.sort = e.target.value;
      renderJobList();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.selectedId) {
      closeDrawer();
      return;
    }
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(".job-body")) {
      e.preventDefault();
      openDrawer(e.target.dataset.id);
    }
  });

  /* pipeline drag & drop */
  document.addEventListener("dragstart", (e) => {
    const card = e.target.closest ? e.target.closest("[data-drag-id]") : null;
    if (!card) return;
    state.dragId = card.dataset.dragId;
    card.classList.add("dragging");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      try {
        e.dataTransfer.setData("text/plain", state.dragId);
      } catch {}
    }
  });
  document.addEventListener("dragend", (e) => {
    const card = e.target.closest ? e.target.closest("[data-drag-id]") : null;
    if (card) card.classList.remove("dragging");
    state.dragId = null;
    $$(".pipe-col.drag-over").forEach((c) => c.classList.remove("drag-over"));
  });
  document.addEventListener("dragover", (e) => {
    const col = e.target.closest ? e.target.closest("[data-drop-status]") : null;
    if (!col) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    $$(".pipe-col.drag-over").forEach((c) => {
      if (c !== col) c.classList.remove("drag-over");
    });
    col.classList.add("drag-over");
  });
  document.addEventListener("drop", async (e) => {
    const col = e.target.closest ? e.target.closest("[data-drop-status]") : null;
    if (!col) return;
    e.preventDefault();
    let id = state.dragId;
    if (!id && e.dataTransfer) {
      try {
        id = e.dataTransfer.getData("text/plain");
      } catch {}
    }
    col.classList.remove("drag-over");
    state.dragId = null;
    const status = col.dataset.dropStatus;
    if (!id) return;
    const job = state.jobs.find((j) => j.id === id);
    if (!job || job.status === status) return;
    await patchJob(id, { status });
    showToast(`Moved to ${STATUS_LABELS[status]}.`);
  });

  boot();
})();
