/* Core commands: linux basics, files, processes, systemd, networking, ssh. */
import { cmd, registry, execScript } from "./shell.js";
import {
  host, getNode, getParent, writeFile, removeNode, mkdirp, resolvePath,
  nodeSize, humanSize, clock, dir, file,
} from "./world.js";

/* ---------- nav & files ---------- */
cmd("pwd", (ctx) => ctx.out(ctx.host.cwd), "pwd");

cmd("cd", (ctx, args) => {
  const target = args[0] || "~";
  const abs = resolvePath(ctx.host, target);
  const n = getNode(ctx.host, abs);
  if (!n) { ctx.err(`bash: cd: ${target}: No such file or directory`); return 1; }
  if (n.type !== "d") { ctx.err(`bash: cd: ${target}: Not a directory`); return 1; }
  ctx.host.cwd = abs;
}, "cd DIR");

cmd("ls ll", (ctx, args) => {
  const flags = args.filter((a) => a.startsWith("-")).join("");
  const long = flags.includes("l");
  const all = flags.includes("a");
  const human = flags.includes("h");
  const target = args.find((a) => !a.startsWith("-")) || ".";
  const n = getNode(ctx.host, target);
  if (!n) { ctx.err(`ls: cannot access '${target}': No such file or directory`); return 2; }
  if (n.type === "f") { ctx.out(target); return 0; }
  let names = Object.keys(n.children).sort();
  if (!all) names = names.filter((x) => !x.startsWith("."));
  if (!long) { ctx.out(names.join("  ")); return 0; }
  for (const name of names) {
    const c = n.children[name];
    const sz = nodeSize(c);
    const szs = human ? humanSize(sz) : String(sz);
    const mode = c.type === "d" ? "drwxr-xr-x" : (c.mode || "-rw-r--r--");
    ctx.out(`${mode}  1 ${c.owner || "root"} ${c.owner || "root"} ${szs.padStart(8)} ${c.mtime || "Jun 10 09:14"} ${name}${c.type === "d" ? "/" : ""}`);
  }
}, "ls [-lah] [DIR]");

cmd("cat", (ctx, args) => {
  const files = args.filter((a) => !a.startsWith("-"));
  if (!files.length && ctx.stdin) { ctx.stdin.forEach((l) => ctx.out(l)); return 0; }
  for (const f of files) {
    const n = getNode(ctx.host, f);
    if (!n) { ctx.err(`cat: ${f}: No such file or directory`); return 1; }
    if (n.type === "d") { ctx.err(`cat: ${f}: Is a directory`); return 1; }
    if (n.size && n.size > 5e6 && n.content.split("\n").length < 50)
      ctx.out(`(file is ${humanSize(n.size)} — showing sample, use tail/grep)`, "t-dim");
    n.content.split("\n").forEach((l) => ctx.out(l));
  }
}, "cat FILE");

cmd("echo", (ctx, args) => ctx.out(args.join(" ")), "echo TEXT");

cmd("touch", (ctx, args) => {
  for (const f of args) if (!getNode(ctx.host, f)) writeFile(ctx.host, f, "");
}, "touch FILE");

cmd("mkdir", (ctx, args) => {
  const paths = args.filter((a) => !a.startsWith("-"));
  for (const p of paths) {
    if (args.includes("-p")) mkdirp(ctx.host, p);
    else {
      const { parent, name } = getParent(ctx.host, p);
      if (!parent) { ctx.err(`mkdir: cannot create directory '${p}': No such file or directory`); return 1; }
      if (parent.children[name]) { ctx.err(`mkdir: cannot create directory '${p}': File exists`); return 1; }
      parent.children[name] = dir();
    }
  }
}, "mkdir [-p] DIR");

