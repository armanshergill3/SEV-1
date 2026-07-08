/* DRILLS runtime — slim engine adapter over the same world/shell/commands. */
import { execLine } from "./shell.js";
import "./commands-core.js";
import "./commands-infra.js";
import "./tldr.js";
import { host, getNode, makePod } from "./world.js";
import { DRILL_TEMPLATES, rngTools } from "./drill-templates.js";
import { TLDR, DOMAINS } from "./tldr.js";
import * as UI from "./ui.js";

const REC_KEY = "sev1-drills-v1";
const MAIN_KEY = "sev1-save-v1";

function loadRec() {
  try { return JSON.parse(localStorage.getItem(REC_KEY)) || {}; } catch { return {}; }
}
function saveRec(r) { localStorage.setItem(REC_KEY, JSON.stringify(r)); }
const rec = Object.assign({ best: {}, streak: 0, lastDaily: "" }, loadRec());

const dateKey = () => new Date().toISOString().slice(0, 10);
const dailySeed = () => parseInt(dateKey().replace(/-/g, ""), 10);
const dailyTemplate = () => DRILL_TEMPLATES[dailySeed() % DRILL_TEMPLATES.length];

/* ---------------- runtime ---------------- */
const game = {
  world: null, L: null, tpl: null, seed: 0, isDaily: false,
  goalsDone: [], levelFlags: {}, elapsed: 0, hintsUsed: 0, cmdCount: 0,
  completed: false, started: false, tickTimer: null, def: { stage: 0 },

  term(text, cls) { UI.termWrite(text, cls); },
  clearTerm() { UI.clearTerm(); },
  openEditor(t, c, s) { UI.openEditor(t, c, s); },
  prompt() {
    if (!this.world) return "$";
    const h = host(this.world);
    const cwd = h.cwd === `/home/${h.user}` ? "~" : h.cwd;
    return `${h.user}@${h.name}:${cwd}$`;
  },
  run(line) {
    const r = execLine(this, this.world, line);
    r.lines.forEach((l) => UI.termWrite(l.text, l.cls));
    return r.code;
  },
  setFlag(n) { this.levelFlags[n] = true; this.checkGoals(); },
  flag(n) { return !!this.levelFlags[n]; },
  saveExtra() { return {}; },
  save() {},
  recklessAction(d) { UI.termWrite("   ⚠ risky: " + d, "t-warn"); },
  giveHint() {
    const hints = this.L?.hints || [];
    if (this.hintsUsed >= hints.length) { UI.termWrite("(no more hints)", "t-dim"); return; }
    UI.termWrite("HINT (+25% time penalty): " + hints[this.hintsUsed], "t-hl");
    this.hintsUsed++;
  },

  hook(name, ...args) {
    const fn = this.L?.hooks?.[name];
    if (fn) return fn.call(this.L.hooks, ...args, this.world, this);
    return undefined;
  },
  tryStartService(n, s) { const r = this.hook("tryStartService", n, s); return r === undefined ? true : r; },
  tryStartContainer(c) { const r = this.hook("tryStartContainer", c); return r === undefined ? true : r; },
  composeUp(content) {
    const r = this.hook("composeUp", content);
    if (r) return r;
    const lines = [];
    for (const c of host(this.world).docker?.containers || []) {
      const ok = this.tryStartContainer(c);
      if (ok === true) { c.running = true; lines.push({ text: `✔ Container ${c.name}  Started`, cls: "t-ok" }); }
      else { c.running = false; c.restarts++; lines.push({ text: `✘ Container ${c.name}  ${ok}`, cls: "t-err" }); }
    }
    this.onMutation("compose-up", "");
    return { code: 0, lines };
  },
  certbotRun(a) { return this.hook("certbotRun", a) || { code: 0, lines: [{ text: "No renewals were attempted.", cls: "t-dim" }] }; },
  kubeApply(c, p) { return this.hook("kubeApply", c, p) || { code: 0, lines: [{ text: "configured (no-op)", cls: "t-dim" }] }; },
  rolloutRestart(n) { return this.hook("rolloutRestart", n) || { code: 0, lines: [{ text: `deployment.apps/${n} restarted`, cls: "t-ok" }] }; },
  rolloutUndo(n) { return this.hook("rolloutUndo", n) || { code: 0, lines: [{ text: `deployment.apps/${n} rolled back`, cls: "t-ok" }] }; },
  respawnPod(p) { return makePod(p.name + "x", { ns: p.ns, deployment: p.deployment, image: p.image, env: p.env, logs: p.logs, status: p.status, ready: p.ready, events: p.events }); },
  ciRerun() { return this.hook("ciRerun") || { code: 1, lines: [{ text: "no workflow", cls: "t-err" }] }; },
  playbookRun(c, a) { return this.hook("playbookRun", c, a) || { code: 0, lines: [{ text: "PLAY RECAP ok=0", cls: "t-dim" }] }; },
  route53Change(a) { return this.hook("route53Change", a) || { code: 254, lines: [{ text: "no zone here", cls: "t-err" }] }; },
  asgUpdate(a) { return this.hook("asgUpdate", a) || { code: 254, lines: [{ text: "no ASG here", cls: "t-err" }] }; },
  awsExtra(a) { return this.hook("awsExtra", a) || null; },
  sqlQuery(q) { return this.hook("sqlQuery", q) || { code: 0, lines: [{ text: "(0 rows)", cls: "t-dim" }] }; },
  nginxTest() { return this.hook("nginxTest") || { code: 0, lines: [{ text: "test is successful", cls: "t-ok" }] }; },
  tfPlan() { return this.hook("tfPlan") || { code: 0, lines: [{ text: "No changes.", cls: "t-ok" }] }; },
  tfApply() { return this.hook("tfApply") || { code: 0, lines: [{ text: "Apply complete!", cls: "t-ok" }] }; },
  tfValidate() { return this.hook("tfValidate") || { code: 0, lines: [{ text: "valid", cls: "t-ok" }] }; },
  httpRequest(u) { return this.hook("httpRequest", u) || { code: 200, body: "ok" }; },
  netResolve(target) {
    target = (target || "").replace(/^\w+@/, "");
    if (target === "localhost" || target === "127.0.0.1") return { resolves: true, reachable: true, ip: "127.0.0.1" };
    const h = Object.values(this.world.hosts).find((x) => x.name === target || x.ip === target);
    if (h) return { resolves: true, reachable: h.reachable, ip: h.ip };
    const d = this.world.dns[target.replace(/^https?:\/\//, "").split("/")[0]];
    if (d) return { resolves: true, reachable: true, ip: d.A || "203.0.113.10" };
    return { resolves: false };
  },
  portOpen(target, port) {
    const h = Object.values(this.world.hosts).find((x) => x.name === target || x.ip === target);
    return h ? h.ports.some((p) => p.port === port) : true;
  },
  onMutation(kind, detail) { this.hook("onMutation", kind, detail); this.checkGoals(); this.renderOps(); },

  afterCommand(line, code) {
    if (this.L?.after) { try { this.L.after(this, line, code); } catch { /* template hiccup */ } }
    this.checkGoals();
    this.renderOps();
  },

  checkGoals() {
    if (!this.L || this.completed) return;
    this.L.goals.forEach((g, i) => {
      if (this.goalsDone[i]) return;
      let ok = false;
      try { ok = !!g.check(this.world, this); } catch { ok = false; }
      if (ok) { this.goalsDone[i] = true; UI.termWrite(`  ✓ OBJECTIVE: ${g.text}`, "t-ok"); }
    });
    UI.renderObjectives(this.L.goals, this.goalsDone, `${this.tpl.id} · seed ${this.seed}`);
    if (this.goalsDone.every(Boolean) && !this.completed) {
      this.completed = true;
      setTimeout(() => this.finish(), 600);
    }
  },

  renderOps() {
    if (!this.L) return;
    try { UI.renderMap(this.L.comps(this.world)); } catch { /* render hiccup */ }
  },

  start(tplId, seed, isDaily = false) {
    clearInterval(this.tickTimer);
    this.tpl = DRILL_TEMPLATES.find((t) => t.id === tplId);
    if (!this.tpl) return;
    this.seed = seed;
    this.isDaily = isDaily;
    this.L = this.tpl.build(rngTools(seed));
    this.world = this.L.world;
    this.goalsDone = this.L.goals.map(() => false);
    this.levelFlags = {}; this.elapsed = 0; this.hintsUsed = 0; this.cmdCount = 0;
    this.completed = false; this.started = false;
    UI.clearTerm();
    UI.setPrompt(this.prompt());
    UI.renderObjectives(this.L.goals, this.goalsDone, `${this.tpl.id} · seed ${seed}`);
    this.renderOps();
    const box = UI.showModal(`
      <h2>${isDaily ? "☀ DAILY DRILL — " : ""}${this.tpl.title}</h2>
      <div class="m-sub">${this.tpl.domain.toUpperCase()} · DIFFICULTY ${"▮".repeat(this.tpl.diff)} · PAR ${Math.round(this.tpl.par / 60)} MIN · TEACHES: ${this.tpl.tags.join(" ")}</div>
      <p>${this.L.brief}</p>
      <div class="choices"><button id="go">▶ START THE CLOCK</button></div>`);
    box.querySelector("#go").onclick = () => {
      UI.hideModal();
      this.started = true;
      UI.termWrite("Drill started. `hint` if stuck (time penalty), `tldr <cmd>` is free.", "t-dim");
      UI.focusInput();
    };
    this.tickTimer = setInterval(() => {
      if (!this.started || this.completed) return;
      this.elapsed++;
      const mm = String(Math.floor(this.elapsed / 60)).padStart(2, "0");
      const ss = String(this.elapsed % 60).padStart(2, "0");
      UI.setBanner(true, `${this.tpl.title}`, `${mm}:${ss}`);
      if (this.elapsed % 2 === 0) this.renderOps();
    }, 1000);
  },

  finish() {
    clearInterval(this.tickTimer);
    UI.setBanner(false);
    const eff = Math.round(this.elapsed * (1 + 0.25 * this.hintsUsed));
    const par = this.tpl.par;
    const grade = eff <= par * 0.7 ? "S" : eff <= par ? "A" : eff <= par * 1.6 ? "B" : eff <= par * 2.6 ? "C" : "D";
    const prev = rec.best[this.tpl.id];
    const order = ["D", "C", "B", "A", "S"];
    if (!prev || order.indexOf(grade) > order.indexOf(prev.grade) || (grade === prev.grade && eff < prev.time)) {
      rec.best[this.tpl.id] = { grade, time: eff };
    }
    if (this.isDaily && rec.lastDaily !== dateKey()) {
      const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      rec.streak = rec.lastDaily === y ? rec.streak + 1 : 1;
      rec.lastDaily = dateKey();
    }
    saveRec(rec);
    renderHeader();
    renderList();
    const box = UI.showModal(`
      <h2>DRILL CLEAR</h2>
      <div class="grade ${grade}">${grade}</div>
      <p style="text-align:center">${Math.floor(this.elapsed / 60)}m ${this.elapsed % 60}s (par ${Math.round(par / 60)}m) · hints ${this.hintsUsed}${this.hintsUsed ? " (+25% each)" : ""}${this.isDaily ? ` · ☀ daily streak: ${rec.streak}` : ""}</p>
      <div class="choices">
        <button id="again">↻ REPLAY (same seed ${this.seed})</button>
        <button id="variant">⚄ NEW VARIANT (new seed)</button>
        <button id="pick">≡ ANOTHER DRILL</button>
      </div>`);
    box.querySelector("#again").onclick = () => { UI.hideModal(); this.start(this.tpl.id, this.seed, false); };
    box.querySelector("#variant").onclick = () => { UI.hideModal(); this.start(this.tpl.id, Math.floor(Math.random() * 1e9), false); };
    box.querySelector("#pick").onclick = () => { UI.hideModal(); UI.termWrite("\nPick the next drill from the left pane.", "t-dim"); };
  },
};

/* ---------------- list & header UI ---------------- */
function renderHeader() {
  document.getElementById("m-streak").textContent = rec.streak;
  document.getElementById("m-cleared").textContent = Object.keys(rec.best).length + "/" + DRILL_TEMPLATES.length;
}

function weakDomain() {
  try {
    const main = JSON.parse(localStorage.getItem(MAIN_KEY)) || {};
    const e = Object.entries(main.domErr || {}).sort((a, b) => b[1] - a[1])[0];
    return e ? e[0] : null;
  } catch { return null; }
}

function renderList(filter = "") {
  const list = document.getElementById("drill-list");
  const q = filter.toLowerCase();
  list.innerHTML = "";
  const byDomain = {};
  for (const t of DRILL_TEMPLATES) (byDomain[t.domain] ||= []).push(t);
  for (const [dom, tpls] of Object.entries(byDomain)) {
    const matching = tpls.filter((t) =>
      !q || (t.title + " " + t.domain + " " + t.tags.join(" ")).toLowerCase().includes(q));
    if (!matching.length) continue;
    const head = document.createElement("div");
    head.className = "drill-dom";
    head.textContent = "▸ " + dom.toUpperCase();
    list.appendChild(head);
    for (const t of matching) {
      const best = rec.best[t.id];
      const row = document.createElement("div");
      row.className = "drill-row";
      row.innerHTML = `<div class="dr-t">${t.title}</div>
        <div class="dr-m"><span class="dr-diff${t.diff}">${"▮".repeat(t.diff)}</span><span>${t.tags.join(" ")}</span><span class="dr-best">${best ? "best: " + best.grade : "unplayed"}</span></div>`;
      row.onclick = () => game.start(t.id, Math.floor(Math.random() * 1e9), false);
      list.appendChild(row);
    }
  }
  document.getElementById("drill-count").textContent = `${DRILL_TEMPLATES.length} TEMPLATES · ∞ VARIANTS`;
  const weak = weakDomain();
  const reco = document.getElementById("drill-reco");
  if (weak) {
    reco.classList.remove("hidden");
    reco.textContent = `⚒ from your campaign fumbles, practice: ${weak} (filter applied on click)`;
    reco.onclick = () => { document.getElementById("drill-filter").value = weak; renderList(weak); };
    reco.style.cursor = "pointer";
  }
}

/* ---------------- input wiring ---------------- */
const input = document.getElementById("term-input");
let histIdx = -1;
input.addEventListener("keydown", (e) => {
  if (UI.editorOpen()) return;
  if (!game.world) { if (e.key === "Enter") { input.value = ""; UI.termWrite("(pick a drill from the left pane first)", "t-dim"); } return; }
  const h = host(game.world);
  if (e.key === "Enter") {
    const line = input.value.trim();
    input.value = ""; histIdx = -1;
    if (!line) return;
    UI.termEcho(game.prompt(), line);
    if (!game.started) { UI.termWrite("(press START in the modal first)", "t-dim"); return; }
    h.history.push(line);
    game.cmdCount++;
    const r = execLine(game, game.world, line);
    r.lines.forEach((l) => UI.termWrite(l.text, l.cls));
    game.afterCommand(line, r.code);
    UI.setPrompt(game.prompt());
    UI.scrollTerm();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (!h.history.length) return;
    histIdx = histIdx < 0 ? h.history.length - 1 : Math.max(0, histIdx - 1);
    input.value = h.history[histIdx];
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    if (histIdx < 0) return;
    histIdx++;
    if (histIdx >= h.history.length) { histIdx = -1; input.value = ""; }
    else input.value = h.history[histIdx];
  }
});
document.getElementById("term-scroll").addEventListener("click", () => {
  if (!window.getSelection()?.toString()) UI.focusInput();
});

/* ---------------- boot ---------------- */
UI.bindEditor();
UI.bindManual(DOMAINS, TLDR, (cmdline) => { input.value = cmdline; input.focus(); });
document.getElementById("btn-daily").onclick = () => game.start(dailyTemplate().id, dailySeed(), true);
document.getElementById("drill-filter").addEventListener("input", (e) => renderList(e.target.value));
renderHeader();
renderList();

const params = new URLSearchParams(location.search);
if (params.get("d")) {
  game.start(params.get("d"), parseInt(params.get("s")) || Math.floor(Math.random() * 1e9), false);
} else {
  UI.termWrite("SEV-1 DRILLS — standalone practice scenarios on the same simulated infrastructure.", "t-info");
  UI.termWrite("Pick a drill on the left, or hit ☀ DAILY for today's shared-seed challenge.", "t-dim");
  UI.termWrite("Every drill is randomized per run; same seed = same drill (replays/dailies).", "t-dim");
}
