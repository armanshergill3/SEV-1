/* Level debrief — study artifact. Annotates the player's actual transcript,
 * shows the senior path, what each command does, and similar real scenarios.
 * Also powers the ★ STUDY hub (revisit starred levels). */
import { TLDR } from "./tldr.js";
import { COACH } from "./coach-data.js";
import { showModal, hideModal, focusInput } from "./ui.js";

/* command → one-line "what it did". Specific "cmd sub" beats bare "cmd". */
const ANNOT = {
  "df": "checked how full each filesystem is",
  "du": "measured directory sizes to locate what's consuming disk",
  "find": "searched the filesystem (by size/name/type)",
  "rm": "deleted a file/dir to reclaim space or remove a problem",
  "truncate": "emptied a file in place without breaking the writer's handle",
  "cat": "printed a file to read its contents/config",
  "grep": "filtered lines matching a pattern",
  "tail": "read the last lines (where errors usually are)",
  "head": "read the first lines",
  "sed": "edited text/replaced a value in place",
  "nano": "opened the editor to change a config/manifest",
  "chmod": "changed file permissions",
  "chown": "changed file ownership",
  "mkdir": "created a directory the system expected to exist",
  "ls": "listed directory contents (names, sizes, modes)",
  "crontab": "viewed/edited scheduled jobs",
  "systemctl status": "inspected a service's state and recent failure",
  "systemctl restart": "restarted a service",
  "systemctl start": "started a stopped service",
  "systemctl enable": "made a service start on boot (survives reboots)",
  "systemctl daemon-reload": "reloaded systemd after editing a unit file",
  "journalctl": "read a service's logs to find the actual error",
  "ps": "listed processes",
  "top": "watched live CPU/memory, sorted by load",
  "kill": "terminated a runaway process",
  "free": "checked memory usage",
  "dmesg": "checked kernel messages (OOM kills, hardware)",
  "ping": "tested whether a host is reachable",
  "curl": "made an HTTP request to verify the service like a user",
  "dig": "queried DNS directly to confirm a record",
  "ss": "listed listening sockets/ports",
  "nc": "tested whether a port is open",
  "ssh": "connected to another host",
  "exit": "left the remote session",
  "iptables": "changed firewall rules (block/drop traffic)",
  "openssl": "inspected a TLS certificate (expiry, validity)",
  "certbot": "renewed the TLS certificate",
  "nginx": "tested/reloaded the web server config",
  "docker ps": "listed containers (running and dead)",
  "docker logs": "read a container's last output before it died",
  "docker inspect": "examined container state (OOMKilled, limits, env)",
  "docker restart": "restarted a container",
  "docker-compose": "applied the container stack definition",
  "kubectl get": "listed cluster resources (pods/svc/ingress…)",
  "kubectl logs": "read a pod's container output",
  "kubectl describe": "inspected a pod's config + events (why it won't start)",
  "kubectl apply": "applied a manifest so the cluster converges to it",
  "kubectl rollout": "controlled/rolled back a deployment",
  "kubectl scale": "changed replica count (incl. scale-to-0 to stop writes)",
  "kubectl delete": "removed a resource (often to force a respawn)",
  "git log": "reviewed recent commits to find the change that broke prod",
  "git show": "examined exactly what a commit changed",
  "git revert": "safely undid a bad commit with a new commit",
  "git diff": "viewed local modifications",
  "git add": "staged changes",
  "git commit": "recorded the fix",
  "git push": "shipped the fix (triggers CI/deploy)",
  "git reset": "reset working state",
  "gh run": "inspected CI runs/logs",
  "aws ec2": "inventoried/controlled cloud instances",
  "aws iam": "audited/revoked access keys",
  "aws ce": "read the cost breakdown by service",
  "aws s3": "listed object storage",
  "aws route53": "viewed/changed DNS records",
  "aws autoscaling": "inspected/adjusted the autoscaling group",
  "aws logs": "read CloudWatch logs",
  "terraform": "planned/applied infrastructure as code",
  "ansible": "surveyed the fleet over SSH",
  "ansible-playbook": "ran an automation playbook across hosts",
  "psql": "queried the database to verify data",
  "pg_dump": "dumped the database to a backup file",
  "ask": "asked Grace for guidance",
  "tldr": "looked up command examples",
};

export function annotateCommand(line) {
  const toks = line.trim().split(/\s+/);
  let i = toks[0] === "sudo" ? 1 : 0;
  const c = toks[i], sub = toks[i + 1];
  if (!c) return null;
  if (sub && ANNOT[`${c} ${sub}`]) return ANNOT[`${c} ${sub}`];
  if (ANNOT[c]) return ANNOT[c];
  if (TLDR[c]) return TLDR[c][0][1];
  return null;
}

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* Build the debrief body HTML from a record:
 * { def:{id,title,domain,sev,real}, transcript:[{cmd,code}], optimal, variations, grade } */
