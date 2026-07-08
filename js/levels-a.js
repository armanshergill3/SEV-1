/* Levels 1–10: GARAGE (linux/bash) and SEED (git, docker, CI, aws). */
import {
  makeWorld, makeHost, makeRepo, makeContainer, baseFs, dir, file, svc,
  getNode, nodeSize,
} from "./world.js";
import { cmd } from "./shell.js";

/* extra commands some levels need */
cmd("pg_dump", (ctx, args) => {
  const db = args.filter((a) => !a.startsWith("-"))[0];
  if (db !== "appdb") { ctx.err(`pg_dump: error: database "${db || ""}" does not exist`); return 1; }
  ctx.out("--\n-- PostgreSQL database dump\n--\nCREATE TABLE users (id int, email text);\nCOPY users FROM stdin;\n1\tpriya@shipfa.st\n2\tmarco@shipfa.st\n\\.\n-- dump complete");
}, "pg_dump DBNAME — dump database to stdout");

cmd("truncate", (ctx, args) => {
  const f = args.filter((a) => !a.startsWith("-") && !a.startsWith("0")).pop();
  const n = f && getNode(ctx.host, f);
  if (!n) { ctx.err(`truncate: cannot open '${f}'`); return 1; }
  const freed = nodeSize(n);
  n.content = ""; n.size = 0;
  ctx.host.disks[0].usedG = Math.max(0.5, ctx.host.disks[0].usedG - freed / 1e9);
  ctx.game.onMutation("truncate", f);
}, "truncate -s 0 FILE");

const A = (n, mk) => Array.from({ length: n }, (_, i) => mk(i));