cmd("rm", (ctx, args) => {
  const flags = args.filter((a) => a.startsWith("-")).join("");
  const paths = args.filter((a) => !a.startsWith("-"));
  if (!paths.length) { ctx.err("rm: missing operand"); return 1; }
  for (const p of paths) {
    const abs = resolvePath(ctx.host, p);
    if (abs === "/" || abs === "/etc" || abs === "/var") {
      ctx.err(`rm: it is dangerous to operate recursively on '${abs}'`);
      ctx.game.recklessAction("tried to rm " + abs);
      return 1;
    }
    const n = getNode(ctx.host, abs);
    if (!n) { ctx.err(`rm: cannot remove '${p}': No such file or directory`); return 1; }
    if (n.type === "d" && !flags.includes("r")) { ctx.err(`rm: cannot remove '${p}': Is a directory`); return 1; }
    if ((n.owner === "root") && !ctx.sudo && abs.startsWith("/var/log")) {
      ctx.err(`rm: cannot remove '${p}': Permission denied`); return 1;
    }
    const freed = nodeSize(n);
    removeNode(ctx.host, abs);
    const disk = ctx.host.disks[0];
    disk.usedG = Math.max(0.5, disk.usedG - freed / 1e9);
    ctx.game.onMutation("rm", abs);
  }
}, "rm [-rf] PATH");

cmd("cp", (ctx, args) => {
  const [src, dst] = args.filter((a) => !a.startsWith("-"));
  const n = getNode(ctx.host, src);
  if (!n) { ctx.err(`cp: cannot stat '${src}': No such file or directory`); return 1; }
  if (!writeFile(ctx.host, dst, n.content ?? "", {})) {
    ctx.err(`cp: cannot create regular file '${dst}': No such file or directory`);
    return 1;
  }
  ctx.game.onMutation("cp", resolvePath(ctx.host, dst));
}, "cp SRC DST");

cmd("mv", (ctx, args) => {
  const [src, dst] = args.filter((a) => !a.startsWith("-"));
  const n = getNode(ctx.host, src);
  if (!n) { ctx.err(`mv: cannot stat '${src}': No such file or directory`); return 1; }
  removeNode(ctx.host, src);
  const { parent, name } = getParent(ctx.host, dst);
  if (parent && parent.children && parent.children[name]?.type === "d") parent.children[name].children[src.split("/").pop()] = n;
  else if (parent) parent.children[name] = n;
  ctx.game.onMutation("mv", resolvePath(ctx.host, dst));
}, "mv SRC DST");

cmd("chmod", (ctx, args) => {
  const [mode, f] = args.filter((a) => !a.startsWith("-"));
  const n = getNode(ctx.host, f);
  if (!n) { ctx.err(`chmod: cannot access '${f}': No such file or directory`); return 1; }
  if (mode === "+x" || /7.5|755|744|700|111/.test(mode)) n.mode = "-rwxr-xr-x";
  else if (mode === "600") n.mode = "-rw-------";
  else if (mode === "644") n.mode = "-rw-r--r--";
  else n.mode = "-rw-r--r--";
  ctx.game.onMutation("chmod", resolvePath(ctx.host, f) + ":" + mode);
}, "chmod MODE FILE");

cmd("chown", (ctx, args) => {
  if (!ctx.sudo) { ctx.err("chown: changing ownership: Operation not permitted (try sudo)"); return 1; }
  const [owner, f] = args.filter((a) => !a.startsWith("-"));
  const n = getNode(ctx.host, f);
  if (!n) { ctx.err(`chown: cannot access '${f}'`); return 1; }
  n.owner = owner.split(":")[0];
  ctx.game.onMutation("chown", f);
}, "chown USER FILE");