export function debriefHTML(rec) {
  const { def, transcript = [], grade } = rec;
  const optimal = rec.optimal || COACH[def.id]?.path || [];
  const variations = rec.variations || [];

  const yourRun = transcript.length
    ? transcript.map((t) => {
        const note = annotateCommand(t.cmd);
        const mark = t.code === 0 ? '<span style="color:var(--green)">✓</span>' : '<span style="color:var(--red)">✗</span>';
        return `<div style="margin:2px 0"><span style="color:#e8f2fb">${mark} ${esc(t.cmd)}</span>${note ? `<br><span style="color:var(--dim);font-size:11px;margin-left:14px">↳ ${esc(note)}</span>` : ""}</div>`;
      }).join("")
    : `<p style="color:var(--dim)">(no commands recorded this run)</p>`;

  const seniorPath = optimal.length
    ? optimal.map(([c, why]) => `<div style="margin:3px 0"><span style="color:#e8f2fb">$ ${esc(c)}</span><br><span style="color:var(--dim);font-size:11px;margin-left:6px">— ${esc(why)}</span></div>`).join("")
    : "";

  const keyCmds = [...new Set((optimal.map(([c]) => c.trim().split(/\s+/)[0]).concat(transcript.map((t) => t.cmd.trim().split(/\s+/)[0] === "sudo" ? t.cmd.trim().split(/\s+/)[1] : t.cmd.trim().split(/\s+/)[0]))))]
    .filter((c) => TLDR[c]).slice(0, 8);
  const glossary = keyCmds.map((c) => {
    const ex = TLDR[c][0];
    return `<div style="margin:3px 0"><b style="color:var(--cyan)">${esc(c)}</b> <span style="color:var(--dim);font-size:11px">— ${esc(ex[1])}</span><br><span style="color:#9fb3c8;font-size:11px;margin-left:10px">${esc(ex[0])}</span></div>`;
  }).join("");

  const varList = variations.length
    ? `<ul style="margin:4px 0 0 14px;color:var(--text);font-size:11.5px;line-height:1.6">${variations.map((v) => `<li>${esc(v)}</li>`).join("")}</ul>`
    : `<p style="color:var(--dim)">—</p>`;

  return `
    <h3>① YOUR RUN — ${transcript.length} command${transcript.length === 1 ? "" : "s"}${grade ? ` · grade ${grade}` : ""}</h3>
    <div style="font-family:var(--mono);font-size:12px;line-height:1.5;max-height:200px;overflow-y:auto;border-left:2px solid var(--line2);padding-left:10px">${yourRun}</div>
    ${seniorPath ? `<h3>② A SENIOR'S PATH</h3><div style="font-family:var(--mono);font-size:12px">${seniorPath}</div>` : ""}
    ${glossary ? `<h3>③ WHAT THE KEY COMMANDS DO</h3>${glossary}` : ""}
    <h3>④ SIMILAR SCENARIOS YOU'LL HIT IN THE WILD</h3>${varList}
    <p style="font-size:11px;color:var(--dim);margin-top:14px">📚 Based on a real pattern: ${esc(def.real?.label || "")}${def.real?.url ? `<br><a href="${esc(def.real.url)}" target="_blank" rel="noopener">read the source ↗</a>` : ""}</p>`;
}

export function showDebriefModal(rec, { onClose } = {}) {
  const box = showModal(`
    <h2>INCIDENT DEBRIEF</h2>
    <div class="m-sub">LEVEL ${rec.def.id} — ${esc(rec.def.title)} · ${esc((rec.def.domain || "").toUpperCase())}</div>
    ${debriefHTML(rec)}
    <div class="choices"><button id="debrief-close">CLOSE</button></div>`);
  box.querySelector("#debrief-close").onclick = () => { hideModal(); if (onClose) onClose(); else focusInput(); };
  return box;
}

export function showStudyHub(starred, { onReopen, onClose } = {}) {
  const ids = Object.keys(starred).sort((a, b) => a - b);
  let rows = ids.length
    ? ids.map((id) => {
        const s = starred[id];
        return `<div class="lvl-row" data-id="${id}">
          <span class="l-num">${String(id).padStart(2, "0")}</span>
          <span class="l-title">${esc(s.title)}</span>
          <span class="l-domain">${esc(s.domain || "")}</span>
          <span class="l-grade ${s.grade ? "grade " + s.grade : ""}" style="font-size:13px">${s.grade || "★"}</span>
        </div>`;
      }).join("")
    : `<p style="color:var(--dim)">No starred levels yet. Star a level from its debrief to save it here for study.</p>`;
  const box = showModal(`
    <h2>★ STUDY HUB</h2>
    <div class="m-sub">YOUR STARRED LEVELS — REVISIT THE FULL DEBRIEF ANYTIME</div>
    ${rows}
    <div class="choices"><button id="study-close">CLOSE</button></div>`);
  box.querySelectorAll(".lvl-row").forEach((row) => {
    row.onclick = () => onReopen(row.dataset.id);
  });
  box.querySelector("#study-close").onclick = () => { hideModal(); if (onClose) onClose(); else focusInput(); };
  return box;
}
