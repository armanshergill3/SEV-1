/* Grace — senior SRE mentor. Socratic `ask`, proactive coaching with
 * scaffolding fade, teach-on-error, and the level-1 pairing session. */
import { cmd } from "./shell.js";
import { chatMsg, chatSys } from "./ui.js";

/* ---------------- knowledge base ---------------- */
export const KB = [
  { keys: ["disk", "space", "full", "storage"], concept: "Disk questions have two layers: how full is the filesystem (df) and WHAT is filling it (du, find).", command: "df -h · du -h /var/log · find / -size +1G -type f", example: "du -h /var/log | sort -h" },
  { keys: ["big", "large", "file", "huge"], concept: "Hunt big files by size, not by guessing.", command: "find / -size +1G -type f", example: "find /var -size +500M -type f" },
  { keys: ["delete", "remove", "free", "clean"], concept: "rm frees space. For a log a service still writes to, truncate keeps the file handle valid.", command: "sudo rm FILE · truncate -s 0 FILE", example: "sudo truncate -s 0 /var/log/app/app.log" },
  { keys: ["log", "logs", "journal", "error", "why", "failed"], concept: "Services log to the journal. Always read the actual error before fixing anything.", command: "journalctl -u SERVICE · systemctl status SERVICE", example: "journalctl -xeu app" },
  { keys: ["service", "down", "restart", "start", "systemd", "unit"], concept: "systemd runs services. Status tells you state, the journal tells you why.", command: "systemctl status NAME · sudo systemctl restart NAME", example: "sudo systemctl restart nginx" },
  { keys: ["boot", "reboot", "enable", "survive"], concept: "A running service isn't a booting service. `enable` makes it start at boot.", command: "sudo systemctl enable NAME", example: "sudo systemctl enable app" },
  { keys: ["daemon", "reload", "unit", "edited", "changed"], concept: "After editing a unit file, systemd must re-read it before restart works.", command: "sudo systemctl daemon-reload", example: "sudo systemctl daemon-reload && sudo systemctl restart app" },
  { keys: ["cron", "schedule", "nightly", "crontab", "recurring"], concept: "cron runs commands on schedules. Each user has a crontab; root's is where ops jobs live.", command: "sudo crontab -l · sudo crontab -e", example: "0 3 * * * bash /opt/scripts/backup.sh" },
  { keys: ["permission", "denied", "chmod", "mode", "777"], concept: "Permissions are owner/group/other. 600 = only owner reads/writes. sshd REFUSES keys that are too open.", command: "ls -la · chmod 600 FILE · chmod 700 DIR", example: "chmod 600 ~/.ssh/authorized_keys" },
  { keys: ["sudo", "root", "denied", "access"], concept: "Root-owned things need sudo. If a command says 'denied', that's usually the answer.", command: "sudo COMMAND", example: "sudo systemctl restart nginx" },
  { keys: ["ssh", "connect", "remote", "host", "jump"], concept: "ssh jumps you to another machine; `exit` comes back. Fleet work means living in ssh.", command: "ssh HOST · exit", example: "ssh web-2" },
  { keys: ["script", "bash", "run", "shell", "sh"], concept: "Scripts are just files of commands. Run them and READ the first error — scripts fail at a line, not in general.", command: "bash /path/script.sh · chmod +x script.sh", example: "bash /opt/scripts/backup.sh" },
  { keys: ["edit", "file", "nano", "vim", "change", "config"], concept: "nano/vim open a real editor here. Most outages end with editing one config file.", command: "nano FILE (Ctrl+S to save)", example: "sudo nano /etc/nginx/nginx.conf" },
  { keys: ["port", "listening", "listen", "socket"], concept: "A service that's 'up' but not listening is down in every way that matters.", command: "ss -tlnp · nc -zv HOST PORT", example: "ss -tlnp | grep 443" },
  { keys: ["dns", "domain", "resolve", "nxdomain", "record"], concept: "dig asks DNS directly. NXDOMAIN = the record doesn't exist; that's a zone problem, not a server problem.", command: "dig DOMAIN · aws route53 list-resource-record-sets", example: "dig api.shipfa.st" },
  { keys: ["http", "curl", "website", "site", "check", "502", "503"], concept: "curl is your synthetic user. -I shows just the status. 502/503 = the proxy is fine, the upstream is not.", command: "curl -I URL", example: "curl -I https://shipfa.st" },
  { keys: ["ping", "reachable", "network", "alive"], concept: "ping answers exactly one question: can packets reach it.", command: "ping HOST", example: "ping prod-euw1" },
  { keys: ["firewall", "block", "iptables", "drop", "subnet"], concept: "iptables drops traffic at the kernel. Block subnets, not single IPs, when an attacker rotates.", command: "sudo iptables -A INPUT -s CIDR -j DROP", example: "sudo iptables -A INPUT -s 185.220.0.0/16 -j DROP" },
  { keys: ["rate", "limit", "flood", "ddos", "429"], concept: "Rate limiting caps damage from ANY flood. In nginx: limit_req_zone defines the bucket, limit_req applies it.", command: "edit nginx.conf → sudo nginx -t → sudo nginx -s reload", example: "limit_req zone=search burst=10;" },
  { keys: ["cert", "certificate", "tls", "ssl", "https", "expired"], concept: "Certs expire on a date, not from neglect — but neglect is why nobody noticed. Check the date, renew, AND reload the server that cached it.", command: "openssl x509 -enddate -noout -in CERT · sudo certbot renew · sudo nginx -s reload", example: "openssl x509 -enddate -noout -in /etc/letsencrypt/live/shipfa.st/fullchain.pem" },
  { keys: ["process", "cpu", "top", "ps", "slow"], concept: "top sorts by pain. A process at 90%+ CPU is either working hard or looping hard — the logs know which.", command: "top · ps aux", example: "ps aux | sort -k3 -n | tail" },
  { keys: ["memory", "ram", "oom", "free"], concept: "Linux kills the biggest process when memory runs out (OOM killer). dmesg and `docker inspect` record the murder.", command: "free -m · dmesg", example: "docker inspect api | grep -i oom" },
  { keys: ["kill", "stop", "process", "hung"], concept: "kill PID asks politely, kill -9 doesn't. Find the PID with ps/top first.", command: "kill PID · kill -9 PID", example: "ps aux | grep node" },
  { keys: ["env", "variable", "environment", "export"], concept: "Apps die at boot when an env var they need is missing — the logs name it.", command: "env · export K=V", example: "kubectl describe pod NAME (shows its env)" },
  { keys: ["docker", "container", "containers", "ps"], concept: "docker ps shows running; -a shows the corpses too. 'Exited (137)' = killed, usually OOM.", command: "docker ps -a", example: "docker ps -a" },
  { keys: ["docker", "logs", "container", "crash", "restarting"], concept: "A restart-looping container tells you why in its logs — read the LAST lines before death.", command: "docker logs NAME · docker inspect NAME", example: "docker logs api" },
  { keys: ["compose", "stack", "up"], concept: "docker-compose.yml is the stack's contract — limits, ports, env. Edit it, then `up -d` applies it.", command: "nano docker-compose.yml · docker-compose up -d", example: "docker-compose up -d" },
  { keys: ["pod", "pods", "k8s", "kubernetes", "crashloop"], concept: "Pods are k8s's containers. CrashLoopBackOff means 'it keeps dying, I keep restarting it' — logs + describe tell you why.", command: "kubectl get pods · kubectl logs POD · kubectl describe pod POD", example: "kubectl logs api-7d4f8bx2" },
  { keys: ["describe", "events", "kubernetes", "why"], concept: "`describe` shows config + events — config errors (missing secret keys, bad images) live in events, not logs.", command: "kubectl describe pod POD · kubectl get events", example: "kubectl describe pod api-7d4f8bx2" },
  { keys: ["apply", "manifest", "yaml", "deployment"], concept: "k8s state comes from manifests. Edit the yaml, apply it, and the cluster converges to it.", command: "nano FILE.yml · kubectl apply -f FILE.yml", example: "kubectl apply -f /srv/k8s/deployment.yml" },
  { keys: ["rollback", "rollout", "undo", "bad", "deploy"], concept: "The fastest fix for a bad deploy is the previous deploy. Roll back first, debug later.", command: "kubectl rollout undo deployment/NAME", example: "kubectl rollout undo deployment/api" },
  { keys: ["scale", "replicas", "instances"], concept: "Scaling to 0 is a legitimate emergency move — it stops all writes/traffic from the app instantly.", command: "kubectl scale deploy/NAME --replicas=N", example: "kubectl scale deploy/api --replicas=0" },
  { keys: ["secret", "secrets", "configmap"], concept: "Pods reference secrets BY KEY NAME. Rename a key in one place and not the other → CreateContainerConfigError.", command: "kubectl get secrets", example: "kubectl get secrets" },
  { keys: ["ingress", "svc", "routing", "upstream"], concept: "Traffic flows ingress → service → pod. A 502 with healthy pods means a broken link in that chain (usually a port).", command: "kubectl get ingress · kubectl get svc", example: "kubectl get svc" },
  { keys: ["git", "history", "commit", "who", "blame", "recent"], concept: "When prod breaks after a change, git log is the suspect lineup. `show` is the interrogation.", command: "git log --oneline · git show HASH", example: "git show f3a9c21" },
  { keys: ["revert", "undo", "commit", "rollback", "code"], concept: "revert creates a NEW commit that undoes an old one — history stays honest, prod gets fixed.", command: "git revert HASH · git push", example: "git revert c4d0e9a" },
  { keys: ["push", "commit", "save", "deploy", "code"], concept: "add → commit → push. Push is what triggers CI/deploys here.", command: "git add . · git commit -m 'msg' · git push", example: "git commit -m 'fix: node version'" },
  { keys: ["ci", "pipeline", "actions", "workflow", "build", "red"], concept: "CI logs tell you the exact failing step. Fix the workflow/code, push, rerun.", command: "gh run list · gh run view · gh run rerun", example: "gh run view" },
  { keys: ["leak", "leaked", "key", "secret", "exposed", "committed"], concept: "A leaked credential is burned forever (it lives in git history). Revoke FIRST, clean up second, rotate everything third.", command: "aws iam list-access-keys · aws iam delete-access-key --access-key-id ID", example: "aws iam delete-access-key --access-key-id AKIA..." },
  { keys: ["instance", "instances", "ec2", "server", "vm"], concept: "describe-instances is your cloud inventory — names, types, states. Unknown g4dn GPUs = someone else's miner.", command: "aws ec2 describe-instances", example: "aws ec2 describe-instances" },
  { keys: ["terminate", "stop", "instance", "miner"], concept: "stop = pause (still billed for disks), terminate = gone. Triple-check IDs; there is no undo on terminate.", command: "aws ec2 stop-instances --instance-ids ID · aws ec2 terminate-instances --instance-ids ID", example: "aws ec2 terminate-instances --instance-ids i-9f8e7d6c" },
  { keys: ["cost", "bill", "spend", "money", "expensive"], concept: "Cost Explorer by service first — the top 3 lines are almost always the whole story.", command: "aws ce get-cost-and-usage", example: "aws ce get-cost-and-usage" },
  { keys: ["cloudwatch", "aws", "logs", "group"], concept: "CloudWatch is AWS-side logging. Massive PutLogEvents bills = someone left debug logging on.", command: "aws logs tail GROUP", example: "aws logs tail /app/api" },
  { keys: ["route53", "record", "zone", "upsert"], concept: "Route53 changes take a change-batch JSON. UPSERT = create-or-update, the safe default.", command: "aws route53 change-resource-record-sets --hosted-zone-id Z --change-batch file://FILE", example: "aws route53 list-resource-record-sets" },
  { keys: ["autoscaling", "asg", "scaling", "desired"], concept: "ASGs obey metrics blindly — fix the SIGNAL (what pegged CPU) before fixing the number, or it scales right back.", command: "aws autoscaling describe-auto-scaling-groups · update-auto-scaling-group --desired-capacity N", example: "aws autoscaling update-auto-scaling-group --auto-scaling-group-name web-asg --desired-capacity 6" },
  { keys: ["terraform", "plan", "apply", "infra"], concept: "plan is a diff against reality — read it like a code review. 'destroy' lines on prod deserve fear.", command: "terraform plan · terraform apply", example: "terraform plan" },
  { keys: ["lock", "locked", "state", "force"], concept: "A crashed apply leaves the state locked. force-unlock with the ID from the error — and only after confirming the holder is really dead.", command: "terraform force-unlock LOCK_ID", example: "terraform force-unlock 8f1c2a44" },
  { keys: ["drift", "console", "manual", "clickops"], concept: "Console changes drift from code. Codify what reality has (edit the .tf to match), don't let terraform destroy reality.", command: "edit main.tf → terraform plan until 'No changes'", example: "terraform plan" },
  { keys: ["ansible", "fleet", "all", "hosts", "patch"], concept: "ansible ping surveys the fleet; the playbook does the work; stragglers get individual diagnosis then a re-run.", command: "ansible all -m ping · ansible-playbook PLAY.yml", example: "ansible-playbook /srv/ansible/patch.yml" },
  { keys: ["redis", "cache", "eviction", "maxmemory"], concept: "Redis with noeviction REFUSES writes when full. Caches should evict (allkeys-lru) and be sized for the box.", command: "nano /etc/redis/redis.conf · sudo systemctl restart redis", example: "maxmemory 2gb / maxmemory-policy allkeys-lru" },
  { keys: ["database", "psql", "postgres", "table", "query"], concept: "psql -c runs one query. During incidents: count rows, check tables exist — verify before you trust.", command: "psql -c 'select count(*) from TABLE'", example: "psql -c 'select count(*) from user_sessions'" },
  { keys: ["backup", "restore", "dump", "replica"], concept: "A backup you haven't restored is a rumor. Replicas lag — which can SAVE you after a bad delete, if you stop writes in time.", command: "pg_dump DB > FILE · bash /opt/scripts/promote_replica.sh", example: "pg_dump appdb > /var/backups/app.sql" },
  { keys: ["nginx", "proxy", "config", "test", "reload"], concept: "Always `nginx -t` before reload — a typo’d config that fails to load takes the site down WITH the fix.", command: "sudo nginx -t · sudo nginx -s reload", example: "sudo nginx -t && sudo nginx -s reload" },
  { keys: ["grep", "search", "filter", "find", "text"], concept: "grep filters anything: files or another command's output through a pipe.", command: "grep PATTERN FILE · CMD | grep PATTERN", example: "cat access.log | grep ' 502 '" },
  { keys: ["pipe", "pipes", "combine", "chain"], concept: "Pipes chain commands: each one's output feeds the next. This is 80% of shell power.", command: "CMD | CMD2 | CMD3", example: "du -h /var/log | sort -h | tail -5" },
  { keys: ["redirect", "write", "output", "save"], concept: "> writes output to a file, >> appends. That's how you create configs from the shell.", command: "echo 'text' > file · cmd >> file", example: "echo 'line' > /etc/logrotate.d/app" },
  { keys: ["sed", "replace", "substitute", "inline"], concept: "sed -i edits files in place with s/old/new/. Faster than an editor for one-line fixes.", command: "sed -i 's/old/new/' FILE", example: "sed -i 's/level: debug/level: info/' logging.yml" },
  { keys: ["logrotate", "rotation", "rotate", "recurring", "prevent"], concept: "logrotate caps log growth permanently. A config in /etc/logrotate.d/ per app — that's the 'never again' fix.", command: "echo '/var/log/app/*.log { weekly rotate 4 compress }' > /etc/logrotate.d/app", example: "sudo mkdir /etc/logrotate.d (if missing) then write the config" },
];

