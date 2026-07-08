/* Infra commands: docker, kubectl, git, aws, terraform, ansible, CI. */
import { cmd } from "./shell.js";
import { getNode, writeFile, clock, makePod } from "./world.js";

/* ---------- docker ---------- */
cmd("docker", (ctx, args) => {
  const d = ctx.host.docker;
  if (!d) { ctx.err("Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?"); return 1; }
  const sub = args[0];
  const find = (name) => d.containers.find((c) => c.name === name || c.id.startsWith(name || ""));

  if (sub === "ps") {
    ctx.out("CONTAINER ID   IMAGE              STATUS                    PORTS       NAMES");
    const list = args.includes("-a") ? d.containers : d.containers.filter((c) => c.running);
    for (const c of list)
      ctx.out(`${c.id.slice(0, 12)}   ${c.image.padEnd(18)} ${(c.running ? c.status : "Exited (137) 2 min ago").padEnd(25)} ${String(c.ports).padEnd(11)} ${c.name}`,
        c.running ? (c.restarts > 3 ? "t-warn" : "") : "t-err");
    return 0;
  }
  if (sub === "logs") {
    const c = find(args.filter((a) => !a.startsWith("-")).pop());
    if (!c) { ctx.err(`Error: No such container`); return 1; }
    c.logs.forEach((l) => ctx.out(l, /error|fatal|killed|oom/i.test(l) ? "t-err" : ""));
    return 0;
  }
  if (sub === "inspect") {
    const c = find(args[1]);
    if (!c) { ctx.err("Error: No such object"); return 1; }
    ctx.out(JSON.stringify({
      Name: "/" + c.name, Image: c.image,
      State: { Running: c.running, OOMKilled: c.oom, RestartCount: c.restarts, ExitCode: c.running ? 0 : 137 },
      HostConfig: { Memory: c.memLimit ? c.memLimit + "m" : 0 },
      Config: { Env: Object.entries(c.env).map(([k, v]) => `${k}=${v}`) },
    }, null, 2).split("\n").forEach ? "" : "");
    JSON.stringify({
      Name: "/" + c.name, Image: c.image,
      State: { Running: c.running, OOMKilled: c.oom, RestartCount: c.restarts, ExitCode: c.running ? 0 : 137 },
      HostConfig: { Memory: c.memLimit ? c.memLimit + "m" : "0 (unlimited)" },
      Config: { Env: Object.entries(c.env).map(([k, v]) => `${k}=${v}`) },
    }, null, 2).split("\n").forEach((l) => ctx.out(l, /OOMKilled.*true/.test(l) ? "t-err" : ""));
    return 0;
  }
  if (sub === "restart" || sub === "start") {
    const c = find(args[1]);
    if (!c) { ctx.err("Error: No such container"); return 1; }
    const ok = ctx.game.tryStartContainer(c);
    if (ok === true) { c.running = true; c.status = "Up 1 second"; ctx.out(c.name); ctx.game.onMutation("docker-start", c.name); }
    else { c.running = false; c.restarts++; ctx.err(`Error response from daemon: ${ok || "container exited immediately"}`); return 1; }
    return 0;
  }
  if (sub === "stop" || sub === "kill") {
    const c = find(args[1]);
    if (!c) { ctx.err("Error: No such container"); return 1; }
    c.running = false; ctx.out(c.name); ctx.game.onMutation("docker-stop", c.name);
    return 0;
  }
  if (sub === "rm") {
    const c = find(args.filter((a) => !a.startsWith("-")).pop());
    if (!c) { ctx.err("Error: No such container"); return 1; }
    d.containers = d.containers.filter((x) => x !== c);
    ctx.out(c.name);
    return 0;
  }
  if (sub === "images") {
    ctx.out("REPOSITORY         TAG       SIZE");
    d.images.forEach((i) => ctx.out(`${i.repo.padEnd(18)} ${i.tag.padEnd(9)} ${i.size}`));
    return 0;
  }
  if (sub === "stats") {
    ctx.out("NAME        CPU %   MEM USAGE / LIMIT");
    d.containers.filter((c) => c.running).forEach((c) =>
      ctx.out(`${c.name.padEnd(11)} ${(Math.random() * 12 + 1).toFixed(1)}%   ${c.memUse || "210MiB"} / ${c.memLimit ? c.memLimit + "MiB" : "1.9GiB"}`));
    return 0;
  }
  if (sub === "exec") {
    const c = find(args.filter((a) => !a.startsWith("-"))[1] || args[1]);
    if (!c || !c.running) { ctx.err("Error: container is not running"); return 1; }
    ctx.out(`(exec into ${c.name} — env:)`, "t-dim");
    Object.entries(c.env).forEach(([k, v]) => ctx.out(`${k}=${v}`));
    return 0;
  }
  if (sub === "system") { ctx.out("Total reclaimed space: 1.2GB", "t-ok"); ctx.game.onMutation("docker-prune", ""); return 0; }
  ctx.err(`docker: '${sub}' is not a docker command. See 'man docker'`);
  return 1;
}, "docker ps|logs|inspect|restart|stop|images|stats|exec|system prune");

