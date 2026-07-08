/* DOM layer: terminal, chat, ops panes, modals, editor. */
import { CAST } from "./story.js";
import { SND } from "./audio.js";

export function shake() {
  document.body.classList.remove("shake");
  void document.body.offsetWidth;
  document.body.classList.add("shake");
  setTimeout(() => document.body.classList.remove("shake"), 900);
}

const $ = (id) => document.getElementById(id);

/* ---------- terminal ---------- */
export function termWrite(text, cls = "") {
  const out = $("term-out");
  const span = document.createElement("span");
  span.className = cls;
  span.textContent = text + "\n";
  out.appendChild(span);
  trimTerm();
  scrollTerm();
}
export function termEcho(prompt, cmdText) {
  const out = $("term-out");
  const span = document.createElement("span");
  span.innerHTML = `<span class="t-prompt"></span> <span class="t-cmd"></span>\n`;
  span.querySelector(".t-prompt").textContent = prompt;
  span.querySelector(".t-cmd").textContent = cmdText;
  out.appendChild(span);
  scrollTerm();
}
function trimTerm() {
  const out = $("term-out");
  while (out.children.length > 600) out.removeChild(out.firstChild);
}
export function clearTerm() { $("term-out").innerHTML = ""; }
export function streamLines(lines, gap = 130) {
  return new Promise((resolve) => {
    let i = 0;
    const step = () => {
      if (i >= lines.length) { resolve(); return; }
      const l = lines[i++];
      termWrite(l.text, l.cls);
      setTimeout(step, gap);
    };
    step();
  });
}
export function scrollTerm() { const s = $("term-scroll"); s.scrollTop = s.scrollHeight; }
export function setPrompt(str) { $("term-prompt").textContent = str; $("term-host").textContent = str.replace(/\$$/, ""); }
export function focusInput() { $("term-input").focus(); }

/* ---------- chat ---------- */
export function chatMsg(from, text, cls = "") {
  const who = CAST[from] || { name: from, color: "#5d7290", role: "" };
  const feed = $("chat-feed");
  const div = document.createElement("div");
  div.className = "msg " + cls + (from === "alertbot" ? " alertmsg" : "");
  const t = new Date();
  div.innerHTML = `<span class="who"></span><span class="when">${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}${who.role ? " · " + who.role : ""}</span><div class="body"></div>`;
  div.querySelector(".who").textContent = who.name;
  div.querySelector(".who").style.color = who.color;
  div.querySelector(".body").textContent = text;
  feed.appendChild(div);
  while (feed.children.length > 80) feed.removeChild(feed.firstChild);
  feed.scrollTop = feed.scrollHeight;
  if (from === "alertbot") SND.page(); else SND.chat();
}
export function chatSys(text) { chatMsg("system", text, "sys"); }
export function clearChat() { $("chat-feed").innerHTML = ""; clearChatActions(); }
export function chatAction(label, cb) {
  const btn = document.createElement("button");
  btn.textContent = label;
  btn.onclick = () => { btn.remove(); cb(); };
  $("chat-actions").appendChild(btn);
}
export function clearChatActions() { $("chat-actions").innerHTML = ""; }

/* ---------- ops panes ---------- */
export function renderObjectives(goals, done, tag) {
  $("level-tag").textContent = tag;
  const ul = $("objectives");
  ul.innerHTML = "";
  let activeSet = false;
  goals.forEach((g, i) => {
    const li = document.createElement("li");
    li.textContent = g.text;
    if (done[i]) li.className = "done";
    else if (!activeSet) { li.className = "active"; activeSet = true; }
    ul.appendChild(li);
  });
}

export function renderMap(comps) {
  const map = $("infra-map");
  map.innerHTML = "";
  for (const c of comps) {
    const div = document.createElement("div");
    div.className = "node " + (c.st || "");
    div.textContent = c.name;
    map.appendChild(div);
  }
}

export function renderAlerts(alerts) {
  const ul = $("alert-list");
  ul.innerHTML = "";
  const active = alerts.filter((a) => a.active);
  $("alert-count").textContent = active.length ? `${active.length} FIRING` : "quiet";
  for (const a of alerts.slice(0, 8)) {
    const li = document.createElement("li");
    li.className = a.active ? (a.sev === "crit" ? "a-crit" : "a-warn") : "a-ok";
    li.innerHTML = `<span class="a-time">${a.time}</span>${a.active ? "▲" : "✓"} ${a.name}: ${a.msg}`;
    ul.appendChild(li);
  }
  if (!alerts.length) ul.innerHTML = `<li class="a-ok">— no alerts —</li>`;
}

