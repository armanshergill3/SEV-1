/* World model: virtual filesystem, hosts, services, cloud, k8s, git, tf.
 * Every command reads/mutates this state — nothing is scripted output. */

export const dir = (children = {}) => ({ type: "d", children, mode: "rwxr-xr-x", owner: "root" });
export const file = (content = "", o = {}) => ({
  type: "f",
  content,
  size: o.size ?? null,            // byte override for huge files
  mode: o.mode || "-rw-r--r--",
  owner: o.owner || "root",
  mtime: o.mtime || "Jun 10 09:14",
});

/* ---------- path / fs helpers ---------- */
export function resolvePath(host, p) {
  if (!p) return host.cwd;
  if (p === "~") return `/home/${host.user}`;
  if (p.startsWith("~/")) p = `/home/${host.user}/` + p.slice(2);
  if (!p.startsWith("/")) p = host.cwd.replace(/\/$/, "") + "/" + p;
  const parts = p.split("/").filter(Boolean);
  const out = [];
  for (const part of parts) {
    if (part === ".") continue;
    else if (part === "..") out.pop();
    else out.push(part);
  }
  return "/" + out.join("/");
}

export function getNode(host, p) {
  const abs = resolvePath(host, p);
  if (abs === "/") return host.fs;
  let node = host.fs;
  for (const part of abs.split("/").filter(Boolean)) {
    if (!node || node.type !== "d" || !node.children[part]) return null;
    node = node.children[part];
  }
  return node;
}

export function getParent(host, p) {
  const abs = resolvePath(host, p);
  const parts = abs.split("/").filter(Boolean);
  const name = parts.pop();
  return { parent: getNode(host, "/" + parts.join("/")), name };
}

export function writeFile(host, p, content, opts = {}) {
  const { parent, name } = getParent(host, p);
  if (!parent || parent.type !== "d") return false;
  const existing = parent.children[name];
  if (existing && existing.type === "f") {
    existing.content = content;
    existing.size = null;
    existing.mtime = "Jun 11 " + clock();
  } else {
    parent.children[name] = file(content, { mtime: "Jun 11 " + clock(), ...opts });
  }
  return true;
}

export function removeNode(host, p) {
  const { parent, name } = getParent(host, p);
  if (!parent || !parent.children[name]) return null;
  const node = parent.children[name];
  delete parent.children[name];
  return node;
}

export function mkdirp(host, p) {
  const abs = resolvePath(host, p);
  let node = host.fs;
  for (const part of abs.split("/").filter(Boolean)) {
    if (!node.children[part]) node.children[part] = dir();
    node = node.children[part];
    if (node.type !== "d") return false;
  }
  return true;
}

export function nodeSize(node) {
  if (!node) return 0;
  if (node.type === "f") return node.size ?? node.content.length;
  return Object.values(node.children).reduce((a, c) => a + nodeSize(c), 0);
}

export function humanSize(bytes) {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + "G";
  if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + "M";
  if (bytes >= 1e3) return (bytes / 1e3).toFixed(1) + "K";
  return bytes + "";
}

export function clock() {
  const d = new Date();
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

/* ---------- big log generator ---------- */
export function logLines(n, mk) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(mk(i));
  return out.join("\n");
}

/* ---------- service ---------- */
export function svc(o = {}) {
  return {
    active: o.active ?? true,
    enabled: o.enabled ?? true,
    desc: o.desc || "",
    failReason: o.failReason || null,   // shown in status when inactive
    journal: o.journal || [],           // lines for journalctl -u
    pid: o.pid || Math.floor(1000 + Math.random() * 9000),
    mem: o.mem || "42.1M",
  };
}

