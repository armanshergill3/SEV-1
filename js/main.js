/* Game orchestrator: level lifecycle, ticking, scoring, career, persistence. */
import { execLine } from "./shell.js";
import "./commands-core.js";
import "./commands-infra.js";
import { host, getNode, makePod, pushAlert } from "./world.js";
import { LEVELS_A } from "./levels-a.js";
import { LEVELS_B } from "./levels-b.js";
import { BUILD_BY_ID } from "./levels-build.js";
import { STAGES, STAGE_EVENTS, GRADE_LINES, AMBIENT, INVESTMENTS, rankForXp } from "./story.js";
import * as UI from "./ui.js";
import { mentorAfterCommand, mentorTick, pairingStart, pairingAdvance } from "./mentor.js";
import { TLDR, DOMAINS, CMD_DOMAIN } from "./tldr.js";
import { COACH, TRIBAL, AUDIT, DEPLOY_LEVELS, VARIATIONS } from "./coach-data.js";
import { showDebriefModal, showStudyHub } from "./debrief.js";
import { renderTopology, statusLabel } from "./topology.js";
import { SND, soundEnabled, toggleSound } from "./audio.js";
import { menteeTick, menteeFinalePayoff, showGraceDeparture } from "./mentee.js";

/* incidents (1-21) + the campaign build tasks (102 seed, 101 series A, 105
 * series B), stable-sorted by stage so each build lands after that stage's
 * incidents. Build ids stay 101+ so grade/star keys never collide. */
const CAMPAIGN_BUILDS = [102, 101, 105].map((id) => BUILD_BY_ID[id]);
const LEVELS = [...LEVELS_A, ...LEVELS_B, ...CAMPAIGN_BUILDS]
  .map((l, i) => [l, i])
  .sort((a, b) => (a[0].stage - b[0].stage) || (a[1] - b[1]))
  .map(([l]) => l);
const SAVE_KEY = "sev1-save-v1";
const $ = (id) => document.getElementById(id);