cmd("find", (ctx, args) => {
  const start = args[0] && !args[0].startsWith("-") ? args[0] : ".";
  const nameIdx = args.indexOf("-name");
  const sizeIdx = args.indexOf("-size");
  const typeIdx = args.indexOf("-type");
  const pattern = nameIdx >= 0 ? args[nameIdx + 1] : null;
  const sizeSpec = sizeIdx >= 0 ? args[sizeIdx + 1] : null;
  const typeSpec = typeIdx >= 0 ? args[typeIdx + 1] : null;
  const re = pattern ? new RegExp("^" + pattern.replace(/\./g, "\\.").replace(/\*/g, ".*") + "$") : null;
  const minBytes = sizeSpec ? parseFloat(sizeSpec.replace("+", "")) * (sizeSpec.endsWith("G") ? 1e9 : sizeSpec.endsWith("M") ? 1e6 : sizeSpec.endsWith("k") ? 1e3 : 1) : null;
  const results = [];
  const walk = (node, path) => {
    for (const [name, c] of Object.entries(node.children || {})) {
      const p = path + "/" + name;
      const matches =
        (!re || re.test(name)) &&
        (!minBytes || nodeSize(c) >= minBytes) &&
        (!typeSpec || (typeSpec === "f" ? c.type === "f" : c.type === "d"));
      if (matches) results.push(p);
      if (c.type === "d") walk(c, p);
    }
  };
  const startNode = getNode(ctx.host, start);
  if (!startNode) { ctx.err(`find: '${start}': No such file or directory`); return 1; }
  walk(startNode, resolvePath(ctx.host, start).replace(/\/$/, ""));
  results.forEach((r) => ctx.out(r));
}, "find PATH [-name PAT] [-size +N{M,G}] [-type f|d]");

cmd("du", (ctx, args) => {
  const target = args.find((a) => !a.startsWith("-")) || ".";
  const n = getNode(ctx.host, target);
  if (!n) { ctx.err(`du: cannot access '${target}': No such file or directory`); return 1; }
  const abs = resolvePath(ctx.host, target);
  if (args.includes("-s") || n.type === "f") {
    ctx.out(`${humanSize(nodeSize(n))}\t${abs}`);
  } else {
    const entries = Object.entries(n.children).map(([name, c]) => [nodeSize(c), abs + "/" + name]);
    entries.sort((a, b) => a[0] - b[0]);
    entries.forEach(([sz, p]) => ctx.out(`${humanSize(sz)}\t${p}`));
    ctx.out(`${humanSize(nodeSize(n))}\t${abs}`);
  }
}, "du -sh PATH | du -h PATH");

cmd("df", (ctx, args) => {
  ctx.out("Filesystem      Size  Used Avail Use% Mounted on");
  for (const d of ctx.host.disks) {
    const use = Math.min(100, Math.round((d.usedG / d.sizeG) * 100));
    const cls = use >= 95 ? "t-err" : use >= 80 ? "t-warn" : "";
    ctx.out(`${d.fs.padEnd(15)} ${String(d.sizeG + "G").padStart(4)} ${String(d.usedG.toFixed(1) + "G").padStart(5)} ${String(Math.max(0, d.sizeG - d.usedG).toFixed(1) + "G").padStart(5)} ${String(use + "%").padStart(4)} ${d.mount}`, cls);
  }
}, "df -h");

cmd("free", (ctx) => {
  const m = ctx.host.mem;
  ctx.out("               total        used        free");
  const cls = m.usedM / m.totalM > 0.92 ? "t-err" : "";
  ctx.out(`Mem:        ${String(m.totalM + "Mi").padStart(8)}    ${String(m.usedM + "Mi").padStart(8)}    ${String(m.totalM - m.usedM + "Mi").padStart(8)}`, cls);
  ctx.out(`Swap:           512Mi        96Mi       416Mi`);
}, "free -m");

cmd("ps", (ctx, args) => {
  ctx.out("  PID USER     %CPU %MEM COMMAND");
  for (const p of ctx.host.procs)
    ctx.out(`${String(p.pid).padStart(5)} ${p.user.padEnd(8)} ${String(p.cpu).padStart(4)} ${String(p.mem).padStart(4)} ${p.cmd}`, p.cpu > 80 ? "t-warn" : "");
}, "ps aux");