cmd("docker-compose", (ctx, args) => {
  const sub = args.find((a) => !a.startsWith("-"));
  const composeFile = getNode(ctx.host, "/srv/app/docker-compose.yml");
  if (!composeFile) { ctx.err("no configuration file provided: not found"); return 1; }
  if (sub === "up" || sub === "restart") {
    const r = ctx.game.composeUp(composeFile.content);
    r.lines.forEach((l) => ctx.out(l.text, l.cls));
    return r.code;
  }
  if (sub === "ps") return ctx.game.run("docker ps -a");
  if (sub === "down") {
    ctx.host.docker.containers.forEach((c) => (c.running = false));
    ctx.out("Stopping containers... done", "t-dim");
    return 0;
  }
  ctx.err("docker-compose: supported: up -d, down, restart, ps");
  return 1;
}, "docker-compose up -d|down|restart");

/* ---------- kubectl ---------- */
cmd("kubectl k", (ctx, args) => {
  const k = ctx.world.k8s;
  if (!k) { ctx.err("The connection to the server localhost:8080 was refused - did you specify the right host or port?"); return 1; }
  const sub = args[0];
  const nsIdx = args.indexOf("-n");
  const ns = nsIdx >= 0 ? args[nsIdx + 1] : "default";
  const rest = args.filter((a, i) => i > 0 && !a.startsWith("-") && i !== nsIdx + 1);
  const kind = rest[0];
  const name = rest[1];

  if (sub === "get") {
    if (/^pods?$/.test(kind)) {
      ctx.out("NAME                     READY   STATUS             RESTARTS   AGE");
      k.pods.filter((p) => p.ns === ns || args.includes("-A")).forEach((p) =>
        ctx.out(`${p.name.padEnd(24)} ${(p.ready ? "1/1" : "0/1").padEnd(7)} ${p.status.padEnd(18)} ${String(p.restarts).padEnd(10)} ${p.age}`,
          p.status === "Running" && p.ready ? "" : "t-err"));
      return 0;
    }
    if (/^deploy/.test(kind)) {
      ctx.out("NAME       READY   UP-TO-DATE   AVAILABLE");
      k.deployments.forEach((d) => ctx.out(`${d.name.padEnd(10)} ${d.ready}/${d.replicas}       ${d.replicas}            ${d.ready}`, d.ready < d.replicas ? "t-warn" : ""));
      return 0;
    }
    if (/^(svc|services?)$/.test(kind)) {
      ctx.out("NAME       TYPE        CLUSTER-IP     PORT(S)");
      k.services.forEach((s) => ctx.out(`${s.name.padEnd(10)} ${s.type.padEnd(11)} ${s.ip.padEnd(14)} ${s.ports}`));
      return 0;
    }
    if (/^ing/.test(kind)) {
      ctx.out("NAME       CLASS   HOSTS          ADDRESS       PORTS");
      k.ingresses.forEach((i) => ctx.out(`${i.name.padEnd(10)} nginx   ${i.host.padEnd(14)} ${i.address.padEnd(13)} 80, 443`));
      return 0;
    }
    if (/^nodes?$/.test(kind)) {
      ctx.out("NAME     STATUS   ROLES    VERSION");
      k.nodes.forEach((n) => ctx.out(`${n.name.padEnd(8)} ${n.status.padEnd(8)} worker   v1.29.2`, n.status !== "Ready" ? "t-err" : ""));
      return 0;
    }
    if (/^events?$/.test(kind)) {
      k.events.forEach((e) => ctx.out(`${e.type.padEnd(8)} ${e.reason.padEnd(18)} ${e.obj.padEnd(26)} ${e.msg}`, e.type === "Warning" ? "t-warn" : ""));
      return 0;
    }
    if (/^secrets?$/.test(kind)) {
      ctx.out("NAME            TYPE     DATA");
      (k.secrets || []).forEach((s) => ctx.out(`${s.name.padEnd(15)} Opaque   ${s.data}`));
      return 0;
    }
    ctx.err(`error: the server doesn't have a resource type "${kind}"`);
    return 1;
  }

  if (sub === "describe") {
    const p = k.pods.find((x) => x.name.startsWith(name || ""));
    if (kind?.startsWith("pod") && p) {
      ctx.out(`Name:         ${p.name}\nNamespace:    ${p.ns}\nNode:         ${p.node}\nStatus:       ${p.status}\nImage:        ${p.image}\nRestarts:     ${p.restarts}`);
      ctx.out("Environment:");
      Object.entries(p.env).forEach(([kk, v]) => ctx.out(`  ${kk}: ${v}`));
      ctx.out("Events:");
      (p.events.length ? p.events : ["  <none>"]).forEach((e) => ctx.out("  " + e, /warn|fail|back-off|error/i.test(e) ? "t-warn" : ""));
      return 0;
    }
    ctx.err(`Error from server (NotFound): ${kind} "${name}" not found`);
    return 1;
  }

  if (sub === "logs") {
    const p = k.pods.find((x) => x.name.startsWith(rest[0] || ""));
    if (!p) { ctx.err(`error: pod not found`); return 1; }
    const lines = args.includes("--previous") || args.includes("-p") ? (p.prevLogs || p.logs) : p.logs;
    lines.forEach((l) => ctx.out(l, /error|fatal|panic|refused|denied/i.test(l) ? "t-err" : ""));
    return 0;
  }

  if (sub === "delete") {
    const p = k.pods.find((x) => x.name.startsWith(name || ""));
    if (!p) { ctx.err(`Error from server (NotFound): pods "${name}" not found`); return 1; }
    ctx.out(`pod "${p.name}" deleted`);
    k.pods = k.pods.filter((x) => x !== p);
    if (p.deployment) {
      const fresh = ctx.game.respawnPod(p);
      k.pods.push(fresh);
    }
    ctx.game.onMutation("pod-delete", p.name);
    return 0;
  }

  if (sub === "rollout") {
    const action = rest[0], dname = rest[2] || (rest[1] || "").replace("deployment/", "");
    if (action === "restart") {
      const r = ctx.game.rolloutRestart(dname);
      r.lines.forEach((l) => ctx.out(l.text, l.cls));
      return r.code;
    }
    if (action === "status") { ctx.out(`deployment "${dname}" successfully rolled out`); return 0; }
    if (action === "undo") {
      const r = ctx.game.rolloutUndo(dname);
      r.lines.forEach((l) => ctx.out(l.text, l.cls));
      return r.code;
    }
  }

  if (sub === "apply") {
    const fIdx = args.indexOf("-f");
    const f = fIdx >= 0 ? args[fIdx + 1] : null;
    const n = f && getNode(ctx.host, f);
    if (!n) { ctx.err(`error: the path "${f}" does not exist`); return 1; }
    const r = ctx.game.kubeApply(n.content, f);
    r.lines.forEach((l) => ctx.out(l.text, l.cls));
    return r.code;
  }

  if (sub === "scale") {
    const m = args.join(" ").match(/deploy(?:ment)?\/(\S+).*--replicas[= ](\d+)/);
    if (!m) { ctx.err("usage: kubectl scale deploy/NAME --replicas=N"); return 1; }
    const d = k.deployments.find((x) => x.name === m[1]);
    if (!d) { ctx.err(`deployment "${m[1]}" not found`); return 1; }
    d.replicas = parseInt(m[2]);
    ctx.out(`deployment.apps/${d.name} scaled`);
    ctx.game.onMutation("scale", `${d.name}:${d.replicas}`);
    return 0;
  }

  if (sub === "top") {
    ctx.out("NAME                     CPU(cores)   MEMORY(bytes)");
    k.pods.forEach((p) => ctx.out(`${p.name.padEnd(24)} ${p.cpu.padEnd(12)} ${p.mem}`, parseInt(p.mem) > 800 ? "t-warn" : ""));
    return 0;
  }

  if (sub === "exec") {
    ctx.out("(kubectl exec simulated — use logs/describe to investigate)", "t-dim");
    return 0;
  }
  ctx.err(`kubectl: unknown command "${sub}". See 'man kubectl'`);
  return 1;
}, "kubectl get|describe|logs|delete|apply|rollout|scale|top");