const game = {
  /* career */
  unlocked: 0, xp: 0, trust: 70, salary: 72, grades: {},
  /* learning & phoenix meta */
  mastery: {}, domErr: {}, teachSeen: {}, pairedIntro: false,
  runbooks: {}, invested: {}, tribal: null, tribalUsed: false,
  starred: {}, transcript: [], samSkill: 0, menteeActive: false,
  modalUp() { return UI.modalOpen(); },
  /* level runtime */
  def: null, L: null, world: null, levelIdx: 0,
  goalsDone: [], levelFlags: {}, startedAt: 0, elapsed: 0, downSec: 0,
  cmdCount: 0, hintsUsed: 0, reckless: 0, firedMsgs: new Set(), completed: false,
  tickTimer: null, accepted: false,

  /* ---------- persistence ---------- */
  save() {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      unlocked: this.unlocked, xp: this.xp, trust: this.trust, salary: this.salary, grades: this.grades,
      mastery: this.mastery, domErr: this.domErr, teachSeen: this.teachSeen,
      pairedIntro: this.pairedIntro, runbooks: this.runbooks, invested: this.invested,
      starred: this.starred, samSkill: this.samSkill,
    }));
  },
  load() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (s) Object.assign(this, {
        unlocked: s.unlocked || 0, xp: s.xp || 0, trust: s.trust ?? 70, salary: s.salary || 72, grades: s.grades || {},
        mastery: s.mastery || {}, domErr: s.domErr || {}, teachSeen: s.teachSeen || {},
        pairedIntro: s.pairedIntro || false, runbooks: s.runbooks || {}, invested: s.invested || {},
        starred: s.starred || {}, samSkill: s.samSkill || 0,
      });
    } catch { /* fresh start */ }
    this.unlocked = Math.min(this.unlocked, LEVELS.length - 1);
  },
  saveExtra(name) { return this[name]; },

  /* ---------- marco-as-brent tribal gate ---------- */
  askMarco() {
    if (!this.tribal) {
      UI.chatMsg("marco", "what's up? nothing only-I-know in this one — Grace made me write the runbooks. character development.");
      return;
    }
    if (this.levelFlags._marcoAsked) {
      UI.chatMsg("marco", "(again:) " + this.tribal.a);
      return;
    }
    this.levelFlags._marcoAsked = true;
    this.tribalUsed = true;
    UI.chatSys("Marco is typing… (he is the only one who knows this — feel the bottleneck)");
    setTimeout(() => UI.chatMsg("marco", this.tribal.a), 14000);
  },

  /* ---------- terminal plumbing ---------- */
  term(text, cls) { UI.termWrite(text, cls); },
  clearTerm() { UI.clearTerm(); },
  openEditor(title, content, onSave) { UI.openEditor(title, content, onSave); },
  prompt() {
    const h = host(this.world);
    const cwd = h.cwd === `/home/${h.user}` ? "~" : h.cwd;
    return `${h.user}@${h.name}:${cwd}$`;
  },
  run(line) {
    const r = execLine(this, this.world, line);
    r.lines.forEach((l) => UI.termWrite(l.text, l.cls));
    return r.code;
  },

  /* ---------- flags & scoring helpers ---------- */
  setFlag(n) { this.levelFlags[n] = true; this.checkGoals(); },
  flag(n) { return !!this.levelFlags[n]; },
  recklessAction(desc) {
    this.reckless++;
    this.trust = Math.max(0, this.trust - 3);
    UI.chatSys("⚠ risky action logged for the postmortem: " + desc);
  },
  giveHint() {
    const hints = this.def.hints || [];
    if (this.hintsUsed >= hints.length) { UI.termWrite("(no more hints — you've got this)", "t-dim"); return; }
    UI.termWrite("HINT (-10 pts): " + hints[this.hintsUsed], "t-hl");
    this.hintsUsed++;
  },

  /* ---------- world hook dispatch (defaults + level overrides) ---------- */
  hook(name, ...args) {
    const fn = this.L.hooks?.[name];
    if (fn) return fn.call(this.L.hooks, ...args, this.world, this);
    return undefined;
  },
  tryStartService(name, s) { const r = this.hook("tryStartService", name, s); return r === undefined ? true : r; },
  tryStartContainer(c) { const r = this.hook("tryStartContainer", c); return r === undefined ? true : r; },
  composeUp(content) {
    const r = this.hook("composeUp", content);
    if (r) return r;
    const lines = [];
    for (const c of host(this.world).docker?.containers || []) {
      const ok = this.tryStartContainer(c);
      if (ok === true) { c.running = true; lines.push({ text: `✔ Container ${c.name}  Started`, cls: "t-ok" }); }
      else { c.running = false; lines.push({ text: `✘ Container ${c.name}  ${ok}`, cls: "t-err" }); }
    }
    this.onMutation("compose-up", "");
    return { code: 0, lines };
  },
  certbotRun(args) { return this.hook("certbotRun", args) || { code: 0, lines: [{ text: "No renewals were attempted (no certs due).", cls: "t-dim" }] }; },
  kubeApply(content, path) { return this.hook("kubeApply", content, path) || { code: 0, lines: [{ text: "resource configured (no-op for this level)", cls: "t-dim" }] }; },
  rolloutRestart(name) { return this.hook("rolloutRestart", name) || { code: 0, lines: [{ text: `deployment.apps/${name} restarted`, cls: "t-ok" }] }; },
  rolloutUndo(name) { return this.hook("rolloutUndo", name) || { code: 0, lines: [{ text: `deployment.apps/${name} rolled back`, cls: "t-ok" }] }; },
  respawnPod(p) {
    const r = this.hook("respawnPod", p);
    if (r) return r;
    return makePod(p.name.replace(/.{4}$/, Math.random().toString(36).slice(2, 6)), {
      ns: p.ns, deployment: p.deployment, image: p.image, env: p.env, logs: p.logs,
      status: p.status, ready: p.ready, restarts: 0, events: p.events,
    });
  },
  ciRerun() { return this.hook("ciRerun") || { code: 1, lines: [{ text: "no rerunnable workflow", cls: "t-err" }] }; },
  playbookRun(content, args) { return this.hook("playbookRun", content, args) || { code: 0, lines: [{ text: "PLAY RECAP: ok=0 (nothing to do)", cls: "t-dim" }] }; },
  route53Change(args) { return this.hook("route53Change", args) || { code: 254, lines: [{ text: "AccessDenied: not part of this incident", cls: "t-err" }] }; },
  asgUpdate(args) { return this.hook("asgUpdate", args) || { code: 254, lines: [{ text: "no ASG in this level", cls: "t-err" }] }; },
  awsExtra(args) { return this.hook("awsExtra", args) || null; },
  sqlQuery(q) { return this.hook("sqlQuery", q) || { code: 0, lines: [{ text: "(0 rows)", cls: "t-dim" }] }; },
  nginxTest() { return this.hook("nginxTest") || { code: 0, lines: [{ text: "nginx: configuration file test is successful", cls: "t-ok" }] }; },
  tfPlan() { return this.hook("tfPlan") || { code: 0, lines: [{ text: "No changes.", cls: "t-ok" }] }; },
  tfApply() { return this.hook("tfApply") || { code: 0, lines: [{ text: "Apply complete!", cls: "t-ok" }] }; },
  tfValidate() { return this.hook("tfValidate") || { code: 0, lines: [{ text: "Success! The configuration is valid.", cls: "t-ok" }] }; },

  httpRequest(url) { return this.hook("httpRequest", url) || { code: 200, body: "ok" }; },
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
    if (h) return h.ports.some((p) => p.port === port);
    return true;
  },

  onMutation(kind, detail) {
    this.hook("onMutation", kind, detail);
    this.checkGoals();
    this.renderOps();
  },

  /* ---------- post-command inspection (sets "investigated" flags) ---------- */
  afterCommand(line, code, errText = "") {
    const H = this.L.hooks || {};
    const w = this.world;
    /* mastery tracking + mentor */
    const toks = line.trim().split(/\s+/);
    const first = toks[0] === "sudo" ? toks[1] : toks[0];
    if (first && CMD_DOMAIN[first]) {
      if (code === 0) {
        this.mastery[first] = (this.mastery[first] || 0) + 1;
        if (this.mastery[first] === 1)
          UI.termWrite(`   ◈ command collected: ${first}  (${Object.keys(this.mastery).length}/${Object.keys(CMD_DOMAIN).length} in your runbook)`, "t-hl");
        this.save();
      } else {
        this.domErr[CMD_DOMAIN[first]] = (this.domErr[CMD_DOMAIN[first]] || 0) + 1;
      }
    }
    this.transcript.push({ cmd: line, code });
    mentorAfterCommand(this, line, code, errText);
    pairingAdvance(this, line);
    if (/journalctl|systemctl\s+status/.test(line)) H.journalSeen?.(this);
    if (/^\s*(sudo\s+)?openssl x509/.test(line)) this.setFlag("diagnosed");
    if (/git\s+(log|show|diff)/.test(line)) H.gitRead?.(this);
    if (/gh run view/.test(line)) H.ciSeen?.(this);
    if (/docker\s+(logs|inspect)/.test(line)) H.dockerSeen?.(this);
    if (/kubectl.*(logs|describe|get\s+events)/.test(line)) H.k8sSeen?.(this);
    if (/aws ce get-cost/.test(line)) H.costSeen?.(this, w);
    if (/aws route53 list-resource-record-sets/.test(line)) H.r53Listed?.(this);
    if (/(tail|cat|grep|head|less).*access\.log/.test(line)) H.logSeen?.(this);
    if (/journalctl -u (redis|api)|cat.*redis\.conf/.test(line)) H.redisSeen?.(this);
    if (/ansible\s.*-m\s+ping/.test(line)) H.pingSeen?.(this);
    const digM = line.match(/^\s*(?:sudo\s+)?(?:dig|nslookup)\s+(?:[-@]\S+\s+)*([a-z0-9.-]+)/i);
    if (digM) H.digSeen?.(this, digM[1], !!w.dns[digM[1]]);
    const pingM = line.match(/^\s*(?:sudo\s+)?ping\s+(?:-\S+\s+)*(\S+)/);
    if (pingM) { const res = this.netResolve(pingM[1]); H.netSeen?.(this, pingM[1], !!(res.resolves && res.reachable)); }
    const bashM = line.match(/^\s*(?:sudo\s+)?(?:bash|sh)\s+(\S+)/);
    if (bashM) {
      const n = getNode(host(w), bashM[1]);
      if (n) { H.scriptRan?.(n.content, w, this); if (code !== 0 || errText) H.scriptFail?.(this); }
    }
    this.checkGoals();
    this.renderOps();
  },

  /* ---------- goals / completion ---------- */
  checkGoals() {
    if (!this.L || this.completed) return;
    this.L.goals.forEach((g, i) => {
      if (this.goalsDone[i]) return;
      let ok = false;
      try { ok = !!g.check(this.world, this); } catch { ok = false; }
      if (ok) {
        this.goalsDone[i] = true;
        UI.termWrite(`  ✓ ${this.def.kind === "task" ? "STEP" : "OBJECTIVE"}: ${g.text}`, "t-ok");
        this.fireMsgs(`goal:${i}`);
        if (this.L.onPhase) { try { this.L.onPhase(i, this); } catch (e) { /* phase hiccup */ } }
      }
    });
    UI.renderObjectives(this.L.goals, this.goalsDone, `L${this.def.id} · ${this.def.domain.toUpperCase()}`);
    if (this.goalsDone.every(Boolean) && !this.completed) {
      this.completed = true;
      setTimeout(() => this.completeLevel(), 700);
    }
  },

  /* build-task fault injection: add objectives mid-level */
  injectGoals(arr) {
    for (const g of arr) { this.L.goals.push(g); this.goalsDone.push(false); }
    UI.renderObjectives(this.L.goals, this.goalsDone, `L${this.def.id} · ${this.def.domain.toUpperCase()}`);
    this.renderOps();
  },

  fireMsgs(trigger) {
    for (const m of this.L.msgs || []) {
      if (m.on === trigger && !this.firedMsgs.has(m)) {
        this.firedMsgs.add(m);
        setTimeout(() => UI.chatMsg(m.from, m.text), 500 + Math.random() * 900);
      }
    }
  },

  /* ---------- ticking ---------- */
  tick() {
    if (!this.accepted || this.completed || this.paused) return;
    this.elapsed++;
    const up = this.siteUp();
    if (!up) {
      this.downSec++;
      this.trust = Math.max(0, this.trust - 0.015);
      if (this.downSec >= 40 && !this.escalated) this.escalate();
    }
    /* timed messages / calls / chat actions */
    for (const m of this.L.msgs || []) {
      if (m.at != null && this.elapsed >= m.at && !this.firedMsgs.has(m)) {
        this.firedMsgs.add(m);
        UI.chatMsg(m.from, m.text);
      }
    }
    const call = this.L.call;
    if (call && this.elapsed >= call.at && !this.levelFlags["_called"] && !UI.modalOpen() && !UI.editorOpen()) {
      this.levelFlags["_called"] = true;
      this.showCall(call);
    }
    const ca = this.L.hooks?.chatAction;
    if (ca && this.elapsed >= ca.at && !this.levelFlags["_chatAction"]) {
      this.levelFlags["_chatAction"] = true;
      UI.chatAction(ca.label, () => { ca.effect(this.world, this); this.checkGoals(); });
    }
    mentorTick(this);
    menteeTick(this);
    /* monitoring series drift */
    for (const [name, arr] of Object.entries(this.L.series || {})) {
      const last = arr.at(-1) ?? 0;
      const drift = up ? last * 0.86 : last * (1 + Math.random() * 0.03);
      arr.push(Math.max(0, drift + (Math.random() - 0.5) * last * 0.05));
      if (arr.length > 60) arr.shift();
    }
    /* burn + banner + meters */
    const burn = up ? 0 : (this.def.stage + 1) * 80 * (this.escalated ? 2 : 1);
    const mm = String(Math.floor(this.downSec / 60)).padStart(2, "0");
    const ss = String(this.downSec % 60).padStart(2, "0");
    UI.setBanner(!up, `${this.def.sev} · ${this.def.title}`, `${mm}:${ss}`);
    const uptime = 100 * (1 - this.downSec / Math.max(60, this.elapsed));
    UI.setMeters({ trust: this.trust, burn, uptime, xp: this.xp, salary: this.salary, rank: rankForXp(this.xp) });
    if (this.elapsed % 2 === 0) { UI.drawMonitor(this.L.series || {}); this.renderOps(); }
  },

  siteUp() { try { return !!this.L.siteUp(this.world); } catch { return true; } },

  renderOps() {
    if (!this.L) return;
    try {
      const comps = this.L.comps(this.world);
      const down = !this.siteUp();
      const users = down ? Math.round(this.downSec * (this.def.stage + 1) * 40 + 50) : 0;
      renderTopology($("infra-map"), comps, { usersAffected: users, down });
      const st = statusLabel(down, this.escalated);
      const ss = $("site-status");
      if (ss) { ss.textContent = "PUBLIC: " + st.text; ss.style.color = st.color; }
    } catch (e) { /* level render hiccup */ }
    UI.renderAlerts(this.world.monitoring.alerts);
  },

  escalate() {
    if (this.escalated) return;
    this.escalated = true;
    if (/SEV-2/.test(this.def.sev)) this.def.sev = "SEV-1";
    UI.chatSys("⚠ ESCALATED — blast radius growing, this is now top priority");
    UI.shake(); SND.alert();
    setTimeout(() => UI.chatMsg("priya", "I'm joining the incident channel. The whole team is watching now. What do you need from me?"), 1200);
    setTimeout(() => UI.chatMsg("support", "support queue climbing fast — customers noticing. status page flipped to MAJOR OUTAGE."), 2600);
  },

  /* ---------- calls / modals ---------- */
  showCall(call) {
    const who = call.who === "investor" ? { name: "R. Voss", role: "LEAD INVESTOR", color: "#f87171" } : { name: "Priya", role: "CEO — INCOMING CALL", color: "#a78bfa" };
    const box = UI.showModal(`
      <div class="call-banner">
        <div class="call-avatar" style="background:${who.color}22;color:${who.color};border:1px solid ${who.color}">${who.name[0]}</div>
        <div><div class="c-name">${who.name}</div><div class="c-sub">● ${who.role} — CALL IN PROGRESS</div></div>
      </div>
      <p class="quote"></p>
      <div class="choices"></div>`);
    box.querySelector(".quote").textContent = "“" + call.text + "”";
    const wrap = box.querySelector(".choices");
    call.choices.forEach((c) => {
      const b = document.createElement("button");
      b.textContent = c.label;
      b.onclick = () => {
        this.trust = Math.max(0, Math.min(100, this.trust + c.trust));
        UI.hideModal();
        UI.chatSys(`📞 call ended (trust ${c.trust >= 0 ? "+" : ""}${c.trust}) — ${c.reply}`);
        UI.focusInput();
      };
      wrap.appendChild(b);
    });
  },

  /* ---------- level lifecycle ---------- */
  startLevel(idx) {
    clearInterval(this.tickTimer);
    this.levelIdx = idx;
    this.def = LEVELS[idx];
    this.L = this.def.build();
    this.world = this.L.world;
    if (this.L.hooks?.gitPush && this.world.git) {
      this.world.git.pushHook = (ctx) => this.L.hooks.gitPush.call(this.L.hooks, ctx, this.world, this);
    }

    /* coach lines + clean-path replay */
    const cd = COACH[this.def.id];
    if (cd) {
      this.L.goals.forEach((g, i) => { if (cd.goals[i]) g.coach = cd.goals[i]; });
      this.L.optimal = cd.path;
    }
    this.L.msgs = this.L.msgs || [];
    /* audit subplot */
    const audit = AUDIT[this.def.id];
    if (audit) this.L.msgs.push({ at: audit.at, from: "auditor", text: audit.text });
    /* marco-as-brent gate */
    this.tribalUsed = false;
    const tr = TRIBAL[this.def.id];
    this.tribal = tr && !this.runbooks[tr.key] && !this.invested.runbooks ? tr : null;
    if (tr && !this.tribal) {
      this.L.msgs.push({ at: 6, from: "grace", text: `Runbook on file covers ${tr.q}: "${tr.a}" No waiting on Marco — this is why we write things down.` });
    } else if (this.tribal) {
      this.L.msgs.push({ at: 9, from: "grace", text: `Heads-up: ${this.tribal.q} is tribal knowledge — only Marco has it. \`ask marco\` when you need it. (He types... slowly. Feel that dependency.)` });
    }
    /* investments pay off */
    if (this.invested.monitoring) {
      const downs = (() => { try { return this.L.comps(this.world).filter((c) => c.st === "down").map((c) => c.name).join(", "); } catch { return ""; } })();
      if (downs) this.L.msgs.push({ at: 5, from: "alertbot", text: `📍 enriched alert (your monitoring investment): failing components → ${downs}` });
    }
    if (this.invested.staging && DEPLOY_LEVELS.has(this.def.id)) {
      this.L.msgs.push({ at: 3, from: "alertbot", text: "⚠ deploy-gate (your staging investment): this incident correlates with a RECENT DEPLOY. Start at the release, not the infrastructure." });
    }

    this.goalsDone = this.L.goals.map(() => false);
    this.levelFlags = {}; this.firedMsgs = new Set();
    this.elapsed = 0; this.downSec = 0; this.cmdCount = 0; this.hintsUsed = 0; this.reckless = 0;
    this.completed = false; this.accepted = false; this.transcript = [];
    this.escalated = false; this.paused = false;
    this.menteeActive = this.def.stage >= 3 && this.def.kind !== "task";

    UI.clearChat();
    UI.clearTerm();
    UI.setPrompt(this.prompt());
    UI.setMeters({ trust: this.trust, xp: this.xp, salary: this.salary, rank: rankForXp(this.xp), uptime: 100, burn: 0, stageTag: `shipfa.st · ${STAGES[this.def.stage].label.toLowerCase()} · level ${this.levelIdx + 1}/${LEVELS.length}` });
    UI.renderObjectives(this.L.goals, this.goalsDone, `L${this.def.id} · ${this.def.domain.toUpperCase()}`);
    this.renderOps();
    UI.drawMonitor(this.L.series || {});

    const isTask = this.def.kind === "task";
    const box = UI.showModal(`
      <h2>${isTask ? "SPRINT TASK" : "LEVEL " + this.def.id} — ${this.def.title}</h2>
      <div class="m-sub">${STAGES[this.def.stage].label} · ${this.def.domain.toUpperCase()} · ${isTask ? "PROACTIVE BUILD" : this.def.sev} · PAR ${Math.round(this.def.par / 60)} MIN</div>
      <p>${this.def.brief}</p>
      ${isTask ? `<p style="color:var(--amber);font-size:11px">⚙ This is work you initiate — build it yourself. Something realistic may break mid-task; that's the job.</p>` : ""}
      <p style="color:var(--dim);font-size:11px">📚 ${this.def.real.label}</p>
      <div class="choices"><button id="accept-page">${isTask ? "⌨ START THE TASK" : "⏻ ACCEPT THE PAGE"}</button></div>`);
    box.querySelector("#accept-page").onclick = () => {
      if (this.accepted) return;
      UI.hideModal();
      this.accepted = true;
      UI.chatSys(`#incident-room created for: ${this.def.title}`);
      UI.termWrite(`Last login: ${new Date().toDateString()} from 10.0.0.2`, "t-dim");
      UI.termWrite("You are on call. `ask <question>` = Grace guides · `tldr <cmd>` = examples · MANUAL button = cheat sheet.", "t-dim");
      if (this.def.id === 1 && !this.pairedIntro) pairingStart(this);
      if (this.def.id === 21) menteeFinalePayoff(this);
      UI.focusInput();
    };
    this.tickTimer = setInterval(() => this.tick(), 1000);
  },

  completeLevel() {
    const par = this.def.par;
    const t = this.elapsed;
    UI.chatSys("✅ all objectives complete — incident resolved");
    const rc = this.def && this.L.rootCause;
    const stats = `
      <table>
        <tr><td>Time to resolve</td><td>${Math.floor(t / 60)}m ${t % 60}s (par ${Math.round(par / 60)}m)</td></tr>
        <tr><td>Downtime</td><td>${Math.floor(this.downSec / 60)}m ${this.downSec % 60}s</td></tr>
        <tr><td>Commands used</td><td>${this.cmdCount}</td></tr>
        <tr><td>Hints</td><td>${this.hintsUsed}</td></tr>
        <tr><td>Risky actions</td><td>${this.reckless}</td></tr>
      </table>`;
    const box = UI.showModal(`
      <h2>INCIDENT RESOLVED</h2>
      <div class="m-sub">LEVEL ${this.def.id} — POSTMORTEM</div>
      ${stats}
      <h3>ROOT CAUSE — pick the correct postmortem line:</h3>
      <p>${rc.q}</p>
      <div class="choices"></div>`);
    const wrap = box.querySelector(".choices");
    rc.options.forEach((opt, i) => {
      const b = document.createElement("button");
      b.textContent = opt;
      b.onclick = () => this.finishPostmortem(i === rc.correct, t);
      wrap.appendChild(b);
    });
  },

  finishPostmortem(quizRight, t) {
    let score = 100;
    if (t > this.def.par) score -= Math.min(30, ((t - this.def.par) / this.def.par) * 30);
    score -= this.hintsUsed * 10 + this.reckless * 8 + (quizRight ? 0 : 15);
    score -= Math.min(15, this.downSec / 60);
    const grade = score >= 93 ? "S" : score >= 82 ? "A" : score >= 68 ? "B" : score >= 50 ? "C" : "D";
    const xpGain = { S: 130, A: 105, B: 80, C: 60, D: 40 }[grade];
    this.xp += xpGain;
    this.trust = Math.min(100, this.trust + (grade === "S" || grade === "A" ? 6 : grade === "B" ? 3 : 0));
    this.grades[this.def.id] = grade;
    this.unlocked = Math.max(this.unlocked, this.levelIdx + 1);
    this.save();

    if (this.def.id === 1) this.pairedIntro = true;
    const escHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const pathHtml = (this.L.optimal || []).map(([c, why]) =>
      `<p style="margin:3px 0 7px"><span style="color:#e8f2fb">$ ${escHtml(c)}</span><br><span style="color:var(--dim);font-size:11px">— ${escHtml(why)}</span></p>`).join("");
    const runbookBtn = this.tribalUsed && this.tribal
      ? `<button id="runbook">📓 WRITE THE RUNBOOK — document "${this.tribal.q}" so you never wait on Marco for it again</button>` : "";
    const box = UI.showModal(`
      <h2>PERFORMANCE REVIEW</h2>
      <div class="grade ${grade}">${grade}</div>
      <p style="text-align:center">${GRADE_LINES[grade]} ${quizRight ? "Root cause: correct." : "Root cause: missed — reread the postmortem."}</p>
      <p style="text-align:center;color:var(--cyan)">+${xpGain} XP · rank: ${rankForXp(this.xp)}</p>
      ${pathHtml ? `<h3>A SENIOR'S PATH (compare with yours)</h3>${pathHtml}` : ""}
      <p style="font-size:11px;color:var(--dim)">📚 This level was based on a real incident pattern: ${this.def.real.label}<br><a href="${this.def.real.url}" target="_blank" rel="noopener">read the real-world source ↗</a></p>
      <div class="choices">${runbookBtn}<button id="debrief">📋 FULL DEBRIEF — every command explained + similar scenarios</button><button id="star">${this.starred[this.def.id] ? "★ STARRED (saved to Study hub)" : "☆ STAR THIS LEVEL for future study"}</button><button id="cont">CONTINUE →</button></div>`);
    const debriefRec = this.debriefRecord(grade);
    box.querySelector("#debrief").onclick = () => showDebriefModal(debriefRec, { onClose: () => this.finishPostmortem(quizRight, t) });
    const starBtn = box.querySelector("#star");
    starBtn.onclick = () => {
      if (this.starred[this.def.id]) { delete this.starred[this.def.id]; starBtn.textContent = "☆ STAR THIS LEVEL for future study"; }
      else { this.starred[this.def.id] = this.starRecord(grade); starBtn.textContent = "★ STARRED (saved to Study hub)"; }
      this.save();
    };
    const rb = box.querySelector("#runbook");
    if (rb) rb.onclick = () => {
      this.runbooks[this.tribal.key] = true;
      this.save();
      rb.textContent = "📓 runbook written — future incidents in this domain skip the Marco-wait (Third Way!)";
      rb.disabled = true;
    };
    box.querySelector("#cont").onclick = () => {
      UI.hideModal();
      this.save();
      if (Math.random() < 0.5) { const a = AMBIENT[Math.floor(Math.random() * AMBIENT.length)]; UI.chatMsg(a.from, a.text); }
      this.advance();
    };
  },

  debriefRecord(grade) {
    return {
      def: { id: this.def.id, title: this.def.title, domain: this.def.domain, sev: this.def.sev, real: this.def.real },
      transcript: this.transcript.slice(),
      optimal: this.L.optimal || (COACH[this.def.id] && COACH[this.def.id].path) || [],
      variations: this.def.variations || VARIATIONS[this.def.id] || [],
      grade,
    };
  },
  starRecord(grade) {
    const r = this.debriefRecord(grade);
    return { title: this.def.title, domain: this.def.domain, real: this.def.real, grade, transcript: r.transcript };
  },
  reopenDebrief(id) {
    const s = this.starred[id];
    if (!s) return;
    showDebriefModal({
      def: { id: Number(id), title: s.title, domain: s.domain, real: s.real },
      transcript: s.transcript || [],
      optimal: (COACH[id] && COACH[id].path) || [],
      variations: VARIATIONS[id] || [],
      grade: s.grade,
    }, { onClose: () => this.showStudy() });
  },
  showStudy() {
    showStudyHub(this.starred, { onReopen: (id) => this.reopenDebrief(id), onClose: () => UI.focusInput() });
  },

  advance() {
    const next = this.levelIdx + 1;
    if (next >= LEVELS.length) return this.victory();
    const curStage = this.def.stage, nextStage = LEVELS[next].stage;
    if (nextStage > curStage) {
      const ev = STAGE_EVENTS.find((e) => e.afterStage === curStage);
      // crossing Series A → Series B: Grace departs, then the pay review
      if (curStage === 2) {
        return showGraceDeparture(() => (ev ? this.showStageEvent(ev, next) : this.startLevel(next)));
      }
      if (ev) return this.showStageEvent(ev, next);
    }
    this.startLevel(next);
  },

  showStageEvent(ev, nextIdx) {
    const box = UI.showModal(`
      <h2>${ev.title}</h2>
      <div class="m-sub">COMPANY MILESTONE — PAY REVIEW</div>
      <p>${ev.body}</p>
      <p class="quote">Priya: “${ev.quote}”</p>
      ${ev.grace ? `<p class="quote" style="border-color:#2dd4bf;color:#2dd4bf">Grace: “${ev.grace}”</p>` : ""}
      <div class="choices"></div>`);
    const wrap = box.querySelector(".choices");
    const baseSalary = STAGES[LEVELS[nextIdx].stage].salary;
    ev.choices.forEach((c) => {
      const b = document.createElement("button");
      b.textContent = c.label;
      b.onclick = () => {
        this.salary = c.salary || baseSalary;
        this.trust = Math.max(0, Math.min(100, this.trust + c.trust));
        this.save();
        UI.chatSys(c.reply);
        this.showInvestment(nextIdx);
      };
      wrap.appendChild(b);
    });
  },

  /* Phoenix meta: pick one improvement investment per funding round */
  showInvestment(nextIdx) {
    const available = INVESTMENTS.filter((inv) => !this.invested[inv.key]);
    if (!available.length) { UI.hideModal(); this.startLevel(nextIdx); return; }
    const box = UI.showModal(`
      <h2>INVEST THE NEW MONEY</h2>
      <div class="m-sub">PICK ONE IMPROVEMENT — IT VISIBLY CHANGES FUTURE INCIDENTS</div>
      <p>Priya gave you a slice of the round for "whatever stops the 3am pages". Choose where it goes:</p>
      <div class="choices"></div>`);
    const wrap = box.querySelector(".choices");
    for (const inv of available) {
      const b = document.createElement("button");
      b.innerHTML = `<b style="color:var(--cyan)">${inv.label}</b><br><span style="font-size:11px;color:var(--dim)">${inv.desc}</span>`;
      b.onclick = () => {
        this.invested[inv.key] = true;
        this.save();
        UI.hideModal();
        UI.chatSys(`✅ invested: ${inv.label}`);
        UI.chatMsg("grace", inv.grace);
        this.startLevel(nextIdx);
      };
      wrap.appendChild(b);
    }
    const skip = document.createElement("button");
    skip.textContent = "Skip — hoard the budget (Grace will judge you silently)";
    skip.onclick = () => { UI.hideModal(); this.startLevel(nextIdx); };
    wrap.appendChild(skip);
  },

  /* ---------- mastery page ---------- */
  showMastery() {
    const allCmds = Object.keys(CMD_DOMAIN);
    const collected = allCmds.filter((c) => this.mastery[c]);
    let bars = "";
    for (const [dom, cmds] of Object.entries(DOMAINS)) {
      const used = cmds.filter((c) => this.mastery[c]).length;
      const pct = Math.round((used / cmds.length) * 100);
      bars += `<div class="mast-bar"><span class="mb-label">${dom}</span><div class="mb-track"><div class="mb-fill" style="width:${pct}%"></div></div><span style="color:var(--dim);width:46px;text-align:right">${used}/${cmds.length}</span></div>`;
    }
    const weak = Object.entries(this.domErr).sort((a, b) => b[1] - a[1])[0];
    const chips = allCmds.map((c) =>
      `<span class="mast-cmd ${this.mastery[c] ? "" : "unused"}" title="${this.mastery[c] ? this.mastery[c] + " successful uses" : "never used — try `tldr " + c + "`"}">${c}${this.mastery[c] ? " ×" + this.mastery[c] : ""}</span>`).join("");
    const box = UI.showModal(`
      <h2>YOUR RUNBOOK</h2>
      <div class="m-sub">${collected.length}/${allCmds.length} COMMANDS COLLECTED — EVERY ONE EARNED BY USING IT</div>
      ${bars}
      ${weak ? `<p style="color:var(--amber);font-size:11.5px">⚒ weakest area: <b>${weak[0]}</b> (${weak[1]} fumbles) — the <a href="drills.html">DRILLS page</a> has focused practice for it.</p>` : ""}
      <h3>COLLECTED COMMANDS</h3>
      <div class="mast-cmds">${chips}</div>
      <div class="choices"><button id="mast-close">CLOSE</button></div>`);
    box.querySelector("#mast-close").onclick = () => { UI.hideModal(); UI.focusInput(); };
  },

  victory() {
    const sGrades = Object.values(this.grades);
    UI.showModal(`
      <h2>🔔 LISTING DAY</h2>
      <div class="m-sub">YOU SURVIVED ALL 21 INCIDENTS</div>
      <p>The bell rings. The status page is green. Priya hugs the nearest banker, who allows it. Marco has prepared a toast titled "it was DNS more often than it was me". Sam runs on-call now — you wrote the runbooks.</p>
      <p style="text-align:center;color:var(--cyan)">final rank: ${rankForXp(this.xp)} · ${this.xp} XP · salary $${this.salary}k · ${sGrades.filter((g) => g === "S").length}×S ${sGrades.filter((g) => g === "A").length}×A</p>
      <p class="quote">Priya: “Garage to bell. One engineer the whole way. Don't think I didn't notice.”</p>
      <div class="choices"><button onclick="location.reload()">NEW GAME +</button></div>`);
    localStorage.removeItem(SAVE_KEY);
  },

  /* ---------- level select ---------- */
  showLevelSelect() {
    let html = `<h2>LEVELS</h2><div class="m-sub">SELECT AN INCIDENT — PROGRESS SAVES AUTOMATICALLY</div>`;
    let lastStage = -1;
    LEVELS.forEach((lv, i) => {
      if (lv.stage !== lastStage) { lastStage = lv.stage; html += `<div class="stage-head">▸ ${STAGES[lv.stage].label} — ${STAGES[lv.stage].tagline}</div>`; }
      const locked = i > this.unlocked;
      const grade = this.grades[lv.id];
      const starred = this.starred[lv.id] ? "★" : "";
      html += `<div class="lvl-row ${locked ? "locked" : ""}" data-i="${i}">
        <span class="l-num">${String(i + 1).padStart(2, "0")}</span>
        <span class="l-title">${locked ? "▒▒▒▒▒▒▒▒▒▒" : (lv.kind === "task" ? "⚙ " : "") + lv.title} <span style="color:var(--amber)">${starred}</span></span>
        <span class="l-domain">${lv.domain}</span>
        <span class="l-grade ${grade ? "grade " + grade : ""}" style="font-size:13px">${grade || (locked ? "🔒" : "·")}</span>
      </div>`;
    });
    html += `<div class="choices"><button id="lvl-close">CLOSE</button></div>`;
    const box = UI.showModal(html);
    box.querySelectorAll(".lvl-row:not(.locked)").forEach((row) => {
      row.onclick = () => { UI.hideModal(); this.startLevel(parseInt(row.dataset.i)); };
    });
    box.querySelector("#lvl-close").onclick = () => { UI.hideModal(); UI.focusInput(); };
  },
};

window.__sev1 = game; // console/testing access (window.game is the <main> element)

/* ---------- input wiring ---------- */
const input = document.getElementById("term-input");
let histIdx = -1;
input.addEventListener("keydown", (e) => {
  if (UI.editorOpen()) return;
  const h = host(game.world || { hosts: { x: { history: [] } }, cur: "x" });
  if (e.key === "Enter") {
    const line = input.value.trim();
    input.value = ""; histIdx = -1;
    if (!line) return;
    UI.termEcho(game.prompt(), line);
    if (!game.accepted) { UI.termWrite("(accept the page first — the modal is waiting)", "t-dim"); return; }
    h.history.push(line);
    game.cmdCount++;
    if (soundEnabled()) SND.key();
    const r = execLine(game, game.world, line);
    const slowOp = /^(sudo\s+)?(terraform\s+(apply|plan)|kubectl\s+rollout|ansible-playbook|docker-compose\s+up)/.test(line);
    if (slowOp && r.lines.length > 1) {
      UI.termWrite("⏳ running…", "t-dim");
      UI.streamLines(r.lines);
    } else {
      r.lines.forEach((l) => UI.termWrite(l.text, l.cls));
    }
    const lastErr = [...r.lines].reverse().find((l) => l.cls === "t-err");
    game.afterCommand(line, r.code, lastErr ? lastErr.text : "");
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
  } else if (e.key === "Tab") {
    e.preventDefault();
    const parts = input.value.split(" ");
    const last = parts.pop();
    if (!last) return;
    const hh = host(game.world);
    const dirNode = (() => { try { return hh && Object.entries; } catch { return null; } })();
    let candidates = [];
    if (parts.length === 0) {
      candidates = Object.keys((window.__registry || {}));
    }
    if (!candidates.length && hh) {
      const slash = last.lastIndexOf("/");
      const dirPath = slash >= 0 ? last.slice(0, slash + 1) : "";
      const prefix = slash >= 0 ? last.slice(slash + 1) : last;
      const node = dirPath ? gameGetNode(hh, dirPath) : gameGetNode(hh, hh.cwd);
      if (node?.children) candidates = Object.keys(node.children).filter((n) => n.startsWith(prefix)).map((n) => dirPath + n);
    }
    if (candidates.length === 1) { parts.push(candidates[0]); input.value = parts.join(" ") + (candidates[0].endsWith("/") ? "" : " "); }
    else if (candidates.length > 1) UI.termWrite(candidates.slice(0, 12).join("  "), "t-dim");
  }
});
import { getNode as gameGetNode } from "./world.js";
import { registry } from "./shell.js";
window.__registry = registry;

document.getElementById("term-scroll").addEventListener("click", (e) => {
  if (window.getSelection()?.toString()) return;
  UI.focusInput();
});
document.getElementById("btn-levels").onclick = () => game.showLevelSelect();
document.getElementById("btn-mastery").onclick = () => game.showMastery();
document.getElementById("btn-study").onclick = () => game.showStudy();

const pauseBtn = document.getElementById("btn-pause");
const warOverlay = document.getElementById("warroom-overlay");
function setPause(on) {
  game.paused = on;
  pauseBtn.classList.toggle("active", on);
  warOverlay.classList.toggle("hidden", !on);
  if (!on) UI.focusInput();
}
pauseBtn.onclick = () => setPause(!game.paused);
warOverlay.onclick = () => setPause(false);

const soundBtn = document.getElementById("btn-sound");
soundBtn.classList.toggle("active", soundEnabled());
soundBtn.textContent = soundEnabled() ? "♪ SOUND ON" : "♪ SOUND";
soundBtn.onclick = () => {
  const on = toggleSound();
  soundBtn.classList.toggle("active", on);
  soundBtn.textContent = on ? "♪ SOUND ON" : "♪ SOUND";
};
UI.bindEditor();
UI.bindManual(DOMAINS, TLDR, (cmdline) => {
  const inp = document.getElementById("term-input");
  inp.value = cmdline;
  inp.focus();
});

/* ---------- boot ---------- */
game.load();
UI.setMeters({ trust: game.trust, xp: game.xp, salary: game.salary, rank: rankForXp(game.xp), uptime: 100, burn: 0 });
const intro = UI.showModal(`
  <h2>SEV-1</h2>
  <div class="m-sub">SOLO DEVOPS SURVIVAL SIM — GARAGE TO IPO · INCIDENTS + BUILD TASKS</div>
  <p>You are the only DevOps / cloud engineer at <b>shipfa.st</b>. The terminal is real enough to hurt: a simulated Linux fleet with files, services, containers, clusters, repos and a cloud bill — every command inspects or mutates live state. Nothing is a canned answer.</p>
  <p>Incidents are modeled on real public postmortems (each level links its source). Slack will panic. The CEO will call. Your pay will (probably) rise.</p>
  <p style="color:var(--dim);font-size:11px">bash · linux · networking · ssh · systemd · docker · k8s · git · ci/cd · aws · terraform · ansible · monitoring · databases</p>
  <div class="choices">
    <button id="boot-continue">${game.unlocked > 0 ? `CONTINUE — LEVEL ${Math.min(game.unlocked + 1, LEVELS.length)} (${rankForXp(game.xp)}, $${game.salary}k)` : "START — LEVEL 1: THE GARAGE"}</button>
    ${game.unlocked > 0 ? '<button id="boot-select">LEVEL SELECT</button>' : ""}
  </div>`);
intro.querySelector("#boot-continue").onclick = () => { UI.hideModal(); game.startLevel(Math.min(game.unlocked, LEVELS.length - 1)); };
intro.querySelector("#boot-select") && (intro.querySelector("#boot-select").onclick = () => game.showLevelSelect());