const SERIES_COLORS = ["#f87171", "#38bdf8", "#34d399", "#fbbf24"];
export function drawMonitor(series) {
  const canvas = $("mon-canvas");
  const W = (canvas.width = canvas.parentElement.clientWidth - 24);
  const H = canvas.height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = "#1e2a38";
  for (let y = 10; y < H; y += 26) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  const names = Object.keys(series);
  names.forEach((name, si) => {
    const data = series[name];
    if (!data || data.length < 2) return;
    const max = Math.max(...data, 1);
    ctx.strokeStyle = SERIES_COLORS[si % SERIES_COLORS.length];
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    data.forEach((v, i) => {
      const x = (i / (data.length - 1)) * W;
      const y = H - 8 - (v / max) * (H - 20);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
  });
  $("mon-legend").innerHTML = names.map((n, i) =>
    `<b style="color:${SERIES_COLORS[i % SERIES_COLORS.length]}">■ ${n}: ${Math.round((series[n] || []).at(-1) ?? 0)}</b>`).join("");
}

/* ---------- meters ---------- */
export function setMeters({ trust, burn, salary, rank, xp, uptime, stageTag }) {
  if (uptime != null) $("m-uptime").textContent = uptime.toFixed(1) + "%";
  if (trust != null) {
    const bar = $("m-trust");
    bar.style.width = Math.max(0, Math.min(100, trust)) + "%";
    bar.style.background = trust > 55 ? "#34d399" : trust > 30 ? "#fbbf24" : "#f87171";
  }
  if (burn != null) { const el = $("m-burn"); el.textContent = "$" + Math.round(burn) + "/min"; el.className = "m-val " + (burn > 0 ? "bad" : "ok"); }
  if (salary != null) $("m-salary").textContent = "$" + salary + "k";
  if (rank != null) $("m-rank").textContent = rank;
  if (xp != null) $("m-xp").textContent = xp;
  if (stageTag) $("company-tag").textContent = stageTag;
}

export function setBanner(active, title, clockText) {
  const b = $("incident-banner");
  b.classList.toggle("hidden", !active);
  if (title) $("incident-title").textContent = title;
  if (clockText) $("incident-clock").textContent = clockText;
}

/* ---------- modal ---------- */
export function showModal(html) {
  $("modal-root").classList.remove("hidden");
  const box = $("modal-box");
  box.innerHTML = html;
  return box;
}
export function hideModal() { $("modal-root").classList.add("hidden"); }
export function modalOpen() { return !$("modal-root").classList.contains("hidden"); }

/* ---------- editor ---------- */
let editorSave = null;
export function openEditor(title, content, onSave) {
  $("editor-root").classList.remove("hidden");
  $("editor-title").textContent = "nano — " + title;
  const ta = $("editor-text");
  ta.value = content;
  editorSave = onSave;
  setTimeout(() => ta.focus(), 30);
}
export function closeEditor(save) {
  if (save && editorSave) editorSave($("editor-text").value);
  editorSave = null;
  $("editor-root").classList.add("hidden");
  focusInput();
}
export function editorOpen() { return !$("editor-root").classList.contains("hidden"); }

/* ---------- field manual drawer ---------- */
export function bindManual(domains, tldr, onInsert) {
  const root = $("manual-root");
  const list = $("manual-list");
  const search = $("manual-search");
  const render = (q = "") => {
    q = q.toLowerCase();
    list.innerHTML = "";
    for (const [dom, cmds] of Object.entries(domains)) {
      const rows = [];
      for (const c of cmds) {
        for (const [cmdline, desc] of tldr[c] || [[c, ""]]) {
          if (q && !(cmdline + " " + desc + " " + dom).toLowerCase().includes(q)) continue;
          rows.push([cmdline, desc]);
        }
      }
      if (!rows.length) continue;
      const head = document.createElement("div");
      head.className = "man-domain";
      head.textContent = "▸ " + dom.toUpperCase();
      list.appendChild(head);
      for (const [cmdline, desc] of rows) {
        const row = document.createElement("div");
        row.className = "man-row";
        row.innerHTML = `<div class="mc"></div><div class="md"></div>`;
        row.querySelector(".mc").textContent = cmdline;
        row.querySelector(".md").textContent = desc;
        row.onclick = () => { onInsert(cmdline); root.classList.add("hidden"); };
        list.appendChild(row);
      }
    }
    if (!list.children.length) list.innerHTML = `<div class="man-domain">no matches — try a concept word like "disk" or "pod"</div>`;
  };
  search.addEventListener("input", () => render(search.value));
  $("btn-manual").onclick = () => { root.classList.remove("hidden"); render(search.value); setTimeout(() => search.focus(), 30); };
  $("manual-close").onclick = () => { root.classList.add("hidden"); focusInput(); };
  root.addEventListener("click", (e) => { if (e.target === root) { root.classList.add("hidden"); focusInput(); } });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !root.classList.contains("hidden")) { root.classList.add("hidden"); focusInput(); }
  });
}

export function bindEditor() {
  $("editor-save").onclick = () => closeEditor(true);
  $("editor-cancel").onclick = () => closeEditor(false);
  $("editor-text").addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); closeEditor(true); }
    if (e.key === "Escape") { e.preventDefault(); closeEditor(false); }
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = e.target;
      const s = ta.selectionStart;
      ta.value = ta.value.slice(0, s) + "  " + ta.value.slice(ta.selectionEnd);
      ta.selectionStart = ta.selectionEnd = s + 2;
    }
  });
}