const STOP = new Set("the a an i is are how do does what why can it my to of in on for me we our and or with".split(" "));

export function kbMatch(question) {
  const words = question.toLowerCase().match(/[a-z0-9]+/g) || [];
  let best = null, bestScore = 0;
  for (const e of KB) {
    let score = 0;
    for (const w of words) {
      if (STOP.has(w)) continue;
      if (e.keys.includes(w)) score += 2;
      else if (e.keys.some((k) => k.startsWith(w) && w.length > 3)) score += 1;
    }
    if (score > bestScore) { bestScore = score; best = e; }
  }
  return bestScore >= 2 ? best : null;
}

/* ---------------- mentor state & voice ---------------- */
function M(game) {
  if (!game.mentorState) game.mentorState = { lastTopic: null, errStreak: 0, lastActive: 0, lastNudge: -999, pairStep: -1, taught: {} };
  return game.mentorState;
}

function grace(text) { chatMsg("grace", text); }

/* proactive allowance by stage: 0-1 full, 2 reduced, 3-4 reactive only */
function proactiveLevel(game) {
  const s = game.def?.stage ?? 0;
  return s <= 1 ? 2 : s === 2 ? 1 : 0;
}

/* ---------------- ask command ---------------- */
cmd("ask", (ctx, args) => {
  const game = ctx.game;
  const q = args.join(" ").trim();
  if (!q) { ctx.err("usage: ask <what you're trying to do>   e.g. `ask how do I see disk space`"); return 1; }
  if (/^marco\b/i.test(q)) { game.askMarco(); ctx.out("(pinged Marco in chat)", "t-dim"); return 0; }
  const m = M(game);
  if (/^exactly\b/.test(q) && m.lastTopic) {
    grace(`Exact line: \`${m.lastTopic.example}\` — adjust names/paths to what YOU saw. Type it yourself; fingers remember.`);
    ctx.out("(Grace answered in chat)", "t-dim");
    return 0;
  }
  const hit = kbMatch(q);
  if (!hit) {
    grace(`Not sure what you're reaching for. Ask me about: disk, logs, services, ports, dns, certs, docker, pods, git, ci, aws costs, terraform, ansible, databases… one problem at a time.`);
    ctx.out("(Grace answered in chat)", "t-dim");
    return 0;
  }
  if (m.lastTopic === hit) {
    grace(`Alright, the line itself: \`${hit.example}\` — but read its output before your next move.`);
  } else {
    m.lastTopic = hit;
    grace(`${hit.concept} Tools: ${hit.command}. Try it — \`ask exactly\` if you want the precise line.`);
  }
  ctx.out("(Grace answered in chat)", "t-dim");
  return 0;
}, "ask <question> — Grace, your senior, guides (free). `ask marco ...` for tribal knowledge");