cmd("top htop", (ctx) => {
  const m = ctx.host.mem;
  ctx.out(`top - ${clock()} up 14 days,  load average: ${(ctx.host.procs.reduce((a, p) => a + p.cpu, 0) / 100).toFixed(2)}`);
  ctx.out(`MiB Mem : ${m.totalM} total, ${m.totalM - m.usedM} free, ${m.usedM} used`, m.usedM / m.totalM > 0.9 ? "t-err" : "");
  ctx.out("  PID USER     %CPU %MEM COMMAND");
  [...ctx.host.procs].sort((a, b) => b.cpu - a.cpu).slice(0, 10)
    .forEach((p) => ctx.out(`${String(p.pid).padStart(5)} ${p.user.padEnd(8)} ${String(p.cpu).padStart(4)} ${String(p.mem).padStart(4)} ${p.cmd}`, p.cpu > 80 ? "t-warn" : ""));
}, "top");

cmd("kill", (ctx, args) => {
  const pid = parseInt(args.filter((a) => !a.startsWith("-"))[0]);
  const i = ctx.host.procs.findIndex((p) => p.pid === pid);
  if (i < 0) { ctx.err(`kill: (${pid}): No such process`); return 1; }
  const p = ctx.host.procs[i];
  ctx.host.procs.splice(i, 1);
  ctx.game.onMutation("kill", p.cmd);
}, "kill [-9] PID");

cmd("uptime", (ctx) => ctx.out(` ${clock()} up 14 days, 3:12, 1 user, load average: 0.42, 0.51, 0.48`), "uptime");
cmd("whoami", (ctx) => ctx.out(ctx.sudo ? "root" : ctx.host.user), "whoami");
cmd("id", (ctx) => ctx.out(`uid=1000(${ctx.host.user}) gid=1000 groups=1000,27(sudo),998(docker)`), "id");
cmd("hostname", (ctx) => ctx.out(ctx.host.name), "hostname");
cmd("uname", (ctx, a) => ctx.out(a.includes("-a") ? `Linux ${ctx.host.name} 6.1.0-18-amd64 #1 SMP x86_64 GNU/Linux` : "Linux"), "uname -a");
cmd("date", (ctx) => ctx.out(new Date().toString()), "date");
cmd("env printenv", (ctx) => Object.entries(ctx.world.env).forEach(([k, v]) => ctx.out(`${k}=${v}`)), "env");
cmd("export", (ctx, args) => { const [k, ...v] = (args[0] || "").split("="); if (k) ctx.world.env[k] = v.join("="); }, "export K=V");
cmd("which", (ctx, args) => {
  if (registry[args[0]]) ctx.out(`/usr/bin/${args[0]}`);
  else { ctx.err(`which: no ${args[0]} in PATH`); return 1; }
}, "which CMD");
cmd("history", (ctx) => ctx.host.history.forEach((h, i) => ctx.out(`  ${i + 1}  ${h}`)), "history");
cmd("clear", (ctx) => { ctx.game.clearTerm(); }, "clear");
cmd("stat", (ctx, args) => {
  const n = getNode(ctx.host, args[0]);
  if (!n) { ctx.err(`stat: cannot stat '${args[0]}'`); return 1; }
  ctx.out(`  File: ${args[0]}\n  Size: ${nodeSize(n)}  ${n.type === "d" ? "directory" : "regular file"}\nAccess: (${n.mode || "-rw-r--r--"})  Uid: ${n.owner || "root"}\nModify: 2026-${n.mtime || "06-10"}`);
}, "stat FILE");

cmd("bash sh", (ctx, args) => {
  const f = args.find((a) => !a.startsWith("-"));
  if (!f) { ctx.err("bash: interactive subshell not needed — you are already in one"); return 1; }
  const n = getNode(ctx.host, f);
  if (!n) { ctx.err(`bash: ${f}: No such file or directory`); return 127; }
  return execScript(ctx.game, ctx.world, n.content, ctx.out);
}, "bash SCRIPT.sh — run a script");

