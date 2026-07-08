/* Projects hub runtime — build/task levels with fault injection, chat,
 * objectives and the full command world. Reuses the same engine pieces as
 * the campaign; tailored down (no career/calls). */
import { execLine } from "./shell.js";
import "./commands-core.js";
import "./commands-infra.js";
import "./mentor.js";   // registers `ask`
import "./tldr.js";     // registers `tldr`
import { host, getNode, makePod } from "./world.js";
import { LEVELS_BUILD } from "./levels-build.js";
import { TLDR, DOMAINS, CMD_DOMAIN } from "./tldr.js";
import { mentorAfterCommand } from "./mentor.js";
import * as UI from "./ui.js";

const REC_KEY = "sev1-projects-v1";
const rec = (() => { try { return JSON.parse(localStorage.getItem(REC_KEY)) || { done: {} }; } catch { return { done: {} }; } })();
const saveRec = () => localStorage.setItem(REC_KEY, JSON.stringify(rec));

const game = {
  world: null, L: null, tpl: null, def: { stage: 0 },
  goalsDone: [], levelFlags: {}, elapsed: 0, hintsUsed: 0, cmdCount: 0,
  completed: false, started: false, tickTimer: null, firedMsgs: new Set(),
  _teach: {},

  term(t, c) { UI.termWrite(t, c); },
  clearTerm() { UI.clearTerm(); },
  openEditor(t, c, s) { UI.openEditor(t, c, s); },
  prompt() { if (!this.world) return "$"; const h = host(this.world); const cwd = h.cwd === `/home/${h.user}` ? "~" : h.cwd; return `${h.user}@${h.name}:${cwd}$`; },
  run(line) { const r = execLine(this, this.world, line); r.lines.forEach((l) => UI.termWrite(l.text, l.cls)); return r.code; },
  setFlag(n) { this.levelFlags[n] = true; this.checkGoals(); },
  flag(n) { return !!this.levelFlags[n]; },
  saveExtra(name) { return name === "teachSeen" ? this._teach : {}; },
  save() {},
  recklessAction(d) { UI.termWrite("   ⚠ risky: " + d, "t-warn"); },
  giveHint() {
    const hints = this.L?.optimal || [];
    if (this.hintsUsed >= hints.length) { UI.termWrite("(no more hints — `ask` Grace)", "t-dim"); return; }
    const [c, why] = hints[this.hintsUsed];
    UI.termWrite(`HINT: ${c}  — ${why}`, "t-hl");
    this.hintsUsed++;
  },

  /* hook dispatch (same surface as the campaign game) */
  hook(name, ...args) { const fn = this.L?.hooks?.[name]; return fn ? fn.call(this.L.hooks, ...args, this.world, this) : undefined; },
  tryStartService(n, s) { const r = this.hook("tryStartService", n, s); return r === undefined ? true : r; },
  tryStartContainer(c) { const r = this.hook("tryStartContainer", c); return r === undefined ? true : r; },
  composeUp(content) {
    const r = this.hook("composeUp", content); if (r) return r;
    const lines = [];
    for (const c of host(this.world).docker?.containers || []) {
      const ok = this.tryStartContainer(c);
      if (ok === true) { c.running = true; lines.push({ text: `✔ Container ${c.name}  Started`, cls: "t-ok" }); }
      else { c.running = false; lines.push({ text: `✘ Container ${c.name}  ${ok}`, cls: "t-err" }); }
    }
    this.onMutation("compose-up", ""); return { code: 0, lines };
  },
  certbotRun(a) { return this.hook("certbotRun", a) || { code: 0, lines: [{ text: "No renewals were attempted.", cls: "t-dim" }] }; },
  kubeApply(c, p) { return this.hook("kubeApply", c, p) || { code: 0, lines: [{ text: "configured (no-op)", cls: "t-dim" }] }; },
  rolloutRestart(n) { return this.hook("rolloutRestart", n) || { code: 0, lines: [{ text: `deployment.apps/${n} restarted`, cls: "t-ok" }] }; },
  rolloutUndo(n) { return this.hook("rolloutUndo", n) || { code: 0, lines: [{ text: `deployment.apps/${n} rolled back`, cls: "t-ok" }] }; },
  respawnPod(p) { return makePod(p.name + "x", { ns: p.ns, deployment: p.deployment, image: p.image, env: p.env, logs: p.logs, status: p.status, ready: p.ready, events: p.events }); },
  ciRerun() { return this.hook("ciRerun") || { code: 1, lines: [{ text: "no workflow", cls: "t-err" }] }; },
  playbookRun(c, a) { return this.hook("playbookRun", c, a) || { code: 0, lines: [{ text: "PLAY RECAP ok=0", cls: "t-dim" }] }; },
  route53Change(a) { return this.hook("route53Change", a) || { code: 254, lines: [{ text: "no zone", cls: "t-err" }] }; },
  asgUpdate(a) { return this.hook("asgUpdate", a) || { code: 254, lines: [{ text: "no ASG", cls: "t-err" }] }; },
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
  portOpen(t, p) { const h = Object.values(this.world.hosts).find((x) => x.name === t || x.ip === t); return h ? h.ports.some((q) => q.port === p) : true; },
  onMutation(kind, detail) { this.hook("onMutation", kind, detail); this.checkGoals(); this.renderOps(); },

  injectGoals(arr) {
    for (const g of arr) { this.L.goals.push(g); this.goalsDone.push(false); }
    UI.renderObjectives(this.L.goals, this.goalsDone, this.tpl.id);
    this.renderOps();
  },

  afterCommand(line, code, errText = "") {
    const H = this.L.hooks || {};
    if (/journalctl|systemctl\s+status/.test(line)) H.journalSeen?.(this);
    if (/gh run view/.test(line)) H.ciSeen?.(this);
    if (/docker\s+(logs|inspect)/.test(line)) H.dockerSeen?.(this);
    if (/kubectl.*(logs|describe|get\s+events)/.test(line)) H.k8sSeen?.(this);
    const bashM = line.match(/^\s*(?:sudo\s+)?(?:bash|sh)\s+(\S+)/);
    if (bashM) { const n = getNode(host(this.world), bashM[1]); if (n) { H.scriptRan?.(n.content, this.world, this); if (code !== 0 || errText) H.scriptFail?.(this); } }
    mentorAfterCommand(this, line, code, errText);
    this.checkGoals();
    this.renderOps();
  },

  checkGoals() {
    if (!this.L || this.completed) return;
    this.L.goals.forEach((g, i) => {
      if (this.goalsDone[i]) return;
      let ok = false; try { ok = !!g.check(this.world, this); } catch { ok = false; }
      if (ok) {
        this.goalsDone[i] = true;
        UI.termWrite(`  ✓ STEP: ${g.text}`, "t-ok");
        this.fireMsgs(`goal:${i}`);
        if (this.L.onPhase) { try { this.L.onPhase(i, this); } catch (e) { /* phase hiccup */ } }
      }
    });
    UI.renderObjectives(this.L.goals, this.goalsDone, this.tpl.id);
    if (this.goalsDone.every(Boolean) && !this.completed) { this.completed = true; setTimeout(() => this.finish(), 600); }
  },

  fireMsgs(trigger) {
    for (const m of this.L.msgs || []) {
      if (m.on === trigger && !this.firedMsgs.has(m)) { this.firedMsgs.add(m); setTimeout(() => UI.chatMsg(m.from, m.text), 500); }
    }
  },

  renderOps() { if (!this.L) return; try { UI.renderMap(this.L.comps(this.world)); } catch { /* hiccup */ } },

  start(tplId) {
    clearInterval(this.tickTimer);
    this.tpl = LEVELS_BUILD.find((t) => t.id === tplId);
    if (!this.tpl) return;
    this.def = this.tpl;
    this.L = this.tpl.build();
    this.world = this.L.world;
    if (this.L.hooks?.gitPush && this.world.git) {
      this.world.git.pushHook = (ctx) => this.L.hooks.gitPush.call(this.L.hooks, ctx, this.world, this);
    }
    this.goalsDone = this.L.goals.map(() => false);
    this.levelFlags = {}; this.firedMsgs = new Set();
    this.elapsed = 0; this.hintsUsed = 0; this.cmdCount = 0;
    this.completed = false; this.started = false;
    UI.clearChat(); UI.clearTerm();
    UI.setPrompt(this.prompt());
    UI.renderObjectives(this.L.goals, this.goalsDone, this.tpl.id);
    this.renderOps();
    const box = UI.showModal(`
      <h2>SPRINT TASK — ${this.tpl.title}</h2>
      <div class="m-sub">${this.tpl.domain.toUpperCase()} · DIFFICULTY ${"▮".repeat(this.tpl.par > 480 ? 3 : 2)} · PAR ${Math.round(this.tpl.par / 60)} MIN</div>
      <p>${this.L.brief}</p>
      <p style="color:var(--amber);font-size:11px">⚙ You initiate this work. Something realistic will break mid-task — handle it. Type 'ask' for Grace anytime.</p>
      <div class="choices"><button id="go">⌨ START THE TASK</button></div>`);
    box.querySelector("#go").onclick = () => {
      UI.hideModal(); this.started = true;
      UI.chatSys(`#team — task: ${this.tpl.title}`);
      UI.termWrite("Task started. `ask <q>` for Grace, `tldr <cmd>` for examples, `hint` if stuck.", "t-dim");
      UI.focusInput();
    };
    this.tickTimer = setInterval(() => {
      if (!this.started || this.completed) return;
      this.elapsed++;
      for (const m of this.L.msgs || []) {
        if (m.at != null && this.elapsed >= m.at && !this.firedMsgs.has(m)) { this.firedMsgs.add(m); UI.chatMsg(m.from, m.text); }
      }
      const up = (() => { try { return this.L.siteUp(this.world); } catch { return true; } })();
      const mm = String(Math.floor(this.elapsed / 60)).padStart(2, "0");
      const ss = String(this.elapsed % 60).padStart(2, "0");
      UI.setBanner(!up, `${this.tpl.title}`, `${mm}:${ss}`);
      if (this.elapsed % 2 === 0) this.renderOps();
    }, 1000);
  },

  finish() {
    clearInterval(this.tickTimer);
    UI.setBanner(false);
    const eff = Math.round(this.elapsed * (1 + 0.2 * this.hintsUsed));
    const par = this.tpl.par;
    const grade = eff <= par * 0.7 ? "S" : eff <= par ? "A" : eff <= par * 1.6 ? "B" : eff <= par * 2.6 ? "C" : "D";
    const order = ["D", "C", "B", "A", "S"];
    if (!rec.done[this.tpl.id] || order.indexOf(grade) > order.indexOf(rec.done[this.tpl.id])) rec.done[this.tpl.id] = grade;
    saveRec(); renderHeader(); renderList();
    const rc = this.L.rootCause;
    const box = UI.showModal(`
      <h2>TASK COMPLETE</h2>
      <div class="grade ${grade}">${grade}</div>
      <p style="text-align:center">${Math.floor(this.elapsed / 60)}m ${this.elapsed % 60}s (par ${Math.round(par / 60)}m) · hints ${this.hintsUsed}</p>
      ${rc ? `<h3>THE LESSON</h3><p>${rc.q}</p><div class="choices" id="quiz"></div>` : ""}
      <div class="choices" id="endbtns" ${rc ? 'style="display:none"' : ""}>
        <button id="again">↻ REPLAY</button><button id="pick">≡ ANOTHER TASK</button>
      </div>`);
    if (rc) {
      const quiz = box.querySelector("#quiz");
      rc.options.forEach((opt, i) => {
        const b = document.createElement("button");
        b.textContent = opt;
        b.onclick = () => {
          box.querySelector("#endbtns").style.display = "";
          quiz.innerHTML = `<p style="color:${i === rc.correct ? "var(--green)" : "var(--red)"}">${i === rc.correct ? "✓ Exactly." : "✗ Re-read — the senior path explains it."}</p>`;
        };
        quiz.appendChild(b);
      });
    }
    box.querySelector("#again").onclick = () => { UI.hideModal(); this.start(this.tpl.id); };
    box.querySelector("#pick").onclick = () => { UI.hideModal(); UI.termWrite("\nPick the next task from the left.", "t-dim"); };
  },
};