/* ---------------- teach-on-error ---------------- */
const ERROR_LESSONS = [
  { re: /Permission denied|Access denied|Operation not permitted/i, key: "perm", lesson: "root-owned things need `sudo` in front." },
  { re: /command not found/i, key: "notfound", lesson: "not a command — tell me the goal instead: `ask <what you want to do>`." },
  { re: /No such file or directory/i, key: "nofile", lesson: "path doesn't exist — `ls` the parent dir or `find` it; typos love paths." },
  { re: /ENOSPC|no space left/i, key: "enospc", lesson: "the DISK is full — `df -h` then `du` to find the culprit. Nothing writes until space frees." },
  { re: /Connection refused/i, key: "refused", lesson: "nothing is listening on that port — is the service running? `systemctl status` / `ss -tlnp`." },
  { re: /NXDOMAIN|Could not resolve/i, key: "nx", lesson: "DNS has no record for that name — `dig` it, then check the zone (route53)." },
  { re: /CrashLoopBackOff/i, key: "crash", lesson: "the pod keeps dying at start — `kubectl logs POD` and `describe` show the why." },
  { re: /OOMKilled|out of memory/i, key: "oom", lesson: "the kernel killed it for exceeding memory — raise the limit or shrink the appetite." },
  { re: /state lock/i, key: "tflock", lesson: "someone's apply died holding the lock — `terraform force-unlock <ID from the error>`." },
  { re: /daemon-reload/i, key: "dreload", lesson: "you edited a unit file — systemd needs `sudo systemctl daemon-reload` before it believes you." },
  { re: /EBADENGINE/i, key: "engine", lesson: "runtime version mismatch — the workflow/env pins an older version than the code requires." },
  { re: /certificate has expired/i, key: "cert", lesson: "expired cert — `sudo certbot renew`, then reload the server that's still holding the old one." },
];