cmd("crontab", (ctx, args) => {
  const who = ctx.sudo ? "root" : ctx.host.user;
  if (args.includes("-l")) {
    const tab = ctx.host.crontabs[who];
    if (!tab) { ctx.err(`no crontab for ${who}`); return 1; }
    tab.split("\n").forEach((l) => ctx.out(l));
  } else if (args.includes("-e")) {
    ctx.game.openEditor(`crontab (${who})`, ctx.host.crontabs[who] || "", (text) => {
      ctx.host.crontabs[who] = text;
      ctx.game.term("crontab: installing new crontab", "t-ok");
      ctx.game.onMutation("crontab", who);
    });
  } else ctx.err("usage: crontab -l | crontab -e");
}, "crontab -l | -e");

cmd("nano vim vi", (ctx, args) => {
  const f = args.find((a) => !a.startsWith("-"));
  if (!f) { ctx.err("usage: nano FILE"); return 1; }
  const abs = resolvePath(ctx.host, f);
  const n = getNode(ctx.host, abs);
  if (n && n.type === "d") { ctx.err(`${f} is a directory`); return 1; }
  ctx.game.openEditor(abs, n ? n.content : "", (text) => {
    writeFile(ctx.host, abs, text);
    ctx.game.term(`[ wrote ${abs} ]`, "t-ok");
    ctx.game.onMutation("edit", abs);
  });
}, "nano|vim FILE — opens editor");

/* ---------- systemd / logs ---------- */
cmd("systemctl", (ctx, args) => {
  const sub = args[0];
  const name = (args[1] || "").replace(".service", "");
  const svcs = ctx.host.services;
  if (sub === "daemon-reload") { ctx.world.flags.daemonReloaded = true; ctx.game.onMutation("daemon-reload", ""); return 0; }
  if (sub === "list-units") {
    Object.entries(svcs).forEach(([n, s]) =>
      ctx.out(`${(n + ".service").padEnd(24)} loaded ${s.active ? "active running" : "failed failed"}  ${s.desc}`, s.active ? "" : "t-err"));
    return 0;
  }
  if (!name) { ctx.err("systemctl: missing unit name"); return 1; }
  const s = svcs[name];
  if (!s) { ctx.err(`Unit ${name}.service could not be found.`); return 4; }
  if (sub === "status") {
    ctx.out(`● ${name}.service - ${s.desc}`);
    ctx.out(`     Loaded: loaded (/etc/systemd/system/${name}.service; ${s.enabled ? "enabled" : "disabled"})`);
    if (s.active) {
      ctx.out(`     Active: active (running) since Tue; 3h ago`, "t-ok");
      ctx.out(`   Main PID: ${s.pid} (${name})`);
      ctx.out(`     Memory: ${s.mem}`);
    } else {
      ctx.out(`     Active: failed (Result: ${s.failReason || "exit-code"})`, "t-err");
      s.journal.slice(-3).forEach((l) => ctx.out("   " + l, "t-dim"));
    }
    return s.active ? 0 : 3;
  }
  if (sub === "restart" || sub === "start") {
    if (!ctx.sudo) { ctx.err(`Failed to ${sub} ${name}.service: Access denied (try sudo)`); return 1; }
    const result = ctx.game.tryStartService(name, s);
    if (result === true) {
      s.active = true;
      ctx.game.onMutation("svc-start", name);
    } else {
      s.active = false;
      ctx.err(`Job for ${name}.service failed. See "systemctl status ${name}" and "journalctl -xeu ${name}".`);
      if (result) s.journal.push(result);
      return 1;
    }
    return 0;
  }
  if (sub === "stop") {
    if (!ctx.sudo) { ctx.err("Access denied (try sudo)"); return 1; }
    s.active = false;
    ctx.game.onMutation("svc-stop", name);
    return 0;
  }
  if (sub === "enable") { s.enabled = true; ctx.out(`Created symlink /etc/systemd/system/multi-user.target.wants/${name}.service`); ctx.game.onMutation("svc-enable", name); return 0; }
  if (sub === "disable") { s.enabled = false; return 0; }
  ctx.err(`systemctl: unknown subcommand '${sub}'`);
  return 1;
}, "systemctl status|start|stop|restart|enable|daemon-reload UNIT");

