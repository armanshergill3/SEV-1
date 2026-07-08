/* Narrative: cast, career ladder, stage transitions, CEO calls, pay reviews. */

export const CAST = {
  alertbot: { name: "alertbot", color: "#fbbf24", role: "monitoring" },
  grace:    { name: "Grace", color: "#2dd4bf", role: "senior SRE · advisor" },
  auditor:  { name: "Adrian", color: "#94a3b8", role: "SOC 2 auditor" },
  priya:    { name: "Priya", color: "#a78bfa", role: "CEO" },
  marco:    { name: "Marco", color: "#38bdf8", role: "backend dev" },
  lena:     { name: "Lena", color: "#f472b6", role: "frontend dev" },
  sam:      { name: "Sam", color: "#34d399", role: "junior (your hire)" },
  investor: { name: "R. Voss", color: "#f87171", role: "lead investor" },
  support:  { name: "supportbot", color: "#5d7290", role: "customer tickets" },
  you:      { name: "you", color: "#e8f2fb", role: "DevOps" },
};

export const STAGES = [
  { key: "garage",  label: "GARAGE",    tagline: "3 people, 1 VPS, infinite optimism", salary: 72,  rank: "Founding Engineer (unpaid overtime)" },
  { key: "seed",    label: "SEED",      tagline: "$2.1M raised · 11 employees · you are 'the infra guy'", salary: 95,  rank: "DevOps Engineer" },
  { key: "seriesA", label: "SERIES A",  tagline: "$14M raised · 38 employees · k8s arrives, sleep leaves", salary: 128, rank: "Senior DevOps / SRE" },
  { key: "seriesB", label: "SERIES B",  tagline: "$60M raised · 120 employees · you finally get a hire", salary: 165, rank: "Staff Platform Engineer" },
  { key: "ipo",     label: "PRE-IPO",   tagline: "the S-1 is filed. nothing can go wrong tonight.", salary: 210, rank: "Principal Engineer" },
];

export const RANKS = ["Intern", "Junior", "Mid", "Senior", "Staff", "Principal", "Distinguished"];
export const rankForXp = (xp) => RANKS[Math.min(RANKS.length - 1, Math.floor(xp / 300))];

/* Improvement investments — pick one per funding round (Phoenix meta-layer).
 * Effects are read by main.js at level start. */
export const INVESTMENTS = [
  { key: "monitoring", label: "Better monitoring", desc: "Future incidents: the alert names the failing component precisely — diagnosis starts warm.", grace: "First Way: make work visible. You can't fix what you can't see." },
  { key: "staging", label: "Staging + deploy gates", desc: "Deploy-caused incidents announce themselves before they detonate — you get an early warning.", grace: "Second Way: shorten the feedback loop. Find it in staging, not in Priya's DMs." },
  { key: "runbooks", label: "Runbook culture", desc: "All remaining tribal knowledge gets documented — no more waiting on Marco mid-incident.", grace: "Third Way: turn one person's scar tissue into everyone's knowledge." },
];