/* ---------- git ---------- */
cmd("git", (ctx, args) => {
  const g = ctx.world.git;
  if (!g) { ctx.err("fatal: not a git repository (or any of the parent directories): .git"); return 128; }
  if (!ctx.host.cwd.startsWith(g.dir)) { ctx.err(`fatal: not a git repository — repo lives in ${g.dir}`); return 128; }
  const sub = args[0];

  if (sub === "status") {
    ctx.out(`On branch ${g.branch}`);
    if (g.remoteAhead) ctx.out(`Your branch is behind 'origin/${g.branch}' by ${g.remoteAhead} commits.`, "t-warn");
    if (g.status.staged.length) { ctx.out("Changes to be committed:", "t-ok"); g.status.staged.forEach((f) => ctx.out(`\tmodified:   ${f}`, "t-ok")); }
    if (g.status.modified.length) { ctx.out("Changes not staged for commit:"); g.status.modified.forEach((f) => ctx.out(`\tmodified:   ${f}`, "t-err")); }
    if (g.status.untracked.length) { ctx.out("Untracked files:"); g.status.untracked.forEach((f) => ctx.out(`\t${f}`, "t-err")); }
    if (!g.status.staged.length && !g.status.modified.length && !g.status.untracked.length) ctx.out("nothing to commit, working tree clean");
    return 0;
  }
  if (sub === "log") {
    const n = args.includes("--oneline") ? 12 : 6;
    g.commits.slice(0, n).forEach((c) => {
      if (args.includes("--oneline")) ctx.out(`${c.h} ${c.msg}`, "t-info");
      else { ctx.out(`commit ${c.h}${c.h === g.commits[0].h ? " (HEAD -> " + g.branch + ")" : ""}`, "t-warn"); ctx.out(`Author: ${c.author}\nDate:   ${c.date}\n\n    ${c.msg}\n`); }
    });
    return 0;
  }
  if (sub === "show" || sub === "diff") {
    const target = args[1];
    const c = target ? g.commits.find((x) => x.h.startsWith(target)) : g.commits[0];
    if (sub === "diff" && !target) {
      if (!g.status.modified.length) { return 0; }
      (g.workDiff || ["(diff of local modifications)"]).forEach((l) => ctx.out(l, l.startsWith("+") ? "t-ok" : l.startsWith("-") ? "t-err" : "t-dim"));
      return 0;
    }
    if (!c) { ctx.err(`fatal: bad revision '${target}'`); return 128; }
    ctx.out(`commit ${c.h}\nAuthor: ${c.author}\n\n    ${c.msg}\n`);
    (c.diff || []).forEach((l) => ctx.out(l, l.startsWith("+") ? "t-ok" : l.startsWith("-") ? "t-err" : "t-dim"));
    return 0;
  }
  if (sub === "revert") {
    const c = g.commits.find((x) => x.h.startsWith(args.filter((a) => !a.startsWith("-"))[1] || ""));
    if (!c) { ctx.err("fatal: bad revision"); return 128; }
    const h = Math.random().toString(16).slice(2, 9);
    g.commits.unshift({ h, msg: `Revert "${c.msg}"`, author: "you <you@shipfa.st>", date: "now", diff: (c.diff || []).map((l) => l.startsWith("+") ? "-" + l.slice(1) : l.startsWith("-") ? "+" + l.slice(1) : l) });
    ctx.out(`[${g.branch} ${h}] Revert "${c.msg}"`, "t-ok");
    ctx.game.onMutation("git-revert", c.h);
    return 0;
  }
  if (sub === "add") { g.status.staged.push(...g.status.modified, ...g.status.untracked); g.status.modified = []; g.status.untracked = []; return 0; }
  if (sub === "commit") {
    const mIdx = args.indexOf("-m");
    const msg = mIdx >= 0 ? args[mIdx + 1] : "update";
    const h = Math.random().toString(16).slice(2, 9);
    g.commits.unshift({ h, msg, author: "you <you@shipfa.st>", date: "now", diff: [] });
    g.status.staged = [];
    ctx.out(`[${g.branch} ${h}] ${msg}`);
    ctx.game.onMutation("git-commit", msg);
    return 0;
  }
  if (sub === "push") {
    ctx.out(`To github.com:shipfast/app.git\n   ${g.commits[1]?.h || "000000"}..${g.commits[0].h}  ${g.branch} -> ${g.branch}`, "t-ok");
    ctx.game.onMutation("git-push", g.branch);
    if (g.pushHook) g.pushHook(ctx);
    return 0;
  }
  if (sub === "pull") { ctx.out("Already up to date."); g.remoteAhead = 0; return 0; }
  if (sub === "stash") { g.stash.push(g.status.modified); g.status.modified = []; ctx.out("Saved working directory state"); return 0; }
  if (sub === "branch") { ctx.out(`* ${g.branch}`, "t-ok"); (g.branches || []).forEach((b) => ctx.out(`  ${b}`)); return 0; }
  if (sub === "checkout" || sub === "switch") { g.branch = args.filter((a) => !a.startsWith("-"))[1] || g.branch; ctx.out(`Switched to branch '${g.branch}'`); return 0; }
  if (sub === "reset") {
    if (args.includes("--hard")) { g.status.modified = []; g.status.staged = []; ctx.out(`HEAD is now at ${g.commits[0].h} ${g.commits[0].msg}`); ctx.game.onMutation("git-reset", "hard"); return 0; }
    g.status.staged = []; return 0;
  }
  if (sub === "blame") {
    const f = args[1];
    (g.blame?.[f] || [`fatal: no such path '${f}'`]).forEach((l) => ctx.out(l));
    return 0;
  }
  ctx.err(`git: '${sub}' is not a git command.`);
  return 1;
}, "git status|log|show|diff|revert|add|commit|push|reset|blame");