cmd("service", (ctx, args) => {
  return registry["systemctl"].fn(ctx, [args[1], args[0]]);
}, "service NAME action");

cmd("journalctl", (ctx, args) => {
  const uIdx = Math.max(args.indexOf("-u"), args.indexOf("-xeu"), args.indexOf("-eu"));
  const name = uIdx >= 0 ? (args[uIdx + 1] || "").replace(".service", "") : null;
  if (name) {
    const s = ctx.host.services[name];
    if (!s) { ctx.err(`No journal entries for unit ${name}`); return 1; }
    (s.journal.length ? s.journal : ["-- No entries --"]).forEach((l) =>
      ctx.out(l, /error|fail|fatal/i.test(l) ? "t-err" : ""));
  } else {
    Object.entries(ctx.host.services).forEach(([n, s]) =>
      s.journal.slice(-3).forEach((l) => ctx.out(`${n}: ${l}`, /error|fail/i.test(l) ? "t-err" : "")));
  }
}, "journalctl -u UNIT [-xe]");

cmd("dmesg", (ctx) => {
  (ctx.world.flags.dmesg || ["[    0.000000] Linux version 6.1.0-18-amd64"]).forEach((l) =>
    ctx.out(l, /oom|kill|error/i.test(l) ? "t-err" : ""));
}, "dmesg");

cmd("logrotate", (ctx, args) => {
  ctx.out("logrotate: rotating logs per /etc/logrotate.conf", "t-dim");
  ctx.game.onMutation("logrotate", "");
}, "logrotate");

/* ---------- network ---------- */
cmd("ping", (ctx, args) => {
  const target = args.filter((a) => !a.startsWith("-"))[0];
  if (!target) { ctx.err("ping: usage error"); return 2; }
  const res = ctx.game.netResolve(target);
  if (!res.resolves) { ctx.err(`ping: ${target}: Name or service not known`); return 2; }
  if (!res.reachable) {
    ctx.out(`PING ${target} (${res.ip}) 56(84) bytes of data.`);
    ctx.out(`--- ${target} ping statistics ---\n3 packets transmitted, 0 received, 100% packet loss`, "t-err");
    return 1;
  }
  ctx.out(`PING ${target} (${res.ip}) 56(84) bytes of data.`);
  for (let i = 1; i <= 3; i++) ctx.out(`64 bytes from ${res.ip}: icmp_seq=${i} ttl=63 time=${(Math.random() * 2 + 0.4).toFixed(1)} ms`);
  ctx.out(`--- ${target} ping statistics ---\n3 packets transmitted, 3 received, 0% packet loss`, "t-ok");
}, "ping HOST");

cmd("dig nslookup", (ctx, args) => {
  const target = args.filter((a) => !a.startsWith("-") && !a.startsWith("@") && !["A", "CNAME", "MX", "TXT"].includes(a))[0];
  if (!target) { ctx.err("dig: no domain given"); return 1; }
  const rec = ctx.world.dns[target];
  ctx.out(`; <<>> DiG 9.18 <<>> ${target}`);
  if (!rec) {
    ctx.out(`;; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN`, "t-err");
    ctx.out(`;; ANSWER SECTION: (empty)`, "t-dim");
    return 1;
  }
  ctx.out(`;; ->>HEADER<<- opcode: QUERY, status: NOERROR`);
  ctx.out(`;; ANSWER SECTION:`);
  for (const [type, val] of Object.entries(rec))
    ctx.out(`${target.padEnd(24)} 300 IN ${type.padEnd(6)} ${val}`, "t-info");
}, "dig DOMAIN");