/* ---------- standard linux skeleton ---------- */
export function baseFs(user, extra = {}) {
  return dir({
    home: dir({ [user]: dir({ ".bashrc": file("export PATH=$PATH:/usr/local/bin\nalias ll='ls -la'"), ...((extra.home) || {}) }) }),
    etc: dir({
      hostname: file("prod-1"),
      hosts: file("127.0.0.1 localhost"),
      passwd: file(`root:x:0:0::/root:/bin/bash\n${user}:x:1000:1000::/home/${user}:/bin/bash\nwww-data:x:33:33::/var/www:/usr/sbin/nologin`),
      ...(extra.etc || {}),
    }),
    var: dir({ log: dir(extra.varlog || {}), www: dir({}), lib: dir({}), backups: dir(extra.backups || {}) }),
    usr: dir({ local: dir({ bin: dir({}) }) }),
    tmp: dir({}),
    opt: dir(extra.opt || {}),
    srv: dir(extra.srv || {}),
    root: dir({}),
    proc: dir({}),
  });
}

/* ---------- host ---------- */
export function makeHost(name, o = {}) {
  const user = o.user || "you";
  return {
    name,
    ip: o.ip || "10.0.1.10",
    user,
    cwd: `/home/${user}`,
    fs: o.fs || baseFs(user),
    services: o.services || {},
    disks: o.disks || [{ mount: "/", fs: "/dev/vda1", sizeG: 40, usedG: 12 }],
    mem: o.mem || { totalM: 2048, usedM: 900 },
    procs: o.procs || [],
    ports: o.ports || [],
    crontabs: o.crontabs || {},
    docker: o.docker || null,    // {containers:[], images:[]}
    reachable: o.reachable ?? true,
    history: [],
  };
}

/* ---------- world ---------- */
export function makeWorld(o = {}) {
  return {
    hosts: o.hosts,
    cur: o.start || Object.keys(o.hosts)[0],
    sshStack: [],
    dns: o.dns || {},
    k8s: o.k8s || null,
    git: o.git || null,
    aws: o.aws || null,
    tf: o.tf || null,
    ansible: o.ansible || null,
    ci: o.ci || null,
    monitoring: o.monitoring || { series: {}, alerts: [] },
    http: o.http || (() => ({ code: 200, body: "ok" })),
    flags: {},
    env: { USER: "you", HOME: "/home/you", PATH: "/usr/bin:/bin:/usr/local/bin", ...(o.env || {}) },
    sudo: false,
  };
}

export const host = (w) => w.hosts[w.cur];

/* ---------- k8s factory ---------- */
export function makePod(name, o = {}) {
  return {
    name,
    ns: o.ns || "default",
    status: o.status || "Running",
    ready: o.ready ?? true,
    restarts: o.restarts || 0,
    age: o.age || "2d",
    node: o.node || "node-1",
    image: o.image || "app:latest",
    env: o.env || {},
    logs: o.logs || [],
    events: o.events || [],
    deployment: o.deployment || null,
    cpu: o.cpu || "12m",
    mem: o.mem || "180Mi",
  };
}

/* ---------- git factory ---------- */
export function makeRepo(o = {}) {
  return {
    branch: o.branch || "main",
    commits: o.commits || [],     // newest first: {h, msg, author, date, files, diff}
    status: o.status || { modified: [], staged: [], untracked: [] },
    stash: [],
    remoteAhead: o.remoteAhead || 0,
    dir: o.dir || "/srv/app",
    pushHook: o.pushHook || null,
  };
}

/* ---------- container factory ---------- */
export function makeContainer(name, o = {}) {
  return {
    id: o.id || Math.random().toString(16).slice(2, 14),
    name,
    image: o.image || "app:latest",
    status: o.status || "Up 3 hours",
    running: o.running ?? true,
    restarts: o.restarts || 0,
    ports: o.ports || "",
    env: o.env || {},
    logs: o.logs || [],
    memLimit: o.memLimit || null,
    oom: o.oom || false,
  };
}

/* ---------- monitoring helpers ---------- */
export function pushAlert(w, sev, name, msg) {
  w.monitoring.alerts.unshift({ sev, name, msg, time: clock(), active: true });
  if (w.monitoring.alerts.length > 12) w.monitoring.alerts.pop();
}
export function resolveAlert(w, name) {
  for (const a of w.monitoring.alerts) if (a.name === name) a.active = false;
}