export const LEVELS_A = [

/* ================= L1 — DISK FULL ================= */
{
  id: 1, stage: 0, title: "The disk is full and so is your inbox", domain: "linux basics",
  sev: "SEV-1", par: 420,
  brief: "Saturday, 07:14. The site is down. The only server you own has been quietly logging itself to death for weeks. Welcome to being the infra guy.",
  real: { label: "Inspired by the most common first-outage story on r/sysadmin: runaway logs filling /", url: "https://github.com/danluu/post-mortems" },
  hints: [
    "Where does Linux keep logs? `df -h` then `du -h /var/log` will point the way.",
    "`find / -size +1G -type f` finds the monster. `rm` it (sudo) or `truncate -s 0` it.",
    "Space freed? `sudo systemctl restart app`, then `curl -I localhost`. Stop it recurring: `sudo crontab -e` a truncate, or add /etc/logrotate.d/app.",
  ],
  build() {
    const fs = baseFs("you", {
      varlog: {
        "app": dir({ "app.log": file(A(14, (i) => `2026-06-1${i % 9} ERROR retry queue full (attempt ${i})`).join("\n"), { size: 18.4e9, owner: "root" }) }),
        "nginx": dir({ "access.log": file("...", { size: 0.9e9, owner: "root" }), "error.log": file("2026/06/11 07:12:01 [error] upstream timed out", { owner: "root" }) }),
        "syslog": file("Jun 11 07:13:58 prod-1 app[812]: write error: ENOSPC", { size: 0.2e9, owner: "root" }),
      },
      srv: { app: dir({ "server.js": file("// node app"), ".env": file("DATABASE_URL=postgres://localhost/appdb") }) },
    });
    const h = makeHost("prod-1", {
      fs,
      disks: [{ mount: "/", fs: "/dev/vda1", sizeG: 40, usedG: 39.6 }],
      services: {
        nginx: svc({ desc: "A high performance web server" }),
        app: svc({ active: false, desc: "shipfa.st node app", failReason: "exit-code", journal: ["Jun 11 07:13:58 app[812]: Error: ENOSPC: no space left on device, write '/var/log/app/app.log'", "Jun 11 07:13:58 systemd[1]: app.service: Failed with result 'exit-code'."] }),
        postgres: svc({ desc: "PostgreSQL RDBMS" }),
      },
      procs: [{ pid: 412, user: "root", cpu: 1, mem: 4, cmd: "nginx: master" }, { pid: 519, user: "postgres", cpu: 2, mem: 11, cmd: "postgres" }],
      ports: [{ port: 80, proc: "nginx" }, { port: 5432, proc: "postgres" }],
    });
    return {
      world: makeWorld({ hosts: { "prod-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } } }),
      comps: (w) => [
        { name: "shipfa.st", st: h.services.app.active && h.services.nginx.active ? "up" : "down" },
        { name: "nginx", st: h.services.nginx.active ? "up" : "down" },
        { name: "app", st: h.services.app.active ? "up" : "down" },
        { name: "postgres", st: "up" },
        { name: `disk ${Math.round((h.disks[0].usedG / 40) * 100)}%`, st: h.disks[0].usedG / 40 > 0.9 ? "down" : h.disks[0].usedG / 40 > 0.8 ? "warn" : "up" },
      ],
      siteUp: (w) => h.services.app.active && h.services.nginx.active,
      goals: [
        { text: "Free the root disk below 80%", check: () => h.disks[0].usedG / 40 < 0.8 },
        { text: "Get the app service running again", check: () => h.services.app.active },
        { text: "Confirm the site answers (curl)", check: (w, g) => g.flag("curlOk") },
        { text: "Stop it recurring (logrotate config or cron truncate)", check: () =>
            !!getNode(h, "/etc/logrotate.d/app") || /truncate|logrotate/.test(h.crontabs.root || "") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 CRITICAL host=prod-1 check=http status=DOWN for 6m" },
        { at: 5, from: "priya", text: "site's down?? I'm in a coffee shop demoing to an angel investor RIGHT NOW. his coffee is getting cold. FIX IT" },
        { at: 40, from: "marco", text: "not my code btw. I haven't deployed since tuesday. could be... logs? we never set up that rotation thing" },
        { on: "goal:1", from: "priya", text: "IT'S BACK. okay he's reinvesting his coffee money. carry on, hero" },
        { on: "goal:3", from: "marco", text: "logrotate huh. so logs just... rotate now? automatically? wild. anyway I'm pushing friday's branch" },
      ],
      call: { at: 90, who: "priya", text: "Okay the angel literally asked 'is your infrastructure resilient'. The site is a white page. WHAT DO I TELL HIM?", choices: [
        { label: "\"Tell him we detected it in under a minute and the fix is in progress. Which is true.\"", trust: +6, reply: "she repeats it word for word. he nods slowly. you hear him say 'good incident culture'." },
        { label: "\"Tell him it's a planned maintenance window.\"", trust: -6, reply: "he checks your status page. there is no status page. there is no maintenance window. awkward." },
        { label: "\"Hang up, I'm typing.\"", trust: -2, reply: "fair. brutal, but fair. she'll forgive you if it's fast." },
      ] },
      rootCause: {
        q: "What actually took the site down?",
        options: [
          "nginx crashed under load",
          "Application logs filled the root disk until writes failed (no rotation configured)",
          "Postgres ran out of connections",
          "A bad deploy from Marco",
        ], correct: 1,
      },
      hooks: {
        tryStartService(name, s, w) {
          if (name !== "app") return true;
          if (h.disks[0].usedG / 40 > 0.9) return "Jun 11 app[990]: Error: ENOSPC: no space left on device";
          return true;
        },
        httpRequest(url, w, game) {
          if (!h.services.app.active) return { code: 502, body: "<html>502 Bad Gateway — nginx</html>" };
          game.setFlag("curlOk");
          return { code: 200, body: "<html>shipfa.st — ship faster, regret slower</html>" };
        },
      },
      series: { "err %": [82, 90, 95, 100], "req/s": [42, 38, 12, 0] },
    };
  },
},

/* ================= L2 — CERT EXPIRY ================= */
{
  id: 2, stage: 0, title: "The certificate expired at midnight, like Cinderella", domain: "linux / tls",
  sev: "SEV-1", par: 360,
  brief: "Every browser on earth now tells your users the site is dangerous. The cert auto-renew cron that 'definitely existed' definitely does not.",
  real: { label: "Cert expiry is a recurring cause in public postmortems (danluu/post-mortems → config/cert category)", url: "https://github.com/danluu/post-mortems#config-errors" },
  hints: [
    "`curl -I https://shipfa.st` and `openssl x509 -enddate -noout -in /etc/letsencrypt/live/shipfa.st/fullchain.pem`.",
    "`sudo certbot renew` then make nginx pick it up: `sudo nginx -s reload`.",
    "Make it never happen again: `sudo crontab -e` → add a `certbot renew` line.",
  ],
  build() {
    const fs = baseFs("you", {
      etc: {
        letsencrypt: dir({ live: dir({ "shipfa.st": dir({ "fullchain.pem": file("-----BEGIN CERTIFICATE-----\nnotAfter=Jun 10 23:59:59 2026 GMT\n-----END CERTIFICATE-----") }) }) }),
        nginx: dir({ "nginx.conf": file("server {\n  listen 443 ssl;\n  ssl_certificate /etc/letsencrypt/live/shipfa.st/fullchain.pem;\n  location / { proxy_pass http://127.0.0.1:3000; }\n}") }),
      },
    });
    const h = makeHost("prod-1", {
      fs,
      services: { nginx: svc({ desc: "web server" }), app: svc({ desc: "node app" }) },
      ports: [{ port: 443, proc: "nginx" }, { port: 80, proc: "nginx" }, { port: 3000, proc: "node" }],
    });
    return {
      world: makeWorld({ hosts: { "prod-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } }, env: {} }),
      comps: (w) => [
        { name: "tls cert", st: w.flags.certRenewed ? "up" : "down" },
        { name: "nginx", st: "up" }, { name: "app", st: "up" },
        { name: "auto-renew", st: /certbot/.test(h.crontabs.root || "") ? "up" : "warn" },
      ],
      siteUp: (w) => !!(w.flags.certRenewed && w.flags.nginxReloaded),
      goals: [
        { text: "Diagnose: confirm the cert is expired (openssl/curl)", check: (w, g) => g.flag("diagnosed") },
        { text: "Renew the certificate (certbot)", check: (w) => !!w.flags.certRenewed },
        { text: "Reload nginx so it serves the new cert", check: (w) => !!w.flags.nginxReloaded },
        { text: "Add a renewal cron so this never happens again", check: () => /certbot.*renew/.test(h.crontabs.root || "") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 blackbox probe https://shipfa.st — SSL: certificate has expired (x509)" },
        { at: 6, from: "lena", text: "umm every user gets a giant red NOT SECURE page?? my mom sent me a screenshot. MY MOM, " },
        { at: 50, from: "marco", text: "I thought certs renewed themselves?? like, biologically?" },
        { on: "goal:2", from: "lena", text: "padlock is back!! mom says the site is 'safe again', five stars" },
        { on: "goal:3", from: "priya", text: "wrote 'automated certificate management' in the investor update. don't make it a lie again 🙂" },
      ],
      rootCause: { q: "Root cause?", options: [
        "Let's Encrypt had an outage",
        "nginx misconfiguration broke TLS",
        "No automated renewal existed; the 90-day cert simply aged out",
        "DNS pointed at the wrong server",
      ], correct: 2 },
      hooks: {
        certbotRun(args, w, game) {
          if (!args.includes("renew") && !args.includes("certonly")) return { code: 1, lines: [{ text: "certbot: specify a command, e.g. `certbot renew`", cls: "t-err" }] };
          w.flags.certRenewed = true;
          const cert = getNode(h, "/etc/letsencrypt/live/shipfa.st/fullchain.pem");
          if (cert) cert.content = cert.content.replace(/notAfter=.*/, "notAfter=Sep 09 23:59:59 2026 GMT");
          return { code: 0, lines: [
            { text: "Saving debug log to /var/log/letsencrypt/letsencrypt.log", cls: "t-dim" },
            { text: "Renewing an existing certificate for shipfa.st", cls: "" },
            { text: "Congratulations, all renewals succeeded: /etc/letsencrypt/live/shipfa.st/fullchain.pem (success)", cls: "t-ok" },
            { text: "Reminder: nginx is still serving the OLD cert from memory.", cls: "t-warn" },
          ] };
        },
        onMutation(kind, detail, w, game) {
          if (kind === "nginx-reload") {
            if (w.flags.certRenewed) w.flags.nginxReloaded = true;
            else game.term("nginx reloaded — but the cert on disk is still expired.", "t-warn");
          }
        },
        httpRequest(url, w, game) {
          if (url.startsWith("https") && !(w.flags.certRenewed && w.flags.nginxReloaded)) {
            game.setFlag("diagnosed");
            return { error: "SSL certificate problem: certificate has expired", errno: 60 };
          }
          return { code: 200, body: "<html>shipfa.st</html>" };
        },
      },
      series: { "tls errors/s": [0, 14, 38, 41], "req/s": [40, 31, 9, 6] },
    };
  },
},

/* ================= L3 — REBOOT + BROKEN UNIT ================= */
{
  id: 3, stage: 0, title: "The host rebooted. Nothing came back. Naturally.", domain: "systemd",
  sev: "SEV-1", par: 420,
  brief: "Your provider 'performed scheduled maintenance' (rebooted your VPS at 4am). The app didn't start on boot — and when you try, systemd has opinions.",
  real: { label: "Classic 'pet server' failure mode — services never enabled, unit files hand-written at 2am", url: "https://github.com/danluu/post-mortems" },
  hints: [
    "`systemctl status app` and `journalctl -xeu app` — read the actual error.",
    "The ExecStart binary path is wrong. `which node` then `sudo nano /etc/systemd/system/app.service`.",
    "After editing units: `sudo systemctl daemon-reload`, then start, then `enable` it so the NEXT reboot doesn't repeat this level.",
  ],
  build() {
    const fs = baseFs("you", {
      etc: { systemd: dir({ system: dir({ "app.service": file("[Unit]\nDescription=shipfa.st node app\nAfter=network.target\n\n[Service]\nExecStart=/usr/bin/nodejs /srv/app/server.js\nRestart=on-failure\nUser=you\n\n[Install]\nWantedBy=multi-user.target") }) }) },
      srv: { app: dir({ "server.js": file("require('http').createServer().listen(3000)") }) },
    });
    const h = makeHost("prod-1", {
      fs,
      services: {
        nginx: svc({ desc: "web server" }),
        app: svc({ active: false, enabled: false, desc: "shipfa.st node app", failReason: "exit-code", journal: [
          "Jun 11 04:02:11 systemd[1]: Starting shipfa.st node app...",
          "Jun 11 04:02:11 (app)[711]: app.service: Unable to locate executable '/usr/bin/nodejs': No such file or directory",
          "Jun 11 04:02:11 systemd[1]: app.service: Main process exited, code=exited, status=203/EXEC",
        ] }),
        postgres: svc({ desc: "PostgreSQL" }),
      },
    });
    // make `which node` honest
    fs.children.usr.children.bin = dir({ node: file("", { mode: "-rwxr-xr-x" }) });
    return {
      world: makeWorld({ hosts: { "prod-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } } }),
      comps: () => [
        { name: "vps (rebooted)", st: "warn" },
        { name: "nginx", st: h.services.nginx.active ? "up" : "down" },
        { name: "app", st: h.services.app.active ? "up" : "down" },
        { name: "boot-enable", st: h.services.app.enabled ? "up" : "warn" },
      ],
      siteUp: () => h.services.app.active,
      goals: [
        { text: "Find why app.service fails (status / journalctl)", check: (w, g) => g.flag("sawJournal") },
        { text: "Fix the unit file (correct ExecStart binary)", check: () => /ExecStart=\/usr\/bin\/node /.test(getNode(h, "/etc/systemd/system/app.service")?.content || "") },
        { text: "daemon-reload and start the service", check: () => h.services.app.active },
        { text: "Enable it so it survives the next reboot", check: () => h.services.app.enabled },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 prod-1 came back from reboot 04:02 — http check failing since" },
        { at: 8, from: "priya", text: "the provider emailed 'maintenance complete ✅'. complete?? the site is GONE, what did they complete" },
        { at: 60, from: "marco", text: "wait who wrote that systemd unit? ...oh. it was me. at 2am. in the garage era. sorry in advance" },
        { on: "goal:2", from: "priya", text: "back up! also what's a 'daemon' and why did you reload it. actually don't tell me" },
        { on: "goal:3", from: "marco", text: "enabled = starts on boot? so all this time we were one reboot away from... yeah okay. good fix" },
      ],
      rootCause: { q: "Root cause?", options: [
        "The provider broke the network during maintenance",
        "Unit file pointed at a nonexistent binary AND the service was never enabled at boot",
        "Postgres failed to start before the app",
        "Disk corruption from the hard reboot",
      ], correct: 1 },
      hooks: {
        tryStartService(name, s, w) {
          if (name !== "app") return true;
          const unit = getNode(h, "/etc/systemd/system/app.service")?.content || "";
          if (!/ExecStart=\/usr\/bin\/node /.test(unit)) return "Unable to locate executable '/usr/bin/nodejs': No such file or directory (status=203/EXEC)";
          if (!w.flags.daemonReloaded) return "Warning: unit file changed on disk. Run 'systemctl daemon-reload' to reload units.";
          return true;
        },
        onMutation(kind, d, w, game) { if (kind === "daemon-reload") game.term("(units reloaded)", "t-dim"); },
        httpRequest: (url, w, game) => h.services.app.active ? { code: 200, body: "shipfa.st" } : { code: 502, body: "502 Bad Gateway" },
        journalSeen(game) { game.setFlag("sawJournal"); },
      },
      series: { "uptime": [1, 0, 0, 0], "req/s": [38, 0, 0, 0] },
    };
  },
},

/* ================= L4 — BACKUP SCRIPT ================= */
{
  id: 4, stage: 0, title: "Schrödinger's backups", domain: "bash scripting / cron",
  sev: "SEV-2", par: 420,
  brief: "Priya asked 'we have backups, right?' You said 'yes' before checking. The backup cron has been failing silently for 9 days. Make your answer retroactively true.",
  real: { label: "GitLab's 2017 outage postmortem found 5 backup mechanisms, none working — the canonical backup horror story", url: "https://about.gitlab.com/blog/postmortem-of-database-outage-of-january-31/" },
  hints: [
    "Run it yourself: `bash /opt/scripts/backup.sh` — read the error like a detective.",
    "The script writes to /backup which doesn't exist (use /var/backups), and it isn't executable. `nano` or `sed -i` it, then `chmod +x`.",
    "Check the cron too: `sudo crontab -l` — the path has a typo. Fix with `sudo crontab -e`, then prove a backup exists with `ls -lh /var/backups`.",
  ],
  build() {
    const fs = baseFs("you", {
      opt: { scripts: dir({ "backup.sh": file("#!/bin/bash\n# nightly db backup — marco, garage era\npg_dump appdb > /backup/app.sql\necho \"backup done\"") }) },
    });
    const h = makeHost("prod-1", {
      fs,
      services: { postgres: svc({ desc: "PostgreSQL" }), app: svc({ desc: "node app" }), nginx: svc({ desc: "web" }) },
      crontabs: { root: "0 3 * * * bash /opt/script/backup.sh >> /var/log/backup.log 2>&1" },
    });
    return {
      world: makeWorld({ hosts: { "prod-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } } }),
      comps: () => [
        { name: "app", st: "up" }, { name: "postgres", st: "up" },
        { name: "backups", st: getNode(h, "/var/backups/app.sql") ? "up" : "down" },
        { name: "cron", st: /\/opt\/scripts\/backup\.sh/.test(h.crontabs.root || "") ? "up" : "warn" },
      ],
      siteUp: () => true,
      goals: [
        { text: "Run the backup script and witness the failure", check: (w, g) => g.flag("sawFail") },
        { text: "Fix the script (target dir exists / correct path)", check: () => {
            const c = getNode(h, "/opt/scripts/backup.sh")?.content || "";
            return /\/var\/backups\//.test(c) || !!getNode(h, "/backup");
          } },
        { text: "Produce a real backup file (run it successfully)", check: () => {
            const f = getNode(h, "/var/backups/app.sql") || getNode(h, "/backup/app.sql");
            return f && f.content.includes("PostgreSQL database dump");
          } },
        { text: "Fix the cron entry (correct script path)", check: () => /\/opt\/scripts\/backup\.sh/.test(h.crontabs.root || "") },
      ],
      msgs: [
        { at: 1, from: "priya", text: "an investor's lawyer sent a due-diligence checklist. item 14: 'describe your backup and recovery procedures'. describe them. :)" },
        { at: 30, from: "marco", text: "I wrote that backup script! it definitely works. I tested it once. on my laptop. in 2024" },
        { on: "goal:0", from: "marco", text: "'/backup: No such file or directory' ...so where have the backups been going? (narrator: nowhere)" },
        { on: "goal:2", from: "priya", text: "is that a real backup file?? with bytes in it?? frame it" },
        { on: "goal:3", from: "priya", text: "item 14: DESCRIBED. lawyer impressed. he asked if we test restores and I went to a meeting" },
      ],
      rootCause: { q: "Why were there no backups?", options: [
        "pg_dump was broken by a Postgres upgrade",
        "The script wrote to a nonexistent directory, and the cron pointed to a wrong path — both failing silently",
        "Cron daemon wasn't running",
        "Disk was too full to store backups",
      ], correct: 1 },
      hooks: {
        scriptFail(game) { game.setFlag("sawFail"); },
        httpRequest: () => ({ code: 200, body: "shipfa.st" }),
      },
      series: { "backups ok": [0, 0, 0, 0], "days since backup": [7, 8, 9, 9] },
    };
  },
},

/* ================= L5 — SSH LOCKOUT ================= */
{
  id: 5, stage: 0, title: "chmod 777 and the seven deadly sins", domain: "ssh / permissions",
  sev: "SEV-2", par: 420,
  brief: "Marco 'fixed' a deploy permission error on the deploy box with chmod 777. SSH now refuses everyone — sshd considers your security posture personally offensive. Use the provider's rescue console.",
  real: { label: "sshd's StrictModes rejecting world-writable key files is a rite of passage — endless ServerFault threads", url: "https://api.stackexchange.com/2.3/search/advanced?site=serverfault&q=ssh%20permissions%20authorized_keys" },
  hints: [
    "`ssh deploy-1` fails. The rescue console still works: `ssh rescue-1` (provider emergency access).",
    "On the box: `ls -la /home/deploy/.ssh` — 777 everywhere. sshd refuses keys unless `.ssh` is 700 and `authorized_keys` is 600.",
    "`chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys`, then `exit` and `ssh deploy-1` to confirm, and restart the deployer service.",
  ],
  build() {
    const deployFs = baseFs("deploy", {
      home: {},
    });
    deployFs.children.home.children.deploy = dir({
      ".ssh": Object.assign(dir({
        "authorized_keys": file("ssh-ed25519 AAAA...you@laptop", { mode: "-rwxrwxrwx", owner: "deploy" }),
      }), { mode: "drwxrwxrwx", owner: "deploy" }),
    });
    const deploy = makeHost("deploy-1", {
      ip: "10.0.1.20", user: "deploy", fs: deployFs,
      services: { sshd: svc({ desc: "OpenSSH server", journal: ["Jun 11 09:12:44 sshd[1201]: Authentication refused: bad ownership or modes for directory /home/deploy/.ssh"] }), deployer: svc({ active: false, desc: "deploy agent", failReason: "exit-code", journal: ["deployer: cannot pull artifacts: ssh handshake failed"] }) },
    });
    deploy.sshBlocked = true;
    const rescue = Object.assign(makeHost("rescue-1", { ip: "10.0.1.20", user: "root", fs: deployFs, services: deploy.services }), { cwd: "/root" });
    const prod = makeHost("prod-1", { services: { nginx: svc({ desc: "web" }), app: svc({ desc: "app" }) } });
    return {
      world: makeWorld({ hosts: { "prod-1": prod, "deploy-1": deploy, "rescue-1": rescue }, start: "prod-1", dns: { "shipfa.st": { A: "203.0.113.10" } } }),
      comps: () => [
        { name: "prod-1", st: "up" },
        { name: "deploy-1 ssh", st: deploy.sshBlocked ? "down" : "up" },
        { name: "deployer", st: deploy.services.deployer.active ? "up" : "down" },
        { name: "releases", st: deploy.services.deployer.active ? "up" : "warn" },
      ],
      siteUp: () => true,
      goals: [
        { text: "Get into deploy-1 via the rescue console", check: (w) => w.flags.usedRescue },
        { text: "Fix .ssh permissions (700 dir, 600 authorized_keys)", check: () => {
            const sshDir = getNode(deploy, "/home/deploy/.ssh");
            const keys = getNode(deploy, "/home/deploy/.ssh/authorized_keys");
            return sshDir && keys && /rwx------|drwx------/.test(sshDir.mode || "") === false
              ? (sshDir.mode === "-rwxr-xr-x" || sshDir.mode === "drwx------" || sshDir.mode === "-rwx------") && keys.mode === "-rw-------"
              : keys?.mode === "-rw-------" && (sshDir?.mode || "").includes("rwx") && !(sshDir?.mode || "").endsWith("rwx");
          } },
        { text: "Confirm normal ssh works again (ssh deploy-1)", check: (w) => w.flags.sshFixed },
        { text: "Bring the deploy agent back up", check: () => deploy.services.deployer.active },
      ],
      msgs: [
        { at: 1, from: "marco", text: "small thing: I can't ssh to deploy-1 anymore. medium thing: nobody can. large thing: it might be because of me" },
        { at: 12, from: "marco", text: "in my defense, chmod 777 fixed the error message. just... created different, worse error messages" },
        { at: 45, from: "lena", text: "release train is stuck — my fix for the checkout bug is sitting in CI with nowhere to go 🥲" },
        { on: "goal:1", from: "marco", text: "wait sshd REFUSES keys if permissions are too OPEN? security software that punishes generosity. noted forever" },
        { on: "goal:3", from: "lena", text: "deploys flowing again, checkout fix is live. you're getting a hand-drawn medal" },
      ],
      rootCause: { q: "Why did SSH lock everyone out?", options: [
        "The ssh key was deleted",
        "sshd StrictModes rejects world-writable .ssh/authorized_keys — chmod 777 made keys untrusted",
        "fail2ban banned the office IP",
        "sshd crashed",
      ], correct: 1 },
      hooks: {
        onMutation(kind, detail, w, game) {
          if (kind === "ssh" && detail === "rescue-1") w.flags.usedRescue = true;
          if (kind === "chmod") {
            const sshDir = getNode(deploy, "/home/deploy/.ssh");
            const keys = getNode(deploy, "/home/deploy/.ssh/authorized_keys");
            if (keys?.mode === "-rw-------" && sshDir && sshDir.mode !== "drwxrwxrwx" && !(sshDir.mode || "").endsWith("rwxrwxrwx")) {
              deploy.sshBlocked = false;
              game.term("(sshd on deploy-1 will now accept the key — StrictModes satisfied)", "t-dim");
            }
          }
          if (kind === "ssh" && detail === "deploy-1") w.flags.sshFixed = true;
        },
        tryStartService(name) { return true; },
        httpRequest: () => ({ code: 200, body: "shipfa.st" }),
      },
      series: { "deploys/day": [6, 0, 0, 0], "marco apologies": [1, 3, 7, 9] },
    };
  },
},

/* ================= L6 — LEAKED AWS KEYS ================= */
{
  id: 6, stage: 1, title: "The $4,000 commit", domain: "git / cloud security",
  sev: "SEV-1", par: 540,
  brief: "Marco committed a .env to the public repo. Within 19 minutes, scrapers found the AWS keys and launched a fleet of GPU instances mining crypto. The meter is running.",
  real: { label: "Leaked-key cryptomining is so common AWS has a dedicated runbook; scrapers find keys in public repos in minutes (HN: 'My AWS account was hacked')", url: "https://hn.algolia.com/api/v1/search?query=aws%20key%20leaked%20bill&tags=story" },
  hints: [
    "`git log --oneline` then `git show <hash>` — find what was committed. `aws iam list-access-keys` shows the burned key.",
    "Kill the key first, money second: `aws iam delete-access-key --access-key-id AKIA...`. Then `aws ec2 describe-instances` and `aws ec2 terminate-instances --instance-ids i-... i-...`.",
    "Get the secret out of the repo: `rm /srv/app/.env`, then `git add` + `git commit`. (In real life you'd also rewrite history — the quiz will ask.)",
  ],
  build() {
    const fs = baseFs("you", {
      srv: { app: dir({ ".env": file("AWS_ACCESS_KEY_ID=AKIA9X4QQ7EXAMPLE\nAWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI...\nDATABASE_URL=postgres://prod"), "server.js": file("// app") }) },
    });
    const h = makeHost("prod-1", { fs, services: { app: svc({ desc: "app" }), nginx: svc({ desc: "web" }) } });
    const world = makeWorld({
      hosts: { "prod-1": h },
      dns: { "shipfa.st": { A: "203.0.113.10" } },
      git: makeRepo({
        dir: "/srv/app",
        commits: [
          { h: "f3a9c21", msg: "hotfix: add env file so deploy works (sorry, will remove later)", author: "Marco <marco@shipfa.st>", date: "3 hours ago", diff: ["+++ b/.env", "+AWS_ACCESS_KEY_ID=AKIA9X4QQ7EXAMPLE", "+AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI...", "+DATABASE_URL=postgres://prod"] },
          { h: "b21e90d", msg: "feat: pricing page v2", author: "Lena <lena@shipfa.st>", date: "yesterday", diff: [] },
          { h: "9c11a02", msg: "chore: bump deps", author: "Marco <marco@shipfa.st>", date: "2 days ago", diff: [] },
        ],
      }),
      aws: {
        instances: [
          { id: "i-0a1b2c3d", type: "t3.small", state: "running", name: "prod-1", az: "us-east-1a" },
          { id: "i-9f8e7d6c", type: "g4dn.xlarge", state: "running", name: "xmr-node-01", az: "us-east-1b" },
          { id: "i-9f8e7d6d", type: "g4dn.xlarge", state: "running", name: "xmr-node-02", az: "us-east-1c" },
          { id: "i-9f8e7d6e", type: "g4dn.xlarge", state: "running", name: "xmr-node-03", az: "us-east-1b" },
        ],
        iamKeys: [
          { id: "AKIA9X4QQ7EXAMPLE", user: "marco-cli", status: "Active", created: "2025-11-02", compromised: true },
          { id: "AKIA2P7LL0EXAMPLE", user: "ci-deployer", status: "Active", created: "2026-01-15" },
        ],
        s3: { "shipfast-assets": [{ key: "logo.png", size: "14K" }] },
        costs: [
          { service: "EC2 (g4dn.xlarge x3)", amount: 412.0, note: "← not yours" },
          { service: "EC2 (t3.small)", amount: 16.4 },
          { service: "S3", amount: 3.1 },
        ],
      },
    });
    return {
      world,
      comps: (w) => [
        { name: "site", st: "up" },
        { name: "iam key", st: w.aws.iamKeys.some((k) => k.compromised && k.status === "Active") ? "down" : "up" },
        { name: `miners x${w.aws.instances.filter((i) => i.name.startsWith("xmr") && i.state === "running").length}`, st: w.aws.instances.some((i) => i.name.startsWith("xmr") && i.state === "running") ? "down" : "up" },
        { name: "repo secret", st: getNode(h, "/srv/app/.env") ? "warn" : "up" },
      ],
      siteUp: () => true,
      goals: [
        { text: "Find the leak (git log / git show)", check: (w, g) => g.flag("sawCommit") },
        { text: "Revoke the compromised access key", check: (w) => !w.aws.iamKeys.some((k) => k.compromised && k.status === "Active") },
        { text: "Terminate the 3 mining instances", check: (w) => !w.aws.instances.some((i) => i.name.startsWith("xmr") && i.state === "running") },
        { text: "Remove .env from the repo and commit", check: (w) => !getNode(h, "/srv/app/.env") && w.git.commits[0].author.includes("you") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "💸 AWS billing alarm: forecasted spend $4,012 vs budget $310 (1,294%)" },
        { at: 7, from: "priya", text: "AWS says we owe FOUR THOUSAND DOLLARS?? we don't even HAVE four thousand dollars, that's the marketing budget AND the snacks" },
        { at: 20, from: "marco", text: "...I may have committed an env file. it was 1am and the deploy was red and I made a deal with the devil" },
        { on: "goal:1", from: "marco", text: "key deleted. I've printed 'SECRETS DON'T GO IN GIT' and taped it to my monitor. both monitors" },
        { on: "goal:2", from: "priya", text: "miners DEAD. I'm filing an AWS billing dispute with the energy of a thousand lawyers" },
      ],
      call: { at: 120, who: "priya", text: "AWS support is asking if we 'intentionally launched GPU instances in 3 AZs'. What is our official position??", choices: [
        { label: "\"Compromised credentials, already revoked, instances terminated, requesting abuse credit.\"", trust: +7, reply: "she reads it verbatim. support replies 'wow, that's the right answer'. credit likely." },
        { label: "\"Tell them it was a machine learning experiment.\"", trust: -8, reply: "support asks for the ML model. there is no ML model. there is only Monero. claim denied." },
        { label: "\"Blame Marco by name and employee ID.\"", trust: -4, reply: "she refuses. 'blameless postmortems', she says, holding the printout you gave her last month." },
      ] },
      rootCause: { q: "What's the FULL correct remediation (beyond what you did)?", options: [
        "Deleting the key was enough",
        "Revoke key + terminate instances + remove from working tree — and rewrite git history / rotate ALL secrets, since the key lives in old commits forever",
        "Make the repo private and move on",
        "Enable MFA on the root account only",
      ], correct: 1 },
      hooks: {
        onMutation(kind, detail, w, game) {
          if (kind === "git-show-f3a9c21" || (kind === "git-cmd" && /show|log/.test(detail))) game.setFlag("sawCommit");
        },
        gitRead(game) { game.setFlag("sawCommit"); },
        awsExtra(args, w, game) {
          if (args[0] === "ec2" && args[1] === "terminate-instances") {
            const ids = args.filter((a) => a.startsWith("i-"));
            if (!ids.length) return { code: 252, lines: [{ text: "aws: error: --instance-ids required", cls: "t-err" }] };
            const lines = [];
            for (const id of ids) {
              const inst = w.aws.instances.find((x) => x.id === id);
              if (!inst) { lines.push({ text: `InvalidInstanceID.NotFound: ${id}`, cls: "t-err" }); continue; }
              if (inst.name === "prod-1") { lines.push({ text: `⚠ ${id} is prod-1 — refusing would be wise. Terminated anyway? No. (safety: skipped)`, cls: "t-warn" }); game.recklessAction("tried to terminate prod"); continue; }
              inst.state = "terminated";
              lines.push({ text: `${id}  shutting-down → terminated`, cls: "t-ok" });
            }
            game.onMutation("ec2-terminate", ids.join(","));
            return { code: 0, lines };
          }
          return null;
        },
        httpRequest: () => ({ code: 200, body: "shipfa.st" }),
      },
      series: { "$ / hour": [0.4, 5.2, 5.2, 5.3], "gpu instances": [0, 3, 3, 3] },
    };
  },
},

/* ================= L7 — CI BROKEN ================= */
{
  id: 7, stage: 1, title: "Red pipeline, green demo", domain: "ci/cd",
  sev: "SEV-2", par: 420,
  brief: "Every deploy is blocked: CI fails on main. Lena's demo fix is trapped behind it, and the demo is in an hour. The workflow file was last touched by — say it with me — Marco.",
  real: { label: "Broken-CI-blocking-everyone is the most relatable r/devops complaint; node engine mismatches are a top offender", url: "https://hn.algolia.com/api/v1/search?query=github%20actions%20broken&tags=story" },
  hints: [
    "`gh run list` then `gh run view` — read the failing step's log.",
    "The runner uses node 14; the lockfile demands >=20. `nano /srv/app/.github/workflows/deploy.yml` → node-version: 20.",
    "Commit and push the fix (`git add` … `git commit` … `git push`), then `gh run rerun` if needed.",
  ],
  build() {
    const fs = baseFs("you", {
      srv: { app: dir({
        ".github": dir({ workflows: dir({ "deploy.yml": file("name: deploy\non: [push]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 14\n      - run: npm ci\n      - run: npm test\n      - run: ./deploy.sh") }) }),
        "package.json": file('{ "name": "shipfast", "engines": { "node": ">=20" } }'),
        "server.js": file("// app"),
      }) },
    });
    const h = makeHost("prod-1", { fs, services: { app: svc({ desc: "app" }), nginx: svc({ desc: "web" }) } });
    const world = makeWorld({
      hosts: { "prod-1": h },
      dns: { "shipfa.st": { A: "203.0.113.10" } },
      git: makeRepo({ dir: "/srv/app", commits: [
        { h: "77ab1c0", msg: "ci: pin node version for 'stability' ", author: "Marco <marco@shipfa.st>", date: "yesterday", diff: ["--- a/.github/workflows/deploy.yml", "-          node-version: 20", "+          node-version: 14"] },
        { h: "31c9e44", msg: "fix: checkout button dies on safari", author: "Lena <lena@shipfa.st>", date: "2 hours ago", diff: [] },
      ] }),
      ci: {
        runs: [
          { status: "failed", title: "ci: pin node version for…", workflow: "deploy", branch: "main", age: "22h" },
          { status: "failed", title: "fix: checkout button dies…", workflow: "deploy", branch: "main", age: "2h" },
        ],
        lastLog: [
          "▶ Run npm ci",
          "error @shipfast/core@3.1.0: The engine \"node\" is incompatible with this module.",
          "Expected version \">=20\". Got \"14.21.3\"",
          "npm ERR! code EBADENGINE",
          "Error: Process completed with exit code 1.",
        ],
      },
    });
    return {
      world,
      comps: (w) => [
        { name: "site", st: "up" },
        { name: "ci main", st: w.ci.runs[0].status === "success" ? "up" : "down" },
        { name: "deploy queue", st: w.ci.runs[0].status === "success" ? "up" : "warn" },
        { name: "demo T-60m", st: "warn" },
      ],
      siteUp: () => true,
      goals: [
        { text: "Read the failing CI log (gh run view)", check: (w, g) => g.flag("sawCi") },
        { text: "Fix the workflow's node version (>=20)", check: () => /node-version:\s*'?(2\d|3\d)/.test(getNode(h, "/srv/app/.github/workflows/deploy.yml")?.content || "") },
        { text: "Commit & push the fix", check: (w) => w.git.commits[0].author.includes("you") && w.flags.pushed },
        { text: "CI green on main", check: (w) => w.ci.runs[0].status === "success" },
      ],
      msgs: [
        { at: 1, from: "lena", text: "CI has been red for 22 hours?? my safari fix is stuck and the prospect demos ON SAFARI. on purpose. who does that" },
        { at: 15, from: "marco", text: "I pinned node 14 because 20 'felt new'. it came out in 2023, you say? time is fake" },
        { on: "goal:1", from: "marco", text: "node-version twenty. pinning it. tattooing it." },
        { on: "goal:3", from: "lena", text: "GREEN. deploying. demo in 12 min. if this lands I owe you a beverage of unusual size" },
      ],
      rootCause: { q: "Root cause?", options: [
        "GitHub Actions outage",
        "Flaky tests",
        "Workflow pinned node 14 while the project requires >=20 — engine check failed every run",
        "Expired deploy credentials",
      ], correct: 2 },
      hooks: {
        ciSeen(game) { game.setFlag("sawCi"); },
        ciRerun(w, game) {
          const wf = getNode(h, "/srv/app/.github/workflows/deploy.yml")?.content || "";
          if (/node-version:\s*'?(2\d|3\d)/.test(wf)) {
            w.ci.runs.unshift({ status: "success", title: "ci: fix node version", workflow: "deploy", branch: "main", age: "0m" });
            return { code: 0, lines: [{ text: "✓ run queued → build passed in 1m48s (simulated fast-forward)", cls: "t-ok" }] };
          }
          w.ci.lastLog.push("EBADENGINE again — workflow still requests old node");
          return { code: 1, lines: [{ text: "✗ run failed: EBADENGINE (node still <20 in workflow)", cls: "t-err" }] };
        },
        gitPush(ctx, w, game) {
          w.flags.pushed = true;
          const r = this.ciRerun(w, game);
          r.lines.forEach((l) => ctx.out("[push triggered CI] " + l.text, l.cls));
        },
        httpRequest: () => ({ code: 200, body: "shipfa.st" }),
      },
      series: { "ci success %": [100, 0, 0, 0], "blocked PRs": [0, 3, 6, 8] },
    };
  },
},

/* ================= L8 — DOCKER OOM ================= */
{
  id: 8, stage: 1, title: "The container that ate 256 megabytes", domain: "docker",
  sev: "SEV-1", par: 480,
  brief: "The api container is in a restart loop. Marco shipped an in-memory cache feature; the container's memory limit was set in the garage era for a much smaller app.",
  real: { label: "OOMKilled crashloops are a staple of kubernetes-failure-stories and docker postmortems alike", url: "https://raw.githubusercontent.com/hjacobs/kubernetes-failure-stories/master/README.md" },
  hints: [
    "`docker ps -a`, `docker logs api`, `docker inspect api` — look at State.OOMKilled and HostConfig.Memory.",
    "Two valid fixes: raise mem_limit in /srv/app/docker-compose.yml (512m+), or `git revert` Marco's cache commit. Pick one — both are defensible.",
    "Apply with `docker-compose up -d`, verify `docker ps` stays up and `curl -I localhost` is 200.",
  ],
  build() {
    const fs = baseFs("you", {
      srv: { app: dir({
        "docker-compose.yml": file("services:\n  api:\n    image: shipfast/api:2.4.0\n    mem_limit: 256m\n    ports:\n      - 3000:3000\n  redis:\n    image: redis:7\n  proxy:\n    image: nginx:1.25\n    ports:\n      - 80:80"),
        "server.js": file("// app"),
      }) },
    });
    const containers = [
      makeContainer("api", { image: "shipfast/api:2.4.0", running: false, oom: true, restarts: 9, memLimit: 256, ports: "3000", logs: [
        "2026-06-11T10:41:02 info  boot: loading search cache into memory…",
        "2026-06-11T10:41:09 FATAL JavaScript heap out of memory",
        "<--- Last few GCs --->  mark-sweep 243.1 (257.0) MB",
        "container killed: OOMKilled (exit 137)",
      ] }),
      makeContainer("redis", { image: "redis:7", ports: "6379" }),
      makeContainer("proxy", { image: "nginx:1.25", ports: "80" }),
    ];
    const h = makeHost("prod-1", { fs, docker: { containers, images: [{ repo: "shipfast/api", tag: "2.4.0", size: "312MB" }, { repo: "redis", tag: "7", size: "117MB" }, { repo: "nginx", tag: "1.25", size: "187MB" }] }, services: {} });
    const world = makeWorld({
      hosts: { "prod-1": h },
      dns: { "shipfa.st": { A: "203.0.113.10" } },
      git: makeRepo({ dir: "/srv/app", commits: [
        { h: "c4d0e9a", msg: "feat: in-memory search cache (huge speedup!!)", author: "Marco <marco@shipfa.st>", date: "this morning", diff: ["+const CACHE = loadAllProductsIntoRAM(); // ~400MB, worth it"] },
        { h: "8812bb1", msg: "chore: bump base image", author: "you <you@shipfa.st>", date: "last week", diff: [] },
      ] }),
    });
    const api = containers[0];
    return {
      world,
      comps: () => [
        { name: "proxy", st: "up" },
        { name: "api", st: api.running ? "up" : "down" },
        { name: "redis", st: "up" },
        { name: `restarts: ${api.restarts}`, st: api.restarts > 5 ? "warn" : "up" },
      ],
      siteUp: () => api.running,
      goals: [
        { text: "Diagnose the crashloop (logs / inspect → OOMKilled)", check: (w, g) => g.flag("sawOom") },
        { text: "Fix it: raise mem_limit to ≥512m OR revert the cache commit", check: (w) => {
            const compose = getNode(h, "/srv/app/docker-compose.yml")?.content || "";
            const m = compose.match(/mem_limit:\s*(\d+)m/);
            const raised = !m || parseInt(m[1]) >= 512;
            const reverted = w.git.commits[0].msg.startsWith("Revert");
            return raised || reverted;
          } },
        { text: "Bring the stack up (docker-compose up -d)", check: () => api.running },
        { text: "Verify with curl (200 OK)", check: (w, g) => g.flag("curlOk") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 container api restart count 9 in 12m — http checks failing" },
        { at: 10, from: "marco", text: "the cache made search 40x faster on my laptop!! my laptop has 64GB of RAM. I'm seeing the issue as I type" },
        { at: 55, from: "priya", text: "users say search is down. one tweeted at us. it has four likes. this is a crisis" },
        { on: "goal:1", from: "marco", text: "I support whichever fix makes me look least bad. that's the revert? ouch. fair" },
        { on: "goal:3", from: "priya", text: "search is back and the tweet got ratio'd by our uptime. justice" },
      ],
      rootCause: { q: "What killed the container?", options: [
        "Docker daemon bug",
        "Redis ate the memory",
        "New code loaded ~400MB into RAM inside a 256MB cgroup — kernel OOM-killed it on every boot",
        "The base image was corrupted",
      ], correct: 2 },
      hooks: {
        dockerSeen(game) { game.setFlag("sawOom"); },
        tryStartContainer(c, w) {
          if (c.name !== "api") return true;
          const compose = getNode(h, "/srv/app/docker-compose.yml")?.content || "";
          const m = compose.match(/mem_limit:\s*(\d+)m/);
          const limit = m ? parseInt(m[1]) : 9999;
          const reverted = w.git.commits[0].msg.startsWith("Revert");
          if (!reverted && limit < 512) { c.oom = true; return "OOMKilled immediately (exit 137) — heap larger than cgroup limit"; }
          c.oom = false; return true;
        },
        composeUp(content, w, game) {
          const lines = [];
          for (const c of h.docker.containers) {
            const ok = this.tryStartContainer(c, w);
            if (ok === true) { c.running = true; c.status = "Up 2 seconds"; lines.push({ text: `✔ Container ${c.name}  Started`, cls: "t-ok" }); }
            else { c.running = false; c.restarts++; lines.push({ text: `✘ Container ${c.name}  ${ok}`, cls: "t-err" }); }
          }
          game.onMutation("compose-up", "");
          return { code: h.docker.containers.every((c) => c.running) ? 0 : 1, lines };
        },
        httpRequest(url, w, game) {
          if (!api.running) return { code: 502, body: "502 Bad Gateway (proxy: upstream api refused)" };
          game.setFlag("curlOk");
          return { code: 200, body: "shipfa.st search: 12ms" };
        },
      },
      series: { "api restarts": [0, 4, 7, 9], "oom kills": [0, 4, 7, 9] },
    };
  },
},

/* ================= L9 — DNS ================= */
{
  id: 9, stage: 1, title: "It's always DNS", domain: "networking / dns",
  sev: "SEV-1", par: 480,
  brief: "Marketing migrated the DNS zone for 'SEO reasons' over the weekend. The api subdomain record didn't survive the move. Mobile apps worldwide are screaming into the void.",
  real: { label: "'It's always DNS' is a meme because half the postmortems agree — including several major-provider outages", url: "https://hn.algolia.com/api/v1/search?query=dns%20outage%20postmortem&tags=story" },
  hints: [
    "`curl https://api.shipfa.st/health` → can't resolve. `dig api.shipfa.st` → NXDOMAIN. `dig shipfa.st` works — so the zone is alive, one record is missing.",
    "What should it point to? `aws route53 list-resource-record-sets` — www points at the LB 203.0.113.10.",
    "Write the record into /srv/dns/api-record.json (nano), then `aws route53 change-resource-record-sets --hosted-zone-id Z0423 --change-batch file:///srv/dns/api-record.json`.",
  ],
  build() {
    const fs = baseFs("you", {
      srv: { dns: dir({ "api-record.json": file('{\n  "Changes": [{\n    "Action": "UPSERT",\n    "ResourceRecordSet": {\n      "Name": "FILL_ME.shipfa.st",\n      "Type": "A",\n      "TTL": 300,\n      "ResourceRecords": [{ "Value": "0.0.0.0" }]\n    }\n  }]\n}') }) },
    });
    const h = makeHost("prod-1", { fs, services: { app: svc({ desc: "api" }), nginx: svc({ desc: "lb" }) } });
    const world = makeWorld({
      hosts: { "prod-1": h },
      dns: {
        "shipfa.st": { A: "203.0.113.10" },
        "www.shipfa.st": { A: "203.0.113.10" },
        "blog.shipfa.st": { CNAME: "shipfast.ghost.io" },
      },
      aws: { instances: [{ id: "i-0a1b2c3d", type: "t3.medium", state: "running", name: "prod-1", az: "us-east-1a" }], iamKeys: [], s3: {}, costs: [{ service: "EC2", amount: 21 }, { service: "Route53", amount: 1.5 }] },
    });
    return {
      world,
      comps: (w) => [
        { name: "shipfa.st", st: "up" },
        { name: "api.shipfa.st", st: w.dns["api.shipfa.st"] ? "up" : "down" },
        { name: "mobile apps", st: w.dns["api.shipfa.st"] ? "up" : "down" },
        { name: "zone Z0423", st: "up" },
      ],
      siteUp: (w) => !!w.dns["api.shipfa.st"],
      goals: [
        { text: "Prove it's DNS (dig api.shipfa.st → NXDOMAIN)", check: (w, g) => g.flag("dug") },
        { text: "Find the correct target IP (route53 list / www record)", check: (w, g) => g.flag("listed") },
        { text: "UPSERT the api A-record via route53 change-resource-record-sets", check: (w) => !!w.dns["api.shipfa.st"] },
        { text: "Verify: dig answers and curl returns 200", check: (w, g) => g.flag("verified") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 synthetic check api.shipfa.st/health: NXDOMAIN (resolver: 8.8.8.8) — 100% fail from all regions" },
        { at: 9, from: "priya", text: "marketing says the zone migration was 'seamless'. the app store reviews say otherwise. 1 star: 'app broke'. 1 star: 'still broke'." },
        { at: 70, from: "lena", text: "web works but the MOBILE app is dead?? same backend... different hostname maybe? idk you're the dns whisperer" },
        { on: "goal:2", from: "priya", text: "marketing asks if they should 'roll back the SEO'. I told them to never touch DNS again. they agreed suspiciously fast" },
        { on: "goal:3", from: "lena", text: "mobile's back!! new 5-star review: 'app works again, dev is fast'. that's you. you're 'dev'" },
      ],
      rootCause: { q: "Root cause?", options: [
        "The API server crashed",
        "Zone migration dropped the api.shipfa.st A record — web kept working via www, mobile hardcodes api.",
        "TLS cert didn't cover api subdomain",
        "Route53 had an outage",
      ], correct: 1 },
      hooks: {
        digSeen(game, target, ok) { if (target === "api.shipfa.st" && !ok) game.setFlag("dug"); },
        r53Listed(game) { game.setFlag("listed"); },
        route53Change(args, w, game) {
          const fileArg = args.find((a) => a.startsWith("file://"));
          const body = fileArg ? (getNode(h, fileArg.replace("file://", ""))?.content || "") : args.join(" ");
          if (/api\.shipfa\.st/.test(body) && /203\.0\.113\.10/.test(body) && /UPSERT/i.test(body)) {
            w.dns["api.shipfa.st"] = { A: "203.0.113.10" };
            return { code: 0, lines: [{ text: '{ "ChangeInfo": { "Status": "PENDING → INSYNC", "Comment": "api A-record upserted" } }', cls: "t-ok" }] };
          }
          return { code: 254, lines: [{ text: "InvalidChangeBatch: record must UPSERT api.shipfa.st A → the LB IP (check Name and Value fields)", cls: "t-err" }] };
        },
        httpRequest(url, w, game) {
          if (url.includes("api.shipfa.st")) {
            if (!w.dns["api.shipfa.st"]) return { error: "Could not resolve host: api.shipfa.st", errno: 6 };
            game.setFlag("verified");
            return { code: 200, body: '{"status":"ok","service":"api"}' };
          }
          return { code: 200, body: "shipfa.st" };
        },
      },
      series: { "mobile errors/s": [2, 240, 380, 390], "web errors/s": [1, 2, 2, 1] },
    };
  },
},

/* ================= L10 — BILL SPIKE ================= */
{
  id: 10, stage: 1, title: "Death by a thousand log lines", domain: "aws / finops",
  sev: "SEV-2", par: 540,
  brief: "No outage — worse. The monthly AWS bill tripled and the seed money has a burn rate now. Priya wants answers with line items.",
  real: { label: "Surprise-bill threads are an HN genre: NAT data charges, debug logs, and forgotten instances are the usual suspects", url: "https://hn.algolia.com/api/v1/search?query=aws%20bill%20surprise&tags=story" },
  hints: [
    "`aws ce get-cost-and-usage` — three lines are wrong: CloudWatch logs, idle staging EC2, NAT data.",
    "Staging: `aws ec2 describe-instances` → stop the staging-* boxes (`aws ec2 stop-instances --instance-ids ...`). Logs: /srv/app/config/logging.yml is on debug → set info, then restart the api container.",
    "NAT: the backup script pushes 2TB through the NAT gateway — add the S3 endpoint flag in /opt/scripts/backup.sh (the comment shows it).",
  ],
  build() {
    const fs = baseFs("you", {
      srv: { app: dir({ config: dir({ "logging.yml": file("level: debug   # TODO: was for the launch-week bug, revert me\nformat: json\nsample_rate: 1.0") }), "server.js": file("// app") }) },
      opt: { scripts: dir({ "backup.sh": file("#!/bin/bash\n# nightly: sync assets to s3 (2.1TB)\n# NOTE: add --endpoint-url https://s3.us-east-1.amazonaws.com to use the VPC gateway endpoint (free) instead of NAT\naws s3 sync /var/data s3://shipfast-backups") }) },
    });
    const containers = [makeContainer("api", { image: "shipfast/api:2.4.1", logs: ["debug: cache hit", "debug: cache hit", "debug: header parsed", "debug: 41,000 more of these per minute"] })];
    const h = makeHost("prod-1", { fs, docker: { containers, images: [] }, services: {} });
    const world = makeWorld({
      hosts: { "prod-1": h },
      dns: { "shipfa.st": { A: "203.0.113.10" } },
      aws: {
        instances: [
          { id: "i-0a1b2c3d", type: "t3.medium", state: "running", name: "prod-1", az: "us-east-1a" },
          { id: "i-5t6y7u8i", type: "m5.xlarge", state: "running", name: "staging-loadtest", az: "us-east-1b" },
          { id: "i-5t6y7u8j", type: "m5.xlarge", state: "running", name: "staging-old", az: "us-east-1b" },
        ],
        iamKeys: [], s3: { "shipfast-backups": [{ key: "assets/", size: "2.1T" }] },
        costs: [
          { service: "CloudWatchLogs PutLogEvents", amount: 312.4, note: "← debug logging" },
          { service: "EC2 m5.xlarge x2 (staging)", amount: 276.5, note: "← idle 24/7" },
          { service: "NAT Gateway data processing", amount: 487.2, note: "← backup traffic" },
          { service: "EC2 t3.medium (prod)", amount: 31.2 },
          { service: "RDS", amount: 88.0 },
        ],
        cloudwatch: { "/app/api": ["debug: cache hit user=18412", "debug: cache hit user=18413", "… 1.4 billion events this month"] },
      },
    });
    return {
      world,
      comps: (w) => [
        { name: "site", st: "up" },
        { name: "$ logs", st: /level:\s*info/.test(getNode(h, "/srv/app/config/logging.yml")?.content || "") ? "up" : "warn" },
        { name: "$ staging", st: w.aws.instances.some((i) => i.name.startsWith("staging") && i.state === "running") ? "warn" : "up" },
        { name: "$ nat", st: /--endpoint-url/.test(getNode(h, "/opt/scripts/backup.sh")?.content || "") ? "up" : "warn" },
      ],
      siteUp: () => true,
      goals: [
        { text: "Identify the 3 cost culprits (cost explorer)", check: (w, g) => g.flag("sawCosts") },
        { text: "Stop the idle staging instances", check: (w) => !w.aws.instances.some((i) => i.name.startsWith("staging") && i.state === "running") },
        { text: "Cut log volume: debug → info, restart api", check: (w) => /level:\s*info/.test(getNode(h, "/srv/app/config/logging.yml")?.content || "") && w.flags.apiRestarted },
        { text: "Route backups around the NAT (S3 endpoint flag in backup.sh)", check: () => /--endpoint-url/.test(getNode(h, "/opt/scripts/backup.sh")?.content || "") },
      ],
      msgs: [
        { at: 1, from: "priya", text: "finance forwarded the AWS invoice with the subject line 'is this normal'. it is $1,195. it is not normal. it was $410 last month" },
        { at: 30, from: "marco", text: "the debug logging was ME but in my defense it was for launch week. which was... 9 weeks ago. time is STILL fake" },
        { on: "goal:1", from: "priya", text: "staging boxes were doing WHAT all month? idling? at $4.50 an hour?? they're fired. you can't fire servers? watch me" },
        { on: "goal:3", from: "priya", text: "projected bill: $390. CFO-me is weeping with joy. CEO-me wants this in a runbook so it never regrows" },
      ],
      rootCause: { q: "Pick the real lesson:", options: [
        "AWS is too expensive, move to bare metal",
        "Cost is an unmonitored metric like any other — debug logs, idle compute, and NAT data silently compound without budgets/alerts",
        "Marco should not have AWS access",
        "Backups should be disabled",
      ], correct: 1 },
      hooks: {
        costSeen(game) { game.setFlag("sawCosts"); },
        awsExtra(args, w, game) {
          if (args[0] === "ec2" && args[1] === "stop-instances") {
            const ids = args.filter((a) => a.startsWith("i-"));
            const lines = [];
            for (const id of ids) {
              const inst = w.aws.instances.find((x) => x.id === id);
              if (!inst) { lines.push({ text: `InvalidInstanceID.NotFound: ${id}`, cls: "t-err" }); continue; }
              if (inst.name === "prod-1") { lines.push({ text: `⚠ refusing to stop prod-1 (that would be a different level)`, cls: "t-warn" }); game.recklessAction("tried to stop prod"); continue; }
              inst.state = "stopped";
              lines.push({ text: `${id} (${inst.name})  running → stopping → stopped`, cls: "t-ok" });
            }
            game.onMutation("ec2-stop", ids.join(","));
            return { code: 0, lines };
          }
          if (args[0] === "logs" && args[1] === "put-retention-policy") {
            w.flags.retention = true;
            return { code: 0, lines: [{ text: "(retention policy set — old log bytes will age out)", cls: "t-ok" }] };
          }
          return null;
        },
        onMutation(kind, d, w, game) { if (kind === "docker-start" && d === "api") w.flags.apiRestarted = true; },
        httpRequest: () => ({ code: 200, body: "shipfa.st" }),
      },
      series: { "$ / day": [13, 38, 39, 41], "log GB/day": [2, 64, 66, 67] },
    };
  },
},
];