cmd("curl wget", (ctx, args) => {
  const url = args.filter((a) => !a.startsWith("-"))[0];
  if (!url) { ctx.err("curl: no URL specified"); return 2; }
  const headOnly = args.includes("-I") || args.includes("--head");
  const res = ctx.game.httpRequest(url);
  if (res.error) { ctx.err(`curl: (${res.errno || 7}) ${res.error}`); return res.errno || 7; }
  if (headOnly || args.includes("-v") || args.includes("-i")) {
    ctx.out(`HTTP/1.1 ${res.code} ${res.code === 200 ? "OK" : res.code === 502 ? "Bad Gateway" : res.code === 503 ? "Service Unavailable" : res.code === 301 ? "Moved Permanently" : "Error"}`, res.code < 400 ? "t-ok" : "t-err");
    ctx.out(`server: nginx\ncontent-type: ${res.type || "text/html"}`);
    if (res.headers) Object.entries(res.headers).forEach(([k, v]) => ctx.out(`${k}: ${v}`));
  }
  if (!headOnly && res.body) res.body.split("\n").forEach((l) => ctx.out(l, res.code >= 400 ? "t-err" : ""));
}, "curl [-I] URL");

cmd("ss netstat", (ctx, args) => {
  ctx.out("State    Recv-Q  Send-Q  Local Address:Port   Process");
  for (const p of ctx.host.ports)
    ctx.out(`LISTEN   0       128     0.0.0.0:${String(p.port).padEnd(13)} users:(("${p.proc}"))`);
}, "ss -tlnp");

cmd("ip ifconfig", (ctx, args) => {
  ctx.out(`1: lo: <LOOPBACK,UP> inet 127.0.0.1/8`);
  ctx.out(`2: eth0: <BROADCAST,UP> inet ${ctx.host.ip}/24`, "t-info");
}, "ip a");

cmd("nc", (ctx, args) => {
  const clean = args.filter((a) => !a.startsWith("-"));
  const [target, port] = clean;
  const res = ctx.game.netResolve(target);
  const open = res.reachable && ctx.game.portOpen(target, parseInt(port));
  if (open) ctx.out(`Connection to ${target} ${port} port [tcp/*] succeeded!`, "t-ok");
  else { ctx.err(`nc: connect to ${target} port ${port} (tcp) failed: Connection refused`); return 1; }
}, "nc -zv HOST PORT");

cmd("traceroute", (ctx, args) => {
  ctx.out(`traceroute to ${args[0]}, 30 hops max`);
  ctx.out(` 1  gateway (10.0.1.1)  0.4 ms\n 2  100.64.0.1  1.2 ms\n 3  ${args[0]}  2.1 ms`);
}, "traceroute HOST");

cmd("iptables ufw", (ctx, args) => {
  if (!ctx.sudo) { ctx.err("Permission denied (you must be root)"); return 1; }
  ctx.game.onMutation("firewall", args.join(" "));
  ctx.out("(firewall rules updated)", "t-dim");
}, "iptables/ufw — firewall");

/* ---------- ssh ---------- */
cmd("ssh", (ctx, args) => {
  const target = args.filter((a) => !a.startsWith("-"))[0];
  if (!target) { ctx.err("usage: ssh [user@]host"); return 1; }
  const hostname = target.includes("@") ? target.split("@")[1] : target;
  const w = ctx.world;
  const found = Object.values(w.hosts).find((h) => h.name === hostname || h.ip === hostname);
  if (!found) { ctx.err(`ssh: Could not resolve hostname ${hostname}: Name or service not known`); return 255; }
  if (!found.reachable) { ctx.err(`ssh: connect to host ${hostname} port 22: Connection timed out`); return 255; }
  if (found.sshBlocked) { ctx.err(`${hostname}: Permission denied (publickey).`); ctx.game.onMutation("ssh-denied", hostname); return 255; }
  w.sshStack.push(w.cur);
  w.cur = Object.keys(w.hosts).find((k) => w.hosts[k] === found);
  ctx.out(`Welcome to ${found.name} (Ubuntu 22.04 LTS)`, "t-dim");
  ctx.game.onMutation("ssh", found.name);
}, "ssh HOST — jump to another machine");

cmd("exit logout", (ctx) => {
  const w = ctx.world;
  if (w.sshStack.length) {
    w.cur = w.sshStack.pop();
    ctx.out("logout", "t-dim");
    ctx.out(`Connection closed.`, "t-dim");
  } else ctx.out("(this is your main session — nowhere to exit to)", "t-dim");
}, "exit — leave ssh session");