cmd("gh", (ctx, args) => {
  const ci = ctx.world.ci;
  if (!ci) { ctx.err("gh: no CI configured for this level"); return 1; }
  if (args[0] === "run" && args[1] === "list") {
    ctx.out("STATUS      TITLE                  WORKFLOW   BRANCH   AGE");
    ci.runs.forEach((r) => ctx.out(`${r.status.padEnd(11)} ${r.title.padEnd(22)} ${r.workflow.padEnd(10)} ${r.branch.padEnd(8)} ${r.age}`, r.status === "failed" ? "t-err" : r.status === "success" ? "t-ok" : "t-warn"));
    return 0;
  }
  if (args[0] === "run" && args[1] === "view") {
    (ci.lastLog || ["no logs"]).forEach((l) => ctx.out(l, /error|fail/i.test(l) ? "t-err" : ""));
    return 0;
  }
  if (args[0] === "run" && args[1] === "rerun") {
    const r = ctx.game.ciRerun();
    r.lines.forEach((l) => ctx.out(l.text, l.cls));
    return r.code;
  }
  ctx.err("gh: supported: run list | run view | run rerun");
  return 1;
}, "gh run list|view|rerun — CI status");

/* ---------- aws ---------- */
cmd("aws", (ctx, args) => {
  const a = ctx.world.aws;
  if (!a) { ctx.err("Unable to locate credentials. You can configure credentials by running \"aws configure\"."); return 253; }
  const svc = args[0], op = args[1];

  if (svc === "ec2" && op === "describe-instances") {
    a.instances.forEach((i) =>
      ctx.out(`${i.id}  ${i.type.padEnd(11)} ${i.state.padEnd(9)} ${i.name.padEnd(16)} ${i.az}`, i.state !== "running" ? "t-warn" : ""));
    return 0;
  }
  if (svc === "s3" && op === "ls") {
    const bucket = args[2]?.replace("s3://", "").replace(/\/$/, "");
    if (!bucket) { Object.keys(a.s3).forEach((b) => ctx.out(`2026-06-01 12:00:00 ${b}`)); return 0; }
    if (!a.s3[bucket]) { ctx.err("An error occurred (NoSuchBucket)"); return 254; }
    a.s3[bucket].forEach((k) => ctx.out(`2026-06-10 03:00:00   ${k.size.padStart(10)} ${k.key}`));
    return 0;
  }
  if (svc === "iam" && op === "list-access-keys") {
    ctx.out("AccessKeyId           UserName    Status    CreateDate");
    a.iamKeys.forEach((k) => ctx.out(`${k.id}  ${k.user.padEnd(11)} ${k.status.padEnd(9)} ${k.created}`, k.compromised ? "t-err" : ""));
    return 0;
  }
  if (svc === "iam" && (op === "delete-access-key" || op === "update-access-key")) {
    const idIdx = args.indexOf("--access-key-id");
    const id = idIdx >= 0 ? args[idIdx + 1] : null;
    const k = a.iamKeys.find((x) => x.id === id);
    if (!k) { ctx.err("An error occurred (NoSuchEntity): The Access Key with id " + id + " cannot be found."); return 254; }
    if (op === "delete-access-key") a.iamKeys = a.iamKeys.filter((x) => x !== k);
    else k.status = args.includes("Inactive") || args.join(" ").includes("Inactive") ? "Inactive" : k.status;
    ctx.game.onMutation("iam-key", id);
    return 0;
  }
  if (svc === "ce" && op === "get-cost-and-usage") {
    ctx.out("Daily unblended cost by service (last 7 days):");
    a.costs.forEach((c) => ctx.out(`  ${c.service.padEnd(24)} $${String(c.amount).padStart(8)}  ${c.note || ""}`, c.amount > 300 ? "t-err" : ""));
    ctx.out(`  TOTAL/day               $${a.costs.reduce((s, c) => s + c.amount, 0).toFixed(2)}`, "t-warn");
    return 0;
  }
  if (svc === "logs" && (op === "tail" || op === "filter-log-events")) {
    const group = args[2] || "";
    const lines = a.cloudwatch?.[group.replace(/^--log-group-name(=|\s)/, "")] || a.cloudwatch?.[group] || null;
    if (!lines) { ctx.err(`The specified log group does not exist. (groups: ${Object.keys(a.cloudwatch || {}).join(", ")})`); return 254; }
    lines.forEach((l) => ctx.out(l, /error|throttl/i.test(l) ? "t-err" : ""));
    return 0;
  }
  if (svc === "route53") {
    if (op === "list-hosted-zones") { Object.keys(ctx.world.dns).filter((z) => !z.includes(".", z.indexOf(".") + 1) || true).slice(0, 3).forEach((z) => ctx.out(`Z0423  ${z}`)); return 0; }
    if (op === "list-resource-record-sets") {
      Object.entries(ctx.world.dns).forEach(([name, recs]) =>
        Object.entries(recs).forEach(([t, v]) => ctx.out(`${name.padEnd(26)} ${t.padEnd(7)} ${v}`)));
      return 0;
    }
    if (op === "change-resource-record-sets") {
      const r = ctx.game.route53Change(args);
      r.lines.forEach((l) => ctx.out(l.text, l.cls));
      return r.code;
    }
  }
  if (svc === "autoscaling" && op === "describe-auto-scaling-groups") {
    (a.asgs || []).forEach((g) => ctx.out(`${g.name}  min=${g.min} max=${g.max} desired=${g.desired} instances=${g.instances}`, g.desired > 10 ? "t-err" : ""));
    return 0;
  }
  if (svc === "autoscaling" && op === "update-auto-scaling-group") {
    const r = ctx.game.asgUpdate(args);
    r.lines.forEach((l) => ctx.out(l.text, l.cls));
    return r.code;
  }
  const extra = ctx.game.awsExtra(args);
  if (extra) { extra.lines.forEach((l) => ctx.out(l.text, l.cls)); return extra.code; }
  ctx.err(`aws: supported here: ec2 describe-instances, s3 ls, iam list/delete-access-keys, ce get-cost-and-usage, logs tail GROUP, route53 ..., autoscaling ...`);
  return 252;
}, "aws SERVICE OPERATION — cloud CLI");