/* Stage-transition events: pay review negotiation, narrative beat. */
export const STAGE_EVENTS = [
  {
    afterStage: 0,
    grace: "Garage lesson, First Way: the work you can't see — logs, certs, cron — is still work. It just invoices you at 3am.",
    title: "SEED ROUND CLOSED",
    body: "Priya signed the term sheet at 2am. $2.1M. The company is real now — and so is the infrastructure debt. She wants to talk about your comp.",
    quote: "You kept us alive on that one server. I'm bumping you to $95k. Don't argue — okay fine, argue.",
    choices: [
      { label: "\"Make it $105k and I'll pretend the garage months didn't happen.\"", trust: -4, salary: 105, reply: "Priya: ...fine. But if the site dies during the launch, I'm taking back the difference. (she won't)" },
      { label: "\"$95k is fair. Spend the rest on a staging server.\"", trust: +8, salary: 95, reply: "Priya: see, THIS is why I trust you with prod. Staging server approved." },
      { label: "\"Money's fine. I want 0.5% more equity.\"", trust: +3, salary: 95, equity: true, reply: "Priya: deal. If we IPO you'll regret not asking for 1%. If we die it's confetti." },
    ],
  },
  {
    afterStage: 1,
    grace: "Seed lesson, Second Way: every incident you had was a feedback loop that fired too late. Move the signal earlier — CI, alerts, budgets.",
    title: "SERIES A — $14M",
    body: "TechCrunch wrote about you (well, about Priya). Headcount triples. An architect Marco hired insists everything must move to Kubernetes immediately.",
    quote: "Board says we need 'enterprise-grade infrastructure'. I said we have you. They said 'that's one person'. Prove them wrong — Senior title, $128k.",
    choices: [
      { label: "\"Take the k8s migration slow — two services first, the rest after it's stable.\"", trust: +8, reply: "Priya: boring and correct. The architect is sulking. The architect is also wrong a lot." },
      { label: "\"Full migration in one quarter. I like pain.\"", trust: +2, chaos: true, reply: "Priya: the board loves you. I've pre-written your apology email for when it breaks." },
      { label: "\"$128k? Datadog costs more than me. $140k.\"", trust: -3, salary: 140, reply: "Priya: comparing yourself to Datadog is the most DevOps thing ever said. Fine. $140k." },
    ],
  },
  {
    afterStage: 2,
    grace: "Series A lesson, Third Way: you stopped being the person who fixes things and started being the person who makes fixing unnecessary. Keep going.",
    title: "SERIES B — $60M",
    body: "120 employees. SOC 2 auditors live in your calendar now. The board approved your first hire: Sam, a sharp junior who thinks 'the cloud' is always someone else's computer.",
    quote: "Staff Platform Engineer, $165k, and you get Sam. Teach them well — in six months I want you doing strategy, not 3am restarts.",
    choices: [
      { label: "\"Sam takes the easy pages first. I'll keep the 3am ones... for now.\"", trust: +6, reply: "Priya: a manager is born. A tired one, but born." },
      { label: "\"I want a real on-call rotation and comp time written into policy.\"", trust: +4, policy: true, reply: "Priya: HR fought it. I overruled HR. You owe me one uptime." },
      { label: "\"$180k. Recruiters message me daily and they spell Kubernetes correctly.\"", trust: -5, salary: 180, reply: "Priya: ...did you screenshot those? Fine, $180k. Tell the recruiters we have a 'vibrant culture'." },
    ],
  },
  {
    afterStage: 3,
    grace: "Last one. All Three Ways at once tonight: see the work, trust the feedback, and let the runbooks — not the adrenaline — carry you.",
    title: "S-1 FILED — IPO IN 6 WEEKS",
    body: "Bankers in the office. Everything is 'material risk' now. One bad outage before listing and the price drops with it. Priya looks like she hasn't slept since the garage.",
    quote: "Principal Engineer. $210k plus the equity we both pretend not to refresh on weekends. One more quarter of uptime. That's all I'm asking.",
    choices: [
      { label: "\"We freeze all non-critical deploys until listing day.\"", trust: +7, reply: "Priya: the devs will riot. I'll bring them snacks. Freeze approved." },
      { label: "\"No promises. But the runbooks are good now. Even Sam could handle it.\"", trust: +4, reply: "Priya: 'even Sam' — I'm telling Sam you said that." },
      { label: "\"If I pull this off, I want VP of Infrastructure after listing.\"", trust: 0, vp: true, reply: "Priya: pull it off and you can have my office. I'm never in it anyway." },
    ],
  },
];

/* Random flavor pings between incidents (ambient life) */
export const AMBIENT = [
  { from: "lena", text: "is it normal that the staging favicon is the prod favicon. asking for compliance reasons" },
  { from: "marco", text: "pushed a tiny refactor, 4 files, totally safe, don't even look at it" },
  { from: "support", text: "ticket #4412: customer asks if we are 'web scale'. closing as resolved." },
  { from: "priya", text: "investor asked what our 'AI strategy' is. I said 'the engineer uses it to write YAML'. He invested." },
  { from: "lena", text: "the new loading spinner is 40% rounder. metrics WILL improve" },
  { from: "marco", text: "TIL you can't drop a postgres index 'just to see what happens'. unrelated: anyone good at indexes?" },
  { from: "support", text: "ticket #4519: user reports site is 'too fast now, suspicious'. no action needed I think??" },
  { from: "priya", text: "remember: we're not 'a startup', we're 'a rocket ship'. rockets famously never explode." },
];

export const GRADE_LINES = {
  S: "Flawless. The kind of incident response people write conference talks about.",
  A: "Fast, clean, root-caused. Priya didn't even finish typing her panic message.",
  B: "Solid work. A little slow, a little messy — but prod is up and nobody cried.",
  C: "It's fixed, but the postmortem reads like a thriller. Tighten it up.",
  D: "The outage ended. Calling that 'response' is generous. Trust took a hit.",
};