cmd("scp", (ctx, args) => {
  ctx.out("(scp simulated: use ssh + nano on the target instead)", "t-dim");
}, "scp");

/* ---------- certs ---------- */
cmd("openssl", (ctx, args) => {
  if (args[0] === "x509") {
    const fIdx = args.indexOf("-in");
    const f = fIdx >= 0 ? args[fIdx + 1] : null;
    const n = f && getNode(ctx.host, f);
    if (!n) { ctx.err(`Can't open ${f || "certificate"} for reading`); return 1; }
    const m = n.content.match(/notAfter=(.*)/);
    const expiry = m ? m[1] : "Jun 10 03:22:11 2026 GMT";
    const ts = Date.parse(expiry.replace(" GMT", ""));
    const expired = !isNaN(ts) ? ts < Date.parse("Jun 11 2026") : (ctx.world.flags.certExpired && !ctx.world.flags.certRenewed);
    if (args.includes("-enddate") || args.includes("-dates") || args.includes("-text")) {
      ctx.out(`notAfter=${expiry}`, expired ? "t-err" : "t-ok");
      if (expired) ctx.out("(certificate has EXPIRED)", "t-err");
    } else ctx.out("usage: openssl x509 -enddate -noout -in CERT");
    return 0;
  }
  if (args[0] === "s_client") {
    const expired = ctx.world.flags.certExpired && !ctx.world.flags.certRenewed;
    ctx.out(expired ? "verify error:num=10:certificate has expired" : "Verification: OK", expired ? "t-err" : "t-ok");
    return 0;
  }
  ctx.err("openssl: supported here: x509, s_client");
  return 1;
}, "openssl x509 -enddate -noout -in CERT");

cmd("certbot", (ctx, args) => {
  if (!ctx.sudo) { ctx.err("certbot: error: insufficient privileges (try sudo)"); return 1; }
  const r = ctx.game.certbotRun(args);
  r.lines.forEach((l) => ctx.out(l.text, l.cls));
  return r.code;
}, "certbot renew");

/* ---------- package mgmt (flavor) ---------- */
cmd("apt apt-get yum dnf", (ctx, args) => {
  if (!ctx.sudo) { ctx.err("E: Could not open lock file - open (13: Permission denied)"); return 100; }
  const pkg = args[1];
  ctx.out(`Reading package lists... Done`);
  ctx.out(`${pkg || "packages"} is already the newest version.`, "t-dim");
}, "apt install PKG");

/* ---------- help / man ---------- */
cmd("help", (ctx) => {
  ctx.out("FIELD MANUAL — every command operates on the live simulated world", "t-info");
  ctx.out("");
  const groups = {
    "files": "ls cd cat nano find du df grep tail head rm mv cp chmod touch mkdir sed awk wc sort",
    "system": "systemctl journalctl ps top free kill crontab bash dmesg uptime history",
    "network": "ping curl dig ss ip nc traceroute ssh exit",
    "docker": "docker docker-compose",
    "k8s": "kubectl",
    "git/ci": "git gh",
    "cloud": "aws terraform ansible ansible-playbook",
    "certs": "openssl certbot",
    "other": "man sudo clear env export",
  };
  for (const [g, cmds] of Object.entries(groups)) ctx.out(`  ${g.padEnd(9)} ${cmds}`, "t-dim");
  ctx.out("");
  ctx.out("`man CMD` shows usage. `hint` costs points but un-sticks you.", "t-info");
}, "help");

cmd("man", (ctx, args) => {
  const e = registry[args[0]];
  if (!e) { ctx.err(`No manual entry for ${args[0]}`); return 16; }
  ctx.out(`${args[0].toUpperCase()}(1)`, "t-info");
  ctx.out("  " + (e.help || "no help available"));
}, "man CMD");

cmd("hint", (ctx) => { ctx.game.giveHint(); }, "hint — costs 10 pts");