/* ---------- terraform ---------- */
cmd("terraform tf", (ctx, args) => {
  const t = ctx.world.tf;
  if (!t) { ctx.err("Error: No configuration files — no Terraform in this level"); return 1; }
  const sub = args[0];
  if (sub === "init") { ctx.out("Terraform has been successfully initialized!", "t-ok"); return 0; }
  if (sub === "validate") {
    const r = ctx.game.tfValidate();
    r.lines.forEach((l) => ctx.out(l.text, l.cls));
    return r.code;
  }
  if (sub === "plan") {
    if (t.locked) {
      ctx.err(`Error: Error acquiring the state lock\n\nLock Info:\n  ID:        ${t.lockId}\n  Who:       marco@laptop-marco\n  Created:   2 hours ago`);
      ctx.out("(someone's apply died and left the lock — see force-unlock)", "t-dim");
      return 1;
    }
    const r = ctx.game.tfPlan();
    r.lines.forEach((l) => ctx.out(l.text, l.cls));
    return r.code;
  }
  if (sub === "apply") {
    if (t.locked) { ctx.err("Error: Error acquiring the state lock (run terraform plan for details)"); return 1; }
    const r = ctx.game.tfApply();
    r.lines.forEach((l) => ctx.out(l.text, l.cls));
    return r.code;
  }
  if (sub === "force-unlock") {
    const id = args.filter((a) => !a.startsWith("-"))[1];
    if (id !== t.lockId) { ctx.err(`Failed to unlock state: lock id "${id || "(none)"}" does not match existing lock (${t.lockId})`); return 1; }
    t.locked = false;
    ctx.out("Terraform state has been successfully unlocked!", "t-ok");
    ctx.game.onMutation("tf-unlock", id);
    return 0;
  }
  if (sub === "state") {
    if (args[1] === "list") { t.resources.forEach((r) => ctx.out(r.addr)); return 0; }
    ctx.err("terraform state: only 'list' supported");
    return 1;
  }
  ctx.err(`Terraform: unknown command "${sub}"`);
  return 1;
}, "terraform plan|apply|validate|state list|force-unlock ID");

