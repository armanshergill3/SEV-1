/* 30 drill templates × seeded randomization = 100+ distinct practice
 * scenarios. Each build(r) gets a seeded RNG so the same seed always
 * produces the identical drill (daily drills, replays). */
import {
  makeWorld, makeHost, makeRepo, makeContainer, makePod, baseFs, dir, file, svc,
  getNode, pushAlert,
} from "./world.js";

export function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
export function rngTools(seed) {
  const f = mulberry32(seed);
  return {
    f,
    int: (a, b) => a + Math.floor(f() * (b - a + 1)),
    pick: (arr) => arr[Math.floor(f() * arr.length)],
    hex: (n = 7) => Math.floor(f() * 16 ** n).toString(16).padStart(n, "0"),
  };
}

const W = (hosts, extra = {}) => makeWorld({ hosts, dns: { "shipfa.st": { A: "203.0.113.10" } }, ...extra });
const okHttp = { httpRequest: () => ({ code: 200, body: "ok" }) };

export const DRILL_TEMPLATES = [

/* ============ files & text ============ */
{
  id: "disk-runaway", domain: "files & text", diff: 1, par: 180, tags: ["df", "du", "find", "rm"],
  title: "Disk almost full — find and free",
  build(r) {
    const dirName = r.pick(["app", "worker", "ingest", "billing"]);
    const fname = r.pick(["debug", "trace", "requests", "events"]) + ".log";
    const sizeG = r.int(9, 22);
    const total = r.pick([30, 40, 60]);
    const fs = baseFs("you", { varlog: { [dirName]: dir({ [fname]: file("spam\n".repeat(8), { size: sizeG * 1e9, owner: "root" }) }) } });
    const h = makeHost("box-1", { fs, disks: [{ mount: "/", fs: "/dev/vda1", sizeG: total, usedG: total * 0.97 }], services: {} });
    return {
      brief: `Alert: root disk at 97% on box-1. Find the culprit and free space below 70%. (Hint family: df/du/find)`,
      world: W({ "box-1": h }),
      comps: () => [{ name: `disk ${Math.round((h.disks[0].usedG / total) * 100)}%`, st: h.disks[0].usedG / total > 0.85 ? "down" : "up" }],
      goals: [
        { text: `Locate the runaway file (it's ${sizeG}G)`, check: (w, g) => g.flag("found") },
        { text: "Free the disk below 70%", check: () => h.disks[0].usedG / total < 0.7 },
      ],
      hooks: { ...okHttp, onMutation(k, d, w, g) { if ((k === "rm" || k === "truncate") && d.includes(fname)) g.setFlag("found"); } },
      after: (g, line) => { if (/find|du/.test(line)) g.setFlag("found"); },
      hints: [`du -h /var/log, then find / -size +1G -type f`, `sudo rm /var/log/${dirName}/${fname}`],
    };
  },
},
{
  id: "perm-script", domain: "files & text", diff: 1, par: 150, tags: ["chmod", "ls", "bash"],
  title: "Script won't run — permissions",
  build(r) {
    const sname = r.pick(["deploy", "rotate", "sync", "warmup"]) + ".sh";
    const fs = baseFs("you", { opt: { bin: dir({ [sname]: file("#!/bin/bash\necho all systems go", { mode: "-rw-r--r--" }) }) } });
    const h = makeHost("box-1", { fs, services: {} });
    return {
      brief: `Ops needs /opt/bin/${sname} runnable and run once. It currently isn't executable.`,
      world: W({ "box-1": h }),
      comps: () => [{ name: sname, st: getNode(h, `/opt/bin/${sname}`)?.mode.includes("x") ? "up" : "warn" }],
      goals: [
        { text: "Make the script executable", check: () => (getNode(h, `/opt/bin/${sname}`)?.mode || "").includes("x") },
        { text: "Run it successfully", check: (w, g) => g.flag("ran") },
      ],
      hooks: { ...okHttp },
      after: (g, line, code) => { if (line.includes(sname) && /^(sudo )?(bash|\/opt)/.test(line.trim()) && code === 0) g.setFlag("ran"); },
      hints: [`chmod +x /opt/bin/${sname}`, `bash /opt/bin/${sname}`],
    };
  },
},
{
  id: "config-needle", domain: "files & text", diff: 2, par: 240, tags: ["grep", "sed", "cat"],
  title: "One wrong value in a config farm",
  build(r) {
    const key = r.pick(["timeout_ms", "max_conns", "retry_limit", "pool_size"]);
    const bad = r.int(1, 9);
    const good = r.int(100, 900);
    const files = {};
    const names = ["api.conf", "worker.conf", "cache.conf", "queue.conf", "mailer.conf"];
    const target = r.pick(names);
    for (const n of names) files[n] = file(`# ${n}\nlog_level = info\n${key} = ${n === target ? bad : good}\nregion = us-east-1`);
    const fs = baseFs("you", { etc: { appd: dir(files) } });
    const h = makeHost("box-1", { fs, services: {} });
    return {
      brief: `The app times out. Somewhere in /etc/appd/ one file sets ${key} to a tiny value. Find it (grep) and set it to ${good}.`,
      world: W({ "box-1": h }),
      comps: () => [{ name: "appd configs", st: (getNode(h, `/etc/appd/${target}`)?.content || "").includes(`${key} = ${good}`) ? "up" : "warn" }],
      goals: [
        { text: `Find which file has the bad ${key}`, check: (w, g) => g.flag("found") },
        { text: `Set it to ${good}`, check: () => (getNode(h, `/etc/appd/${target}`)?.content || "").includes(`${key} = ${good}`) },
      ],
      hooks: { ...okHttp },
      after: (g, line) => { if (/grep/.test(line) && line.includes(key)) g.setFlag("found"); },
      hints: [`grep ${key} /etc/appd/*.conf — or grep per file`, `sed -i 's/${key} = ${bad}/${key} = ${good}/' /etc/appd/${target}`],
    };
  },
},

/* ============ bash & cron ============ */
{
  id: "script-badpath", domain: "system & services", diff: 2, par: 240, tags: ["bash", "sed", "mkdir"],
  title: "Backup script writes into the void",
  build(r) {
    const wrongDir = r.pick(["/backup", "/data/bk", "/mnt/backups"]);
    const fs = baseFs("you", { opt: { scripts: dir({ "backup.sh": file(`#!/bin/bash\npg_dump appdb > ${wrongDir}/app.sql\necho done`) }) } });
    const h = makeHost("box-1", { fs, services: {} });
    return {
      brief: `backup.sh has failed silently for days — it writes to ${wrongDir} which doesn't exist. Make it produce a real backup in /var/backups (or create the dir).`,
      world: W({ "box-1": h }),
      comps: () => [{ name: "backup file", st: (getNode(h, "/var/backups/app.sql") || getNode(h, wrongDir + "/app.sql")) ? "up" : "down" }],
      goals: [
        { text: "Run it and see the failure", check: (w, g) => g.flag("fail") },
        { text: "Produce a real dump file", check: () => {
            const f = getNode(h, "/var/backups/app.sql") || getNode(h, wrongDir + "/app.sql");
            return f && f.content.includes("PostgreSQL");
          } },
      ],
      hooks: { ...okHttp },
      after: (g, line, code) => { if (/bash .*backup/.test(line) && code !== 0) g.setFlag("fail"); },
      hints: [`bash /opt/scripts/backup.sh — read the error`, `sed -i 's#${wrongDir}#/var/backups#' /opt/scripts/backup.sh (or mkdir -p ${wrongDir})`],
    };
  },
},
{
  id: "cron-fix", domain: "system & services", diff: 1, par: 180, tags: ["crontab"],
  title: "The cron that never fires",
  build(r) {
    const script = r.pick(["healthcheck.sh", "cleanup.sh", "report.sh"]);
    const fs = baseFs("you", { opt: { scripts: dir({ [script]: file("#!/bin/bash\necho ok", { mode: "-rwxr-xr-x" }) }) } });
    const h = makeHost("box-1", { fs, services: {}, crontabs: { root: `0 3 * * * bash /opt/script/${script}` } });
    return {
      brief: `${script} should run nightly but never has. Inspect root's crontab — fix the path typo (the script lives in /opt/scripts/).`,
      world: W({ "box-1": h }),
      comps: () => [{ name: "cron entry", st: (h.crontabs.root || "").includes(`/opt/scripts/${script}`) ? "up" : "warn" }],
      goals: [
        { text: "List root's crontab", check: (w, g) => g.flag("listed") },
        { text: "Fix the script path", check: () => (h.crontabs.root || "").includes(`/opt/scripts/${script}`) },
      ],
      hooks: { ...okHttp },
      after: (g, line) => { if (/crontab -l/.test(line)) g.setFlag("listed"); },
      hints: ["sudo crontab -l, compare with reality", "sudo crontab -e → /opt/script/ → /opt/scripts/"],
    };
  },
},
{
  id: "pipe-count", domain: "files & text", diff: 2, par: 200, tags: ["grep", "wc", "pipes"],
  title: "Pipe practice — count the errors",
  build(r) {
    const n = r.int(7, 31);
    const total = n + r.int(20, 60);
    const lines = [];
    let left = n;
    for (let i = 0; i < total; i++) {
      const isErr = left > 0 && (r.f() < left / (total - i));
      if (isErr) { lines.push(`2026-06-11T10:${10 + (i % 50)}:00 ERROR upstream timeout id=${i}`); left--; }
      else lines.push(`2026-06-11T10:${10 + (i % 50)}:00 info request ok id=${i}`);
    }
    const fs = baseFs("you", { varlog: { "svc": dir({ "svc.log": file(lines.join("\n")) }) } });
    const h = makeHost("box-1", { fs, services: {} });
    return {
      brief: `Management wants THE number: how many ERROR lines are in /var/log/svc/svc.log? Write just the count into /tmp/answer (use pipes + redirection).`,
      world: W({ "box-1": h }),
      comps: () => [{ name: "/tmp/answer", st: getNode(h, "/tmp/answer") ? "up" : "warn" }],
      goals: [
        { text: "Write the exact error count to /tmp/answer", check: () => (getNode(h, "/tmp/answer")?.content || "").trim() === String(n) },
      ],
      hooks: { ...okHttp },
      hints: ["grep ERROR file | wc -l, then add > /tmp/answer", "grep ERROR /var/log/svc/svc.log | wc -l > /tmp/answer"],
    };
  },
},

/* ============ systemd ============ */
{
  id: "unit-typo", domain: "system & services", diff: 2, par: 240, tags: ["systemctl", "journalctl", "nano"],
  title: "Unit file points at a ghost binary",
  build(r) {
    const wrong = r.pick(["/usr/bin/nodejs", "/usr/local/node", "/bin/nodee"]);
    const svcName = r.pick(["api", "worker", "scheduler"]);
    const fs = baseFs("you", { etc: { systemd: dir({ system: dir({ [`${svcName}.service`]: file(`[Service]\nExecStart=${wrong} /srv/app/main.js\nRestart=on-failure`) }) }) } });
    const h = makeHost("box-1", {
      fs,
      services: { [svcName]: svc({ active: false, enabled: false, desc: svcName, journal: [`Unable to locate executable '${wrong}': No such file or directory`, "status=203/EXEC"] }) },
    });
    fs.children.usr.children.bin = dir({ node: file("", { mode: "-rwxr-xr-x" }) });
    return {
      brief: `${svcName}.service won't start after a reboot. Diagnose via journal, fix the unit, reload, start, enable.`,
      world: W({ "box-1": h }),
      comps: () => [{ name: svcName, st: h.services[svcName].active ? "up" : "down" }, { name: "boot-enable", st: h.services[svcName].enabled ? "up" : "warn" }],
      goals: [
        { text: "Fix ExecStart to the real node path", check: () => /ExecStart=\/usr\/bin\/node /.test(getNode(h, `/etc/systemd/system/${svcName}.service`)?.content || "") },
        { text: "daemon-reload + start", check: () => h.services[svcName].active },
        { text: "Enable at boot", check: () => h.services[svcName].enabled },
      ],
      hooks: {
        ...okHttp,
        tryStartService(name, s, w) {
          const unit = getNode(h, `/etc/systemd/system/${svcName}.service`)?.content || "";
          if (!/ExecStart=\/usr\/bin\/node /.test(unit)) return `Unable to locate executable (status=203/EXEC)`;
          if (!w.flags.daemonReloaded) return "unit changed on disk — run systemctl daemon-reload";
          return true;
        },
      },
      hints: ["journalctl -xeu " + svcName, "which node → fix unit → sudo systemctl daemon-reload && sudo systemctl start " + svcName + " && sudo systemctl enable " + svcName],
    };
  },
},
{
  id: "svc-missing-dir", domain: "system & services", diff: 2, par: 200, tags: ["journalctl", "mkdir", "systemctl"],
  title: "Service dies on a missing directory",
  build(r) {
    const dirPath = r.pick(["/var/lib/appdata", "/var/cache/renders", "/srv/spool"]);
    const h = makeHost("box-1", {
      services: { ingest: svc({ active: false, desc: "ingest pipeline", journal: [`ingest[412]: FATAL: cannot open state dir ${dirPath}: No such file or directory`] }) },
    });
    return {
      brief: "The ingest service crashloops. The journal knows exactly why — read it, fix it, start it.",
      world: W({ "box-1": h }),
      comps: () => [{ name: "ingest", st: h.services.ingest.active ? "up" : "down" }],
      goals: [
        { text: "Read the journal", check: (w, g) => g.flag("read") },
        { text: "Create what's missing and start the service", check: () => h.services.ingest.active },
      ],
      hooks: {
        ...okHttp,
        tryStartService: (n, s, w) => getNode(w.hosts["box-1"], dirPath) ? true : `FATAL: cannot open state dir ${dirPath}`,
      },
      after: (g, line) => { if (/journalctl|systemctl status/.test(line)) g.setFlag("read"); },
      hints: ["journalctl -u ingest", `sudo mkdir -p ${dirPath} && sudo systemctl start ingest`],
    };
  },
},
{
  id: "proc-hog", domain: "system & services", diff: 1, par: 150, tags: ["top", "ps", "kill"],
  title: "Something is eating the CPU",
  build(r) {
    const pid = r.int(2000, 8999);
    const evil = r.pick(["minerd --donate", "ffmpeg -loop forever", "node infinite.js", "perl strange.pl"]);
    const h = makeHost("box-1", {
      services: {},
      procs: [
        { pid: 412, user: "root", cpu: 1, mem: 3, cmd: "nginx: master" },
        { pid, user: "www-data", cpu: 97, mem: 22, cmd: evil },
        { pid: 519, user: "postgres", cpu: 2, mem: 11, cmd: "postgres" },
      ],
    });
    return {
      brief: "Load average is through the roof. Find the hog and end it.",
      world: W({ "box-1": h }),
      comps: () => [{ name: "cpu", st: h.procs.some((p) => p.cpu > 90) ? "down" : "up" }],
      goals: [
        { text: "Identify the runaway process", check: (w, g) => g.flag("saw") },
        { text: "Kill it", check: () => !h.procs.some((p) => p.cpu > 90) },
      ],
      hooks: { ...okHttp },
      after: (g, line) => { if (/^(sudo )?(top|htop|ps)/.test(line.trim())) g.setFlag("saw"); },
      hints: ["top (sorted by CPU)", `sudo kill -9 ${pid}`],
    };
  },
},

/* ============ network ============ */
{
  id: "wrong-port", domain: "network", diff: 2, par: 240, tags: ["ss", "nc", "sed", "systemctl"],
  title: "Listening on the wrong port",
  build(r) {
    const want = r.pick([3000, 8080, 9000]);
    const got = want + r.int(1, 3);
    const fs = baseFs("you", { etc: { appd: dir({ "server.conf": file(`bind = 0.0.0.0\nport = ${got}\nworkers = 4`) }) } });
    const h = makeHost("box-1", { fs, services: { appd: svc({ desc: "app server" }) }, ports: [{ port: got, proc: "appd" }] });
    return {
      brief: `The LB health-checks port ${want} but gets connection refused. The app is up — somewhere. Find where it listens, fix the config, restart.`,
      world: W({ "box-1": h }),
      comps: () => [{ name: `:${want}`, st: h.ports.some((p) => p.port === want) ? "up" : "down" }],
      goals: [
        { text: "Discover the actual listening port", check: (w, g) => g.flag("saw") },
        { text: `Make it listen on ${want} (config + restart)`, check: () => h.ports.some((p) => p.port === want) },
      ],
      hooks: {
        ...okHttp,
        tryStartService(n, s, w) {
          const conf = getNode(h, "/etc/appd/server.conf")?.content || "";
          const m = conf.match(/port = (\d+)/);
          h.ports = [{ port: m ? parseInt(m[1]) : got, proc: "appd" }];
          return true;
        },
      },
      after: (g, line) => { if (/ss |netstat|nc /.test(line)) g.setFlag("saw"); },
      hints: ["ss -tlnp shows reality; the config shows intent", `sed -i 's/port = ${got}/port = ${want}/' /etc/appd/server.conf && sudo systemctl restart appd`],
    };
  },
},
{
  id: "dns-upsert", domain: "network", diff: 2, par: 260, tags: ["dig", "aws"],
  title: "Missing DNS record",
  build(r) {
    const sub = r.pick(["api", "app", "ws", "cdn"]) + ".shipfa.st";
    const ip = `203.0.113.${r.int(11, 99)}`;
    const fs = baseFs("you", { srv: { dns: dir({ "record.json": file(`{\n  "Changes": [{\n    "Action": "UPSERT",\n    "ResourceRecordSet": {\n      "Name": "FILL.shipfa.st",\n      "Type": "A",\n      "ResourceRecords": [{ "Value": "0.0.0.0" }]\n    }\n  }]\n}`) }) } });
    const h = makeHost("box-1", { fs, services: {} });
    const world = W({ "box-1": h }, { aws: { instances: [], iamKeys: [], s3: {}, costs: [] } });
    world.dns["www.shipfa.st"] = { A: ip };
    return {
      brief: `${sub} returns NXDOMAIN; mobile clients are down. www points at the right LB. Add the missing A record (template in /srv/dns/record.json, zone Z0423).`,
      world,
      comps: (w) => [{ name: sub, st: w.dns[sub] ? "up" : "down" }],
      goals: [
        { text: "Prove the record is missing (dig)", check: (w, g) => g.flag("dug") },
        { text: `UPSERT ${sub} → the LB IP`, check: (w) => !!w.dns[sub] },
      ],
      hooks: {
        ...okHttp,
        route53Change(args, w, g) {
          const f = args.find((a) => a.startsWith("file://"));
          const body = f ? (getNode(h, f.replace("file://", ""))?.content || "") : args.join(" ");
          if (body.includes(sub) && body.includes(ip)) {
            w.dns[sub] = { A: ip };
            return { code: 0, lines: [{ text: '{ "Status": "INSYNC" }', cls: "t-ok" }] };
          }
          return { code: 254, lines: [{ text: `InvalidChangeBatch: needs Name=${sub} and the LB IP (check www's record)`, cls: "t-err" }] };
        },
      },
      after: (g, line) => { if (line.includes("dig") && line.includes(sub)) g.setFlag("dug"); },
      hints: [`dig ${sub}, then aws route53 list-resource-record-sets`, `edit /srv/dns/record.json (Name=${sub}, Value=${ip}) then aws route53 change-resource-record-sets --hosted-zone-id Z0423 --change-batch file:///srv/dns/record.json`],
    };
  },
},
{
  id: "fw-unblock", domain: "network", diff: 2, par: 220, tags: ["iptables", "curl"],
  title: "Friendly fire — firewall blocks the office",
  build(r) {
    const cidr = `10.${r.int(1, 9)}.0.0/16`;
    const h = makeHost("edge-1", { services: { nginx: svc({ desc: "edge" }) } });
    return {
      brief: `Yesterday's DDoS panic left a DROP rule that also blocks the office network ${cidr}. Customers fine, employees furious. Remove that one rule (iptables -D ...).`,
      world: W({ "edge-1": h }),
      comps: (w) => [{ name: "office access", st: w.flags.unblocked ? "up" : "down" }],
      goals: [
        { text: `Delete the DROP rule for ${cidr}`, check: (w) => !!w.flags.unblocked },
        { text: "Verify with curl", check: (w, g) => g.flag("ok") },
      ],
      hooks: {
        onMutation(k, d, w, g) { if (k === "firewall" && d.includes("-D") && d.includes(cidr)) w.flags.unblocked = true; },
        httpRequest(url, w, g) { if (w.flags.unblocked) { g.setFlag("ok"); return { code: 200, body: "ok" }; } return { error: "Connection timed out", errno: 28 }; },
      },
      hints: ["-A appends a rule, -D deletes the same rule", `sudo iptables -D INPUT -s ${cidr} -j DROP`],
    };
  },
},

/* ============ tls / certs + ssh ============ */
{
  id: "cert-renew", domain: "tls / certs", diff: 1, par: 180, tags: ["openssl", "certbot", "nginx"],
  title: "Expired certificate",
  build(r) {
    const domain = r.pick(["shop", "portal", "status"]) + ".shipfa.st";
    const fs = baseFs("you", { etc: { letsencrypt: dir({ live: dir({ [domain]: dir({ "fullchain.pem": file("notAfter=Jun 09 11:00:00 2026 GMT") }) }) }) } });
    const h = makeHost("edge-1", { fs, services: { nginx: svc({ desc: "edge" }) } });
    return {
      brief: `Browsers scream NOT SECURE on ${domain}. Verify expiry, renew, and make nginx serve the new cert.`,
      world: W({ "edge-1": h }),
      comps: (w) => [{ name: "cert", st: w.flags.renewed && w.flags.reloaded ? "up" : "down" }],
      goals: [
        { text: "Confirm the cert is expired", check: (w, g) => g.flag("checked") },
        { text: "Renew it", check: (w) => !!w.flags.renewed },
        { text: "Reload nginx", check: (w) => !!w.flags.reloaded },
      ],
      hooks: {
        certbotRun(args, w) {
          if (!args.includes("renew")) return { code: 1, lines: [{ text: "try: certbot renew", cls: "t-err" }] };
          w.flags.renewed = true;
          const c = getNode(h, `/etc/letsencrypt/live/${domain}/fullchain.pem`);
          if (c) c.content = "notAfter=Sep 09 11:00:00 2026 GMT";
          return { code: 0, lines: [{ text: "Congratulations, all renewals succeeded", cls: "t-ok" }] };
        },
        onMutation(k, d, w) { if (k === "nginx-reload" && w.flags.renewed) w.flags.reloaded = true; },
        httpRequest(url, w, g) {
          if (url.startsWith("https") && !(w.flags.renewed && w.flags.reloaded)) { g.setFlag("checked"); return { error: "SSL certificate problem: certificate has expired", errno: 60 }; }
          return { code: 200, body: "ok" };
        },
      },
      after: (g, line) => { if (/openssl x509/.test(line)) g.setFlag("checked"); },
      hints: [`openssl x509 -enddate -noout -in /etc/letsencrypt/live/${domain}/fullchain.pem`, "sudo certbot renew && sudo nginx -s reload"],
    };
  },
},
{
  id: "ssh-perms", domain: "tls / certs", diff: 2, par: 260, tags: ["ssh", "chmod", "ls"],
  title: "SSH refuses keys — modes too open",
  build(r) {
    const user = r.pick(["deploy", "ci", "backup"]);
    const fsRemote = baseFs(user, {});
    fsRemote.children.home.children[user] = dir({
      ".ssh": Object.assign(dir({ authorized_keys: file("ssh-ed25519 AAAA... you@laptop", { mode: "-rwxrwxrwx", owner: user }) }), { mode: "drwxrwxrwx", owner: user }),
    });
    const remote = makeHost("target-1", { ip: "10.0.5.9", user, fs: fsRemote, services: {} });
    remote.sshBlocked = true;
    const rescue = Object.assign(makeHost("rescue-1", { ip: "10.0.5.9", user: "root", fs: fsRemote, services: remote.services }), { cwd: "/root" });
    const main = makeHost("box-1", { services: {} });
    return {
      brief: `ssh target-1 → Permission denied (publickey). Someone chmod'd ${user}'s .ssh to 777. Use rescue-1 (provider console), fix modes, prove ssh works.`,
      world: W({ "box-1": main, "target-1": remote, "rescue-1": rescue }, { start: "box-1" }),
      comps: () => [{ name: "target-1 ssh", st: remote.sshBlocked ? "down" : "up" }],
      goals: [
        { text: "Fix .ssh perms (700 dir, 600 key file)", check: () => {
            const d = getNode(remote, `/home/${user}/.ssh`);
            const k = getNode(remote, `/home/${user}/.ssh/authorized_keys`);
            return k?.mode === "-rw-------" && d && !(d.mode || "").endsWith("rwxrwxrwx");
          } },
        { text: "ssh target-1 succeeds", check: (w) => !!w.flags.fixed },
      ],
      hooks: {
        ...okHttp,
        onMutation(k, d, w, g) {
          if (k === "chmod") {
            const dd = getNode(remote, `/home/${user}/.ssh`);
            const kk = getNode(remote, `/home/${user}/.ssh/authorized_keys`);
            if (kk?.mode === "-rw-------" && dd && !(dd.mode || "").endsWith("rwxrwxrwx")) remote.sshBlocked = false;
          }
          if (k === "ssh" && d === "target-1") w.flags.fixed = true;
        },
      },
      hints: ["ssh rescue-1, then ls -la /home/" + user + "/.ssh", `chmod 700 /home/${user}/.ssh && chmod 600 /home/${user}/.ssh/authorized_keys, exit, ssh target-1`],
    };
  },
},
{
  id: "nginx-broken-conf", domain: "tls / certs", diff: 2, par: 220, tags: ["nginx", "nano"],
  title: "nginx -t says no",
  build(r) {
    const bad = r.pick(["listen 80;;", "server_nme example;", "locaton / {"]);
    const fs = baseFs("you", { etc: { nginx: dir({ "nginx.conf": file(`http {\n  server {\n    ${bad}\n    location / { proxy_pass http://127.0.0.1:3000; }\n  }\n}`) }) } });
    const h = makeHost("edge-1", { fs, services: { nginx: svc({ desc: "edge" }) } });
    return {
      brief: "A config edit broke nginx reload. `nginx -t` fails. Find the bad line, fix it, test, reload. (Never reload before -t passes.)",
      world: W({ "edge-1": h }),
      comps: (w) => [{ name: "nginx conf", st: w.flags.confOk ? "up" : "down" }],
      goals: [
        { text: "Make `nginx -t` pass", check: (w) => !!w.flags.confOk },
        { text: "Reload", check: (w) => !!w.flags.reloaded },
      ],
      hooks: {
        ...okHttp,
        nginxTest(w) {
          const c = getNode(h, "/etc/nginx/nginx.conf")?.content || "";
          const broken = /;;|server_nme|locaton/.test(c);
          if (!broken) { w.flags.confOk = true; return { code: 0, lines: [{ text: "nginx: configuration file test is successful", cls: "t-ok" }] }; }
          return { code: 1, lines: [{ text: `nginx: [emerg] invalid directive near "${bad.slice(0, 14)}…"`, cls: "t-err" }] };
        },
        onMutation(k, d, w) { if (k === "nginx-reload" && w.flags.confOk) w.flags.reloaded = true; },
      },
      hints: ["sudo nginx -t names the bad directive", "fix the typo in /etc/nginx/nginx.conf, -t again, then nginx -s reload"],
    };
  },
},

/* ============ docker ============ */
{
  id: "docker-oom", domain: "docker", diff: 2, par: 260, tags: ["docker", "docker-compose", "nano"],
  title: "OOMKilled in a loop",
  build(r) {
    const need = r.pick([512, 768, 1024]);
    const limit = r.pick([128, 256]);
    const cname = r.pick(["api", "worker", "search"]);
    const fs = baseFs("you", { srv: { app: dir({ "docker-compose.yml": file(`services:\n  ${cname}:\n    image: shipfast/${cname}:2.0\n    mem_limit: ${limit}m`) }) } });
    const c = makeContainer(cname, { running: false, oom: true, restarts: r.int(4, 12), memLimit: limit, logs: ["FATAL JavaScript heap out of memory", "container killed: OOMKilled (exit 137)"] });
    const h = makeHost("box-1", { fs, docker: { containers: [c], images: [] }, services: {} });
    return {
      brief: `${cname} restarts forever. Diagnose (logs/inspect), raise the limit to ≥${need}m in the compose file, bring it up.`,
      world: W({ "box-1": h }),
      comps: () => [{ name: cname, st: c.running ? "up" : "down" }],
      goals: [
        { text: "Confirm OOMKilled", check: (w, g) => g.flag("saw") },
        { text: `Raise mem_limit to ≥${need}m and start it`, check: () => c.running },
      ],
      hooks: {
        ...okHttp,
        tryStartContainer(cc, w) {
          const conf = getNode(h, "/srv/app/docker-compose.yml")?.content || "";
          const m = conf.match(/mem_limit:\s*(\d+)m/);
          if (m && parseInt(m[1]) < need) return "OOMKilled (exit 137)";
          return true;
        },
      },
      after: (g, line) => { if (/docker (logs|inspect)/.test(line)) g.setFlag("saw"); },
      hints: [`docker logs ${cname} · docker inspect ${cname}`, `edit compose mem_limit → ${need}m, docker-compose up -d`],
    };
  },
},
{
  id: "docker-env", domain: "docker", diff: 2, par: 240, tags: ["docker", "nano"],
  title: "Container missing an env var",
  build(r) {
    const key = r.pick(["DATABASE_URL", "REDIS_URL", "QUEUE_URL", "API_TOKEN"]);
    const cname = "api";
    const fs = baseFs("you", { srv: { app: dir({ "docker-compose.yml": file(`services:\n  ${cname}:\n    image: shipfast/api:3.1\n    environment:\n      - NODE_ENV=production`) }) } });
    const c = makeContainer(cname, { running: false, restarts: 6, logs: [`FATAL: required env ${key} is not set`, "process exited with code 1"] });
    const h = makeHost("box-1", { fs, docker: { containers: [c], images: [] }, services: {} });
    return {
      brief: `api crashloops after a config refactor. Its logs name a missing environment variable — add it to the compose file and start the stack.`,
      world: W({ "box-1": h }),
      comps: () => [{ name: cname, st: c.running ? "up" : "down" }],
      goals: [
        { text: "Find which env var is missing", check: (w, g) => g.flag("saw") },
        { text: "Add it to compose and start", check: () => c.running },
      ],
      hooks: {
        ...okHttp,
        tryStartContainer(cc, w) {
          const conf = getNode(h, "/srv/app/docker-compose.yml")?.content || "";
          return conf.includes(key + "=") ? true : `required env ${key} is not set`;
        },
      },
      after: (g, line) => { if (/docker logs/.test(line)) g.setFlag("saw"); },
      hints: [`docker logs ${cname}`, `add "- ${key}=postgres://db/prod" under environment:, then docker-compose up -d`],
    };
  },
},
{
  id: "docker-port-clash", domain: "docker", diff: 2, par: 240, tags: ["docker", "ss", "nano"],
  title: "Two containers, one port",
  build(r) {
    const port = r.pick([8080, 3000, 9090]);
    const newPort = port + 1;
    const fs = baseFs("you", { srv: { app: dir({ "docker-compose.yml": file(`services:\n  web:\n    image: shipfast/web:1.0\n    ports:\n      - ${port}:${port}\n  metrics:\n    image: prom/exporter:1.2\n    ports:\n      - ${port}:9100`) }) } });
    const web = makeContainer("web", { ports: `${port}` });
    const metrics = makeContainer("metrics", { running: false, logs: [`Error starting userland proxy: listen tcp4 0.0.0.0:${port}: bind: address already in use`] });
    const h = makeHost("box-1", { fs, docker: { containers: [web, metrics], images: [] }, services: {}, ports: [{ port, proc: "docker-proxy" }] });
    return {
      brief: `The new metrics exporter won't start. Its logs say the port is taken. Give it a free host port (e.g. ${newPort}) and bring it up.`,
      world: W({ "box-1": h }),
      comps: () => [{ name: "web", st: "up" }, { name: "metrics", st: metrics.running ? "up" : "down" }],
      goals: [
        { text: "Diagnose the port conflict", check: (w, g) => g.flag("saw") },
        { text: "Re-map metrics to a free port and start it", check: () => metrics.running },
      ],
      hooks: {
        ...okHttp,
        tryStartContainer(cc, w) {
          if (cc.name !== "metrics") return true;
          const conf = getNode(h, "/srv/app/docker-compose.yml")?.content || "";
          const m = conf.match(/exporter[\s\S]*?- (\d+):9100/);
          if (m && parseInt(m[1]) !== port) return true;
          return `bind: address already in use (0.0.0.0:${port})`;
        },
      },
      after: (g, line) => { if (/docker logs|ss /.test(line)) g.setFlag("saw"); },
      hints: ["docker logs metrics · ss -tlnp", `change metrics ports to "${newPort}:9100", docker-compose up -d`],
    };
  },
},

/* ============ kubernetes ============ */
{
  id: "k8s-secret-key", domain: "kubernetes", diff: 2, par: 280, tags: ["kubectl", "nano"],
  title: "CrashLoop: secret key mismatch",
  build(r) {
    const goodKey = r.pick(["DATABASE_URL", "REDIS_URL", "S3_BUCKET"]);
    const badKey = goodKey.split("_")[0] + "_" + r.pick(["URI", "DSN", "ADDR"]);
    const fs = baseFs("you", { srv: { k8s: dir({ "deployment.yml": file(`kind: Deployment\nmetadata:\n  name: api\nspec:\n  template:\n    spec:\n      containers:\n      - name: api\n        env:\n        - name: ${goodKey}\n          valueFrom:\n            secretKeyRef:\n              name: app-secrets\n              key: ${badKey}`) }) } });
    const h = makeHost("ops-1", { fs, services: {} });
    const k8s = { nodes: [{ name: "node-1", status: "Ready" }], deployments: [{ name: "api", replicas: 2, ready: 0 }], services: [], ingresses: [], secrets: [{ name: "app-secrets", data: 1, keys: [goodKey] }], events: [{ type: "Warning", reason: "CreateContainerConfigError", obj: "pod/api-1", msg: `couldn't find key ${badKey} in Secret default/app-secrets` }], pods: [makePod("api-1", { deployment: "api", ready: false, status: "CrashLoopBackOff", restarts: 7, logs: [`FATAL: env ${goodKey} not set`], events: [`Warning CreateContainerConfigError couldn't find key ${badKey}`] })] };
    return {
      brief: "api pods crashloop after a 'cleanup' PR. Events know why. Fix the manifest, apply, verify pods.",
      world: W({ "ops-1": h }, { k8s }),
      comps: () => [{ name: "api pods", st: k8s.deployments[0].ready >= 2 ? "up" : "down" }],
      goals: [
        { text: "Find the bad secretKeyRef", check: (w, g) => g.flag("saw") },
        { text: "Fix + apply until 2/2 Running", check: () => k8s.deployments[0].ready >= 2 },
      ],
      hooks: {
        ...okHttp,
        kubeApply(content, path, w, g) {
          if (!content.includes(`key: ${goodKey}`)) return { code: 1, lines: [{ text: "applied — pods still reference a missing key", cls: "t-err" }] };
          k8s.deployments[0].ready = 2;
          k8s.pods = [makePod("api-n1", { deployment: "api", logs: ["ok"] }), makePod("api-n2", { deployment: "api", logs: ["ok"] })];
          return { code: 0, lines: [{ text: "deployment.apps/api configured → 2/2 Running", cls: "t-ok" }] };
        },
      },
      after: (g, line) => { if (/kubectl (describe|get events|logs)/.test(line)) g.setFlag("saw"); },
      hints: ["kubectl describe pod api-1 → events", `key: ${badKey} → key: ${goodKey}, kubectl apply -f /srv/k8s/deployment.yml`],
    };
  },
},
{
  id: "k8s-ingress-port", domain: "kubernetes", diff: 2, par: 240, tags: ["kubectl", "curl"],
  title: "502 with healthy pods",
  build(r) {
    const svcPort = r.pick([3000, 8000, 5000]);
    const wrongPort = svcPort + r.int(1, 999);
    const fs = baseFs("you", { srv: { k8s: dir({ "ingress.yml": file(`kind: Ingress\nmetadata:\n  name: main\nspec:\n  rules:\n  - host: shipfa.st\n    http:\n      paths:\n      - backend:\n          service:\n            name: api\n            port:\n              number: ${wrongPort}`) }) } });
    const h = makeHost("ops-1", { fs, services: {} });
    const k8s = { nodes: [], pods: [makePod("api-1", { deployment: "api", logs: [`listening :${svcPort}`] })], deployments: [{ name: "api", replicas: 1, ready: 1 }], services: [{ name: "api", type: "ClusterIP", ip: "10.96.0.7", ports: `${svcPort}/TCP` }], ingresses: [{ name: "main", host: "shipfa.st", address: "203.0.113.10", port: wrongPort }], events: [], secrets: [] };
    return {
      brief: "Edge serves 502 but every pod is green. Trace ingress → service → pod and fix the broken link.",
      world: W({ "ops-1": h }, { k8s }),
      comps: (w) => [{ name: "ingress", st: w.flags.fixed ? "up" : "down" }, { name: "pods", st: "up" }],
      goals: [
        { text: "Spot the port mismatch", check: (w, g) => g.flag("saw") },
        { text: "Fix + apply + curl 200", check: (w, g) => w.flags.fixed && g.flag("ok") },
      ],
      hooks: {
        kubeApply(content, path, w) {
          if (new RegExp(`number:\\s*${svcPort}`).test(content)) { w.flags.fixed = true; return { code: 0, lines: [{ text: "ingress configured", cls: "t-ok" }] }; }
          return { code: 1, lines: [{ text: "applied — port still wrong", cls: "t-err" }] };
        },
        httpRequest(url, w, g) { if (w.flags.fixed) { g.setFlag("ok"); return { code: 200, body: "ok" }; } return { code: 502, body: `502 upstream :${wrongPort} refused` }; },
      },
      after: (g, line) => { if (/kubectl get (svc|ingress)/.test(line)) g.setFlag("saw"); },
      hints: ["kubectl get svc + kubectl get ingress — compare ports", `number: ${wrongPort} → ${svcPort}, apply, curl -I https://shipfa.st`],
    };
  },
},
{
  id: "k8s-scale", domain: "kubernetes", diff: 1, par: 150, tags: ["kubectl"],
  title: "Black Friday needs replicas",
  build(r) {
    const want = r.int(4, 8);
    const k8s = { nodes: [], pods: [makePod("api-1", { deployment: "api" })], deployments: [{ name: "api", replicas: 1, ready: 1 }], services: [], ingresses: [], events: [], secrets: [] };
    const h = makeHost("ops-1", { services: {} });
    return {
      brief: `Marketing bought a Super Bowl ad (kidding — a newsletter mention). Traffic 6x. Scale the api deployment to ${want} replicas.`,
      world: W({ "ops-1": h }, { k8s }),
      comps: () => [{ name: `api x${k8s.deployments[0].replicas}`, st: k8s.deployments[0].replicas >= want ? "up" : "warn" }],
      goals: [{ text: `Scale api to ${want}`, check: () => k8s.deployments[0].replicas >= want }],
      hooks: {
        ...okHttp,
        onMutation(k, d, w, g) {
          if (k === "scale") {
            const [, n] = d.split(":");
            k8s.deployments[0].ready = parseInt(n);
            for (let i = k8s.pods.length; i < parseInt(n); i++) k8s.pods.push(makePod("api-" + (i + 1), { deployment: "api" }));
          }
        },
      },
      hints: ["one command", `kubectl scale deploy/api --replicas=${want}`],
    };
  },
},

/* ============ git & ci ============ */
{
  id: "git-bad-commit", domain: "git & ci", diff: 2, par: 240, tags: ["git"],
  title: "Find and revert the breaking commit",
  build(r) {
    const hash = r.hex(7);
    const author = r.pick(["Marco", "Lena", "Sam"]);
    const msg = r.pick(["perf: cache everything forever", "refactor: simplify retry logic", "feat: smart timeout tuning"]);
    const fs = baseFs("you", { srv: { app: dir({ "server.js": file("// app") }) } });
    const h = makeHost("box-1", { fs, services: {} });
    const world = W({ "box-1": h }, {
      git: makeRepo({ dir: "/srv/app", commits: [
        { h: hash, msg, author: `${author} <x@shipfa.st>`, date: "2 hours ago", diff: ["-  timeout: 30000", "+  timeout: 3  // ms? s? who knows"] },
        { h: r.hex(7), msg: "docs: readme", author: "you <you@shipfa.st>", date: "yesterday", diff: [] },
      ] }),
    });
    return {
      brief: `Prod started timing out ~2 hours ago. Something merged around then. Find the guilty commit and revert it (then push).`,
      world,
      comps: (w) => [{ name: "HEAD", st: w.git.commits[0].msg.startsWith("Revert") ? "up" : "warn" }],
      goals: [
        { text: "Inspect the suspicious commit", check: (w, g) => g.flag("saw") },
        { text: "Revert it and push", check: (w) => w.git.commits[0].msg.startsWith("Revert") && w.flags.pushed },
      ],
      hooks: { ...okHttp, gitPush(ctx, w) { w.flags.pushed = true; ctx.out("[ci] redeploying previous behavior…", "t-ok"); } },
      after: (g, line) => { if (/git (log|show)/.test(line)) g.setFlag("saw"); },
      hints: ["git log --oneline, git show " + hash, `git revert ${hash} && git push`],
    };
  },
},
{
  id: "ci-version", domain: "git & ci", diff: 2, par: 260, tags: ["gh", "git", "nano"],
  title: "CI red: version pin",
  build(r) {
    const oldV = r.pick([12, 14, 16]);
    const newV = r.pick([20, 22]);
    const fs = baseFs("you", { srv: { app: dir({ ".github": dir({ workflows: dir({ "ci.yml": file(`jobs:\n  build:\n    steps:\n      - uses: actions/setup-node@v4\n        with:\n          node-version: ${oldV}\n      - run: npm ci`) }) }) }) } });
    const h = makeHost("box-1", { fs, services: {} });
    const world = W({ "box-1": h }, {
      git: makeRepo({ dir: "/srv/app", commits: [{ h: r.hex(7), msg: "chore: ci tweaks", author: "Marco <m@shipfa.st>", date: "today", diff: [] }] }),
      ci: { runs: [{ status: "failed", title: "chore: ci tweaks", workflow: "ci", branch: "main", age: "1h" }], lastLog: [`error: The engine "node" is incompatible. Expected ">=${newV}". Got "${oldV}"`, "npm ERR! code EBADENGINE"] },
    });
    return {
      brief: `CI is red on main and deploys are blocked. Read the run log, fix the workflow, push, rerun.`,
      world,
      comps: (w) => [{ name: "ci", st: w.ci.runs[0].status === "success" ? "up" : "down" }],
      goals: [
        { text: "Read the CI failure", check: (w, g) => g.flag("saw") },
        { text: "Fix node-version, push, CI green", check: (w) => w.ci.runs[0].status === "success" },
      ],
      hooks: {
        ...okHttp,
        ciRerun(w) {
          const c = getNode(h, "/srv/app/.github/workflows/ci.yml")?.content || "";
          if (new RegExp(`node-version:\\s*${newV}`).test(c) || /node-version:\s*2\d/.test(c)) {
            w.ci.runs.unshift({ status: "success", title: "fix ci", workflow: "ci", branch: "main", age: "0m" });
            return { code: 0, lines: [{ text: "✓ build passed", cls: "t-ok" }] };
          }
          return { code: 1, lines: [{ text: "✗ EBADENGINE again", cls: "t-err" }] };
        },
        gitPush(ctx, w, g) { const res = this.ciRerun(w, g); res.lines.forEach((l) => ctx.out("[push→ci] " + l.text, l.cls)); },
      },
      after: (g, line) => { if (/gh run view/.test(line)) g.setFlag("saw"); },
      hints: ["gh run view", `node-version: ${oldV} → ${newV}, git add/commit/push`],
    };
  },
},
{
  id: "git-secret", domain: "git & ci", diff: 2, par: 240, tags: ["git", "rm", "aws"],
  title: "Secret in the working tree",
  build(r) {
    const keyId = "AKIA" + r.hex(6).toUpperCase() + "EX";
    const fs = baseFs("you", { srv: { app: dir({ ".env": file(`AWS_ACCESS_KEY_ID=${keyId}\nAWS_SECRET_ACCESS_KEY=abc123`), "server.js": file("// app") }) } });
    const h = makeHost("box-1", { fs, services: {} });
    const world = W({ "box-1": h }, {
      git: makeRepo({ dir: "/srv/app", commits: [{ h: r.hex(7), msg: "hotfix: env for deploy", author: "Marco <m@shipfa.st>", date: "1h ago", diff: [`+AWS_ACCESS_KEY_ID=${keyId}`] }] }),
      aws: { instances: [], s3: {}, costs: [], iamKeys: [{ id: keyId, user: "marco-cli", status: "Active", created: "2026-01-01", compromised: true }] },
    });
    return {
      brief: `A .env with a live AWS key got committed an hour ago. Revoke the key, remove the file, commit the removal. (History rewrite is the IRL step 3 — out of scope here.)`,
      world,
      comps: (w) => [{ name: "iam key", st: w.aws.iamKeys.some((k) => k.status === "Active") ? "down" : "up" }, { name: ".env", st: getNode(h, "/srv/app/.env") ? "warn" : "up" }],
      goals: [
        { text: "Revoke the leaked key", check: (w) => !w.aws.iamKeys.some((k) => k.status === "Active") },
        { text: "Remove .env and commit", check: (w) => !getNode(h, "/srv/app/.env") && w.git.commits[0].author.includes("you") },
      ],
      hooks: { ...okHttp },
      hints: [`aws iam delete-access-key --access-key-id ${keyId}`, "rm /srv/app/.env && git add . && git commit -m 'remove secret'"],
    };
  },
},

/* ============ aws ============ */
{
  id: "aws-idle", domain: "aws", diff: 1, par: 200, tags: ["aws"],
  title: "Stop the money furnaces",
  build(r) {
    const n = r.int(2, 4);
    const instances = [{ id: "i-prod" + r.hex(4), type: "t3.medium", state: "running", name: "prod-1", az: "us-east-1a" }];
    const ids = [];
    for (let i = 0; i < n; i++) { const id = "i-idle" + r.hex(4); ids.push(id); instances.push({ id, type: "m5.xlarge", state: "running", name: r.pick(["loadtest", "tmp", "experiment", "old-staging"]) + "-" + i, az: "us-east-1b" }); }
    const h = makeHost("box-1", { services: {} });
    const world = W({ "box-1": h }, { aws: { instances, iamKeys: [], s3: {}, costs: [{ service: `EC2 m5.xlarge x${n} (idle)`, amount: n * 138, note: "← doing nothing" }, { service: "EC2 prod", amount: 31 }] } });
    return {
      brief: `Cost alert: ${n} forgotten m5.xlarge boxes burn $${n * 138}/day doing nothing. Find and stop them — and don't touch prod-1.`,
      world,
      comps: (w) => [{ name: "idle boxes", st: w.aws.instances.some((i) => i.name !== "prod-1" && i.state === "running") ? "down" : "up" }],
      goals: [
        { text: "Inventory instances", check: (w, g) => g.flag("saw") },
        { text: "Stop all idle ones (prod untouched)", check: (w) => !w.aws.instances.some((i) => i.name !== "prod-1" && i.state === "running") && w.aws.instances.find((i) => i.name === "prod-1").state === "running" },
      ],
      hooks: {
        ...okHttp,
        awsExtra(args, w, g) {
          if (args[0] === "ec2" && args[1] === "stop-instances") {
            const lines = [];
            for (const id of args.filter((a) => a.startsWith("i-"))) {
              const inst = w.aws.instances.find((x) => x.id === id);
              if (!inst) { lines.push({ text: "NotFound: " + id, cls: "t-err" }); continue; }
              if (inst.name === "prod-1") { lines.push({ text: "⚠ refusing: that's prod", cls: "t-warn" }); g.recklessAction("tried to stop prod"); continue; }
              inst.state = "stopped"; lines.push({ text: `${id} → stopped`, cls: "t-ok" });
            }
            g.onMutation("ec2-stop", "");
            return { code: 0, lines };
          }
          return null;
        },
      },
      after: (g, line) => { if (/describe-instances/.test(line)) g.setFlag("saw"); },
      hints: ["aws ec2 describe-instances", `aws ec2 stop-instances --instance-ids ${ids.join(" ")}`],
    };
  },
},
{
  id: "aws-key-audit", domain: "aws", diff: 1, par: 180, tags: ["aws"],
  title: "Credential audit",
  build(r) {
    const badId = "AKIA" + r.hex(6).toUpperCase() + "ZZ";
    const h = makeHost("box-1", { services: {} });
    const world = W({ "box-1": h }, { aws: { instances: [], s3: {}, costs: [], iamKeys: [
      { id: "AKIA" + r.hex(6).toUpperCase() + "CI", user: "ci-deployer", status: "Active", created: "2026-01-15" },
      { id: badId, user: r.pick(["intern-2024", "old-laptop", "test-key"]), status: "Active", created: "2024-0" + r.int(1, 9) + "-01", compromised: true },
    ] } });
    return {
      brief: "Security review: one IAM key belongs to someone/something that shouldn't exist anymore. Find it (the CreateDate gives it away) and delete it. Keep CI alive.",
      world,
      comps: (w) => [{ name: "iam", st: w.aws.iamKeys.some((k) => k.compromised) ? "warn" : "up" }],
      goals: [
        { text: "Delete the stale key (CI key survives)", check: (w) => !w.aws.iamKeys.some((k) => k.compromised) && w.aws.iamKeys.some((k) => k.user === "ci-deployer") },
      ],
      hooks: { ...okHttp },
      hints: ["aws iam list-access-keys — look at users + dates", `aws iam delete-access-key --access-key-id ${badId}`],
    };
  },
},
{
  id: "aws-asg-calm", domain: "aws", diff: 2, par: 240, tags: ["aws"],
  title: "Autoscaler gone feral",
  build(r) {
    const desired = r.int(24, 48);
    const sane = r.int(4, 8);
    const h = makeHost("box-1", { services: {} });
    const world = W({ "box-1": h }, { aws: { instances: [], iamKeys: [], s3: {}, costs: [{ service: `EC2 c5.large x${desired}`, amount: desired * 25 }], asgs: [{ name: "web-asg", min: 2, max: 50, desired, instances: desired }] } });
    world.flags.alarmFixed = false;
    return {
      brief: `A miswired alarm scaled web-asg to ${desired}. The alarm is already fixed — your job: bring desired to ${sane} and cap max at ${sane * 2}.`,
      world,
      comps: (w) => [{ name: `asg x${w.aws.asgs[0].desired}`, st: w.aws.asgs[0].desired <= sane ? "up" : "down" }],
      goals: [
        { text: "Inspect the ASG", check: (w, g) => g.flag("saw") },
        { text: `desired=${sane}, max=${sane * 2}`, check: (w) => w.aws.asgs[0].desired <= sane && w.aws.asgs[0].max <= sane * 2 },
      ],
      hooks: {
        ...okHttp,
        asgUpdate(args, w, g) {
          const dI = args.indexOf("--desired-capacity"), mI = args.indexOf("--max-size");
          if (dI >= 0) w.aws.asgs[0].desired = parseInt(args[dI + 1]);
          if (mI >= 0) w.aws.asgs[0].max = parseInt(args[mI + 1]);
          w.aws.asgs[0].instances = w.aws.asgs[0].desired;
          g.onMutation("asg", "");
          return { code: 0, lines: [{ text: `web-asg: desired=${w.aws.asgs[0].desired} max=${w.aws.asgs[0].max}`, cls: "t-ok" }] };
        },
      },
      after: (g, line) => { if (/describe-auto-scaling/.test(line)) g.setFlag("saw"); },
      hints: ["aws autoscaling describe-auto-scaling-groups", `aws autoscaling update-auto-scaling-group --auto-scaling-group-name web-asg --desired-capacity ${sane} --max-size ${sane * 2}`],
    };
  },
},

/* ============ terraform & ansible & monitoring ============ */
{
  id: "tf-lock", domain: "terraform & ansible", diff: 1, par: 160, tags: ["terraform"],
  title: "Stale state lock",
  build(r) {
    const lockId = r.hex(8);
    const fs = baseFs("you", { srv: { infra: dir({ "main.tf": file('resource "aws_instance" "prod" {\n  instance_type = "t3.large"\n}') }) } });
    const h = makeHost("box-1", { fs, services: {} });
    const world = W({ "box-1": h }, { tf: { locked: true, lockId, resources: [{ addr: "aws_instance.prod" }] } });
    return {
      brief: "A colleague's terraform apply died with the lock held. Plan is blocked for everyone. Clear it — with the right ID.",
      world,
      comps: (w) => [{ name: "state lock", st: w.tf.locked ? "down" : "up" }],
      goals: [
        { text: "See the lock error (terraform plan)", check: (w, g) => g.flag("saw") },
        { text: "force-unlock with the correct ID", check: (w) => !w.tf.locked },
      ],
      hooks: {
        ...okHttp,
        tfPlan(w, g) {
          if (w.tf.locked) { g.setFlag("saw"); return { code: 1, lines: [{ text: `Error: Error acquiring the state lock\n  ID: ${lockId}\n  Who: marco@laptop`, cls: "t-err" }] }; }
          return { code: 0, lines: [{ text: "No changes.", cls: "t-ok" }] };
        },
      },
      hints: ["the error PRINTS the lock ID — read errors fully", `terraform force-unlock ${lockId}`],
    };
  },
},
{
  id: "ansible-straggler", domain: "terraform & ansible", diff: 3, par: 320, tags: ["ansible", "ansible-playbook", "ssh"],
  title: "Fleet patch with one straggler",
  build(r) {
    const sick = r.int(2, 4);
    const hosts = {};
    const fleet = [];
    for (let i = 1; i <= 4; i++) {
      const full = i === sick;
      hosts[`web-${i}`] = makeHost(`web-${i}`, {
        ip: `10.0.7.1${i}`,
        fs: baseFs("you", full ? { varlog: { junk: dir({ "core.dump": file("", { size: 16e9 }) }) } } : {}),
        disks: full ? [{ mount: "/", fs: "/dev/vda1", sizeG: 20, usedG: 19.8 }] : undefined,
        services: {},
      });
      fleet.push({ name: `web-${i}`, get reachable() { return true; }, patched: false });
    }
    hosts["ops-1"] = makeHost("ops-1", { fs: baseFs("you", { srv: { ansible: dir({ "patch.yml": file("---\n- hosts: web\n  tasks:\n    - apt: name=openssl state=latest") }) } }), services: {} });
    const world = W(hosts, { start: "ops-1", ansible: { hosts: fleet } });
    return {
      brief: `Patch openssl on 4 web hosts. One will fail (apt needs disk). Diagnose it, fix it, re-run to 4/4.`,
      world,
      comps: (w) => w.ansible.hosts.map((hh) => ({ name: hh.name, st: hh.patched ? "up" : "warn" })),
      goals: [
        { text: "Run the playbook, find the failure", check: (w, g) => g.flag("ran") },
        { text: "All 4 patched", check: (w) => w.ansible.hosts.every((hh) => hh.patched) },
      ],
      hooks: {
        ...okHttp,
        playbookRun(content, args, w, g) {
          g.setFlag("ran");
          const lines = [];
          let failed = 0;
          for (const hh of w.ansible.hosts) {
            const hostObj = hosts[hh.name];
            if (hostObj.disks[0].usedG / hostObj.disks[0].sizeG > 0.95) { failed++; lines.push({ text: `fatal: [${hh.name}]: FAILED! apt: No space left on device`, cls: "t-err" }); continue; }
            hh.patched = true;
            lines.push({ text: `changed: [${hh.name}]`, cls: "t-ok" });
          }
          lines.push({ text: `PLAY RECAP ok=${4 - failed} failed=${failed}`, cls: failed ? "t-warn" : "t-ok" });
          g.onMutation("playbook", "");
          return { code: failed ? 2 : 0, lines };
        },
      },
      hints: ["ansible-playbook /srv/ansible/patch.yml — read which host fails and why", `ssh web-${sick}, free the disk (find the big file), exit, re-run`],
    };
  },
},
{
  id: "alert-tune", domain: "terraform & ansible", diff: 2, par: 260, tags: ["nano", "systemctl"],
  title: "Silence the noise, keep the signal",
  build(r) {
    const cpuBad = r.pick([10, 15, 20]);
    const fs = baseFs("you", { etc: { prometheus: dir({ "alerts.yml": file(`groups:\n- name: all\n  rules:\n  - alert: HighCPU\n    expr: cpu_percent > ${cpuBad}\n  - alert: DiskFilling\n    expr: disk_percent > 85`) }) } });
    const h = makeHost("ops-1", { fs, services: { prometheus: svc({ desc: "alerting" }) } });
    const world = W({ "ops-1": h });
    for (let i = 0; i < 7; i++) pushAlert(world, "warn", `HighCPU web-${i % 3}`, `cpu ${cpuBad + i}% > ${cpuBad}%`);
    return {
      brief: `7 CPU alerts firing on normal load (threshold ${cpuBad}%!). Raise it to something meaningful (≥80) and restart prometheus. Keep the disk rule.`,
      world,
      comps: (w) => [{ name: "alert rules", st: w.flags.calm ? "up" : "warn" }],
      goals: [
        { text: "Raise the CPU threshold to ≥80", check: () => /cpu_percent > (8\d|9\d)/.test(getNode(h, "/etc/prometheus/alerts.yml")?.content || "") },
        { text: "Restart prometheus", check: (w) => !!w.flags.calm },
      ],
      hooks: {
        ...okHttp,
        tryStartService(n, s, w) {
          if (n !== "prometheus") return true;
          if (/cpu_percent > (8\d|9\d)/.test(getNode(h, "/etc/prometheus/alerts.yml")?.content || "")) { w.flags.calm = true; w.monitoring.alerts.forEach((a) => (a.active = false)); }
          return true;
        },
      },
      hints: ["nano /etc/prometheus/alerts.yml", "sudo systemctl restart prometheus"],
    };
  },
},

/* ============ database ============ */
{
  id: "db-verify", domain: "database", diff: 1, par: 160, tags: ["psql"],
  title: "Trust, but verify the row count",
  build(r) {
    const n = r.int(10000, 99999);
    const h = makeHost("db-1", { services: { postgres: svc({ desc: "PostgreSQL" }) } });
    const world = W({ "db-1": h });
    world.flags.db = true;
    world.flags.count = n;
    return {
      brief: `After last night's migration, support claims "users are gone". Verify: count the rows in users and write the number to /tmp/rowcount.`,
      world,
      comps: () => [{ name: "postgres", st: "up" }],
      goals: [
        { text: "Query the count", check: (w, g) => g.flag("counted") },
        { text: "Write it to /tmp/rowcount", check: (w) => (getNode(h, "/tmp/rowcount")?.content || "").trim() === String(n) },
      ],
      hooks: {
        ...okHttp,
        sqlQuery(q, w, g) {
          if (/count.*users/i.test(q)) { g.setFlag("counted"); return { code: 0, lines: [{ text: ` count \n-------\n ${n}`, cls: "t-ok" }] }; }
          return { code: 0, lines: [{ text: "(use: select count(*) from users)", cls: "t-dim" }] };
        },
      },
      hints: ["psql -c 'select count(*) from users'", `echo ${"${the number}"} > /tmp/rowcount (or pipe: psql -c '...' | tail -1 > /tmp/rowcount — then check it)`],
    };
  },
},
{
  id: "redis-evict", domain: "database", diff: 2, par: 240, tags: ["nano", "systemctl", "journalctl"],
  title: "Cache full, cache refusing",
  build(r) {
    const cap = r.pick(["32mb", "64mb", "128mb"]);
    const fs = baseFs("you", { etc: { redis: dir({ "redis.conf": file(`maxmemory ${cap}\nmaxmemory-policy noeviction`) }) } });
    const h = makeHost("cache-1", { fs, services: { redis: svc({ desc: "cache", journal: ["OOM command not allowed when used memory > 'maxmemory'"] }) } });
    return {
      brief: `App latency exploded; redis logs say OOM-command-not-allowed. The config caps it at ${cap} with noeviction. Make it cache like it means it (≥1gb, allkeys-lru), restart.`,
      world: W({ "cache-1": h }),
      comps: (w) => [{ name: "redis", st: w.flags.fixed ? "up" : "down" }],
      goals: [
        { text: "Fix maxmemory + eviction policy", check: () => {
            const c = getNode(h, "/etc/redis/redis.conf")?.content || "";
            return /maxmemory\s+(\d+(gb|g))/i.test(c) && /allkeys-lru/.test(c);
          } },
        { text: "Restart redis", check: (w) => !!w.flags.fixed },
      ],
      hooks: {
        ...okHttp,
        tryStartService(n, s, w) {
          const c = getNode(h, "/etc/redis/redis.conf")?.content || "";
          if (/maxmemory\s+(\d+(gb|g))/i.test(c) && /allkeys-lru/.test(c)) { w.flags.fixed = true; return true; }
          return "restarted — but still capped at " + cap;
        },
      },
      hints: ["journalctl -u redis · cat /etc/redis/redis.conf", "maxmemory 2gb / maxmemory-policy allkeys-lru, then restart"],
    };
  },
},
{
  id: "backup-restore", domain: "database", diff: 2, par: 220, tags: ["pg_dump", "ls", "bash"],
  title: "Prove the backup is real",
  build(r) {
    const h = makeHost("db-1", { services: { postgres: svc({ desc: "PostgreSQL" }) } });
    const world = W({ "db-1": h });
    return {
      brief: `Due diligence asks: "show us a backup taken today". There isn't one. Take a real dump of appdb into /var/backups/ and verify it has content (wc/ls).`,
      world,
      comps: () => [{ name: "backup", st: getNode(h, "/var/backups/app.sql")?.content?.includes("PostgreSQL") ? "up" : "down" }],
      goals: [
        { text: "Dump appdb to /var/backups/app.sql", check: () => (getNode(h, "/var/backups/app.sql")?.content || "").includes("PostgreSQL") },
        { text: "Verify it has real content", check: (w, g) => g.flag("verified") },
      ],
      hooks: { ...okHttp },
      after: (g, line) => { if (/(wc|ls|cat|head).*backups/.test(line)) g.setFlag("verified"); },
      hints: ["pg_dump appdb > /var/backups/app.sql", "ls -lh /var/backups && head /var/backups/app.sql"],
    };
  },
},
];