export function teachOnError(game, errText) {
  const seen = game.saveExtra("teachSeen");
  for (const e of ERROR_LESSONS) {
    if (e.re.test(errText)) {
      seen[e.key] = (seen[e.key] || 0) + 1;
      if (seen[e.key] <= 3) game.term(`   Grace: ${e.lesson}`, "t-hl");
      game.save();
      return;
    }
  }
}

/* ---------------- proactive coaching ---------------- */
export function mentorAfterCommand(game, line, code, errText) {
  const m = M(game);
  m.lastActive = game.elapsed;
  if (code === 0) { m.errStreak = 0; return; }
  m.errStreak++;
  if (errText) teachOnError(game, errText);
  if (m.errStreak >= 3 && proactiveLevel(game) >= 1 && game.elapsed - m.lastNudge > 45) {
    m.lastNudge = game.elapsed;
    m.errStreak = 0;
    grace(`Three misses in a row — step back. What are you actually trying to learn right now? Say it in words: \`ask <it>\`. Slow is smooth, smooth is fast.`);
  }
}

export function mentorTick(game) {
  const m = M(game);
  const pl = proactiveLevel(game);
  if (pl < 1) return;
  const idle = game.elapsed - m.lastActive;
  const threshold = pl === 2 ? 75 : 120;
  if (idle >= threshold && game.elapsed - m.lastNudge > 90 && !game.completed) {
    m.lastNudge = game.elapsed;
    m.lastActive = game.elapsed;
    const i = game.goalsDone.findIndex((d) => !d);
    const coachLine = i >= 0 && game.L.goals[i].coach;
    grace(coachLine
      ? coachLine
      : `Stuck is normal. Re-read the first unmet objective and ask: what would PROVE it's done? Work backwards from there. (\`ask\` me anytime.)`);
  }
}