/* ---------- ansible ---------- */
cmd("ansible", (ctx, args) => {
  const an = ctx.world.ansible;
  if (!an) { ctx.err("ansible: no inventory for this level"); return 1; }
  if (args.includes("-m") && args.includes("ping")) {
    for (const h of an.hosts) {
      if (h.reachable) ctx.out(`${h.name} | SUCCESS => {"changed": false, "ping": "pong"}`, "t-ok");
      else ctx.out(`${h.name} | UNREACHABLE! => {"changed": false, "msg": "Failed to connect to the host via ssh"}`, "t-err");
    }
    return 0;
  }
  ctx.err("usage: ansible all -m ping  |  ansible-playbook site.yml");
  return 1;
}, "ansible all -m ping");

cmd("ansible-playbook", (ctx, args) => {
  const an = ctx.world.ansible;
  if (!an) { ctx.err("ansible-playbook: no playbooks in this level"); return 1; }
  const f = args.find((a) => a.endsWith(".yml") || a.endsWith(".yaml"));
  const n = f && getNode(ctx.host, f);
  if (!n) { ctx.err(`ERROR! the playbook: ${f || "(none)"} could not be found`); return 1; }
  const r = ctx.game.playbookRun(n.content, args);
  r.lines.forEach((l) => ctx.out(l.text, l.cls));
  return r.code;
}, "ansible-playbook PLAYBOOK.yml [--limit HOST]");

cmd("psql", (ctx, args) => {
  const db = ctx.world.flags.db;
  if (!db) { ctx.err("psql: error: connection to server failed: Connection refused"); return 2; }
  const cArg = args.indexOf("-c");
  const q = cArg >= 0 ? args[cArg + 1] : null;
  if (!q) { ctx.out("psql (15.4) — pass a query with -c '...'", "t-dim"); return 0; }
  const r = ctx.game.sqlQuery(q);
  r.lines.forEach((l) => ctx.out(l.text, l.cls));
  return r.code;
}, "psql -c 'QUERY'");

cmd("nginx", (ctx, args) => {
  if (args.includes("-t")) {
    const r = ctx.game.nginxTest();
    r.lines.forEach((l) => ctx.out(l.text, l.cls));
    return r.code;
  }
  if (args.includes("-s") && args.includes("reload")) {
    if (!ctx.sudo) { ctx.err("nginx: [error] open() failed (13: Permission denied)"); return 1; }
    ctx.game.onMutation("nginx-reload", "");
    return 0;
  }
  ctx.err("nginx: use -t to test config, -s reload to reload");
  return 1;
}, "nginx -t | nginx -s reload");