/* ---------- list ---------- */
function renderHeader() { document.getElementById("m-done").textContent = Object.keys(rec.done).length + "/" + LEVELS_BUILD.length; }
function renderList() {
  const list = document.getElementById("plist");
  list.innerHTML = "";
  const byDom = {};
  for (const t of LEVELS_BUILD) (byDom[t.domain] ||= []).push(t);
  for (const [dom, tpls] of Object.entries(byDom)) {
    const head = document.createElement("div"); head.className = "pdom"; head.textContent = "▸ " + dom.toUpperCase(); list.appendChild(head);
    for (const t of tpls) {
      const g = rec.done[t.id];
      const row = document.createElement("div"); row.className = "prow";
      row.innerHTML = `<div class="pt">⚙ ${t.title}</div><div class="pm"><span class="pdiff${t.par > 480 ? 3 : 2}">${"▮".repeat(t.par > 480 ? 3 : 2)}</span> ${t.domain} ${g ? "· best " + g : "· new"}</div>`;
      row.onclick = () => game.start(t.id);
      list.appendChild(row);
    }
  }
  document.getElementById("plist-count").textContent = `${LEVELS_BUILD.length} TASKS`;
}

/* ---------- input ---------- */
const input = document.getElementById("term-input");
let histIdx = -1;
input.addEventListener("keydown", (e) => {
  if (UI.editorOpen()) return;
  if (!game.world) { if (e.key === "Enter") { input.value = ""; UI.termWrite("(pick a task on the left first)", "t-dim"); } return; }
  const h = host(game.world);
  if (e.key === "Enter") {
    const line = input.value.trim(); input.value = ""; histIdx = -1;
    if (!line) return;
    UI.termEcho(game.prompt(), line);
    if (!game.started) { UI.termWrite("(press START first)", "t-dim"); return; }
    h.history.push(line); game.cmdCount++;
    const r = execLine(game, game.world, line);
    r.lines.forEach((l) => UI.termWrite(l.text, l.cls));
    const lastErr = [...r.lines].reverse().find((l) => l.cls === "t-err");
    game.afterCommand(line, r.code, lastErr ? lastErr.text : "");
    UI.setPrompt(game.prompt()); UI.scrollTerm();
  } else if (e.key === "ArrowUp") { e.preventDefault(); if (!h.history.length) return; histIdx = histIdx < 0 ? h.history.length - 1 : Math.max(0, histIdx - 1); input.value = h.history[histIdx]; }
  else if (e.key === "ArrowDown") { e.preventDefault(); if (histIdx < 0) return; histIdx++; if (histIdx >= h.history.length) { histIdx = -1; input.value = ""; } else input.value = h.history[histIdx]; }
});
document.getElementById("term-scroll").addEventListener("click", () => { if (!window.getSelection()?.toString()) UI.focusInput(); });

/* ---------- boot ---------- */
UI.bindEditor();
UI.bindManual(DOMAINS, TLDR, (c) => { input.value = c; input.focus(); });
renderHeader(); renderList();
UI.termWrite("SEV-1 PROJECTS — proactive build tasks on the same simulated infrastructure.", "t-info");
UI.termWrite("Pick a task on the left: deploy pods, build CI/CD, set up monitoring, automate, provision with terraform.", "t-dim");
UI.termWrite("You build it — then handle the realistic fault that hits mid-task.", "t-dim");
window.__sev1p = game;