/* ---------------- level-1 pairing session ---------------- */
const PAIRING = [
  { say: "Hey — Grace. The board asked me to keep an eye on you. First incident, so we'll pair: I talk, YOU type. Deal? Start with the question every outage starts with: how's the disk? Run `df -h`.", trigger: /\bdf\b/ },
  { say: "99% — there's your villain. Now find WHAT's eating it. `du -h /var/log` walks the usual suspect.", trigger: /\bdu\b/ },
  { say: "See the 18G? Confirm the exact file: `find / -size +1G -type f`. Never delete a directory on a hunch.", trigger: /\bfind\b/ },
  { say: "That's the one. It's root-owned, so: `sudo rm /var/log/app/app.log`. (In real life you'd check nobody needs it — alertbot already told us it's runaway retries.)", trigger: /sudo rm|truncate/ },
  { say: "Space is back. The app died trying to write — bring it up: `sudo systemctl restart app`, then prove it with `curl -I http://localhost`.", trigger: /curl/ },
  { say: "200 OK. Last thing separates juniors from seniors: make it never recur. `sudo mkdir /etc/logrotate.d` then write a rotation config there (`ask logrotate` if you want the line). After this, you fly solo — I'm one `ask` away.", trigger: null },
];

export function pairingStart(game) {
  const m = M(game);
  m.pairStep = 0;
  setTimeout(() => grace(PAIRING[0].say), 2500);
}

export function pairingAdvance(game, line) {
  const m = M(game);
  if (m.pairStep < 0 || m.pairStep >= PAIRING.length) return;
  const step = PAIRING[m.pairStep];
  if (step.trigger && step.trigger.test(line)) {
    m.pairStep++;
    const next = PAIRING[m.pairStep];
    if (next) setTimeout(() => grace(next.say), 1200);
    if (m.pairStep === PAIRING.length - 1) m.pairStep++;
  }
}
