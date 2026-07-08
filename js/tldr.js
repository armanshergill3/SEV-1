/* tldr-style practical examples + Field Manual data + command→domain map. */
import { cmd, registry } from "./shell.js";

export const TLDR = {
  ls: [["ls -la", "everything, with sizes/owners/permissions"], ["ls -lh /var/log", "human sizes in a directory"]],
  cd: [["cd /var/log", "go there"], ["cd ..", "up one"], ["cd ~", "home"]],
  cat: [["cat /etc/nginx/nginx.conf", "print a file"], ["cat file | grep error", "print + filter"]],
  nano: [["nano /etc/systemd/system/app.service", "edit a file (Ctrl+S saves)"]],
  find: [["find / -size +1G -type f", "files bigger than 1G"], ["find /var -name '*.log'", "by name pattern"]],
  du: [["du -h /var/log", "what's big in here"], ["du -h /var/log | sort -h", "sorted, biggest last"]],
  df: [["df -h", "how full is every disk"]],
  grep: [["grep -i error /var/log/syslog", "case-insensitive search in a file"], ["docker logs api | grep FATAL", "filter another command"], ["grep -v debug app.log", "everything EXCEPT matches"]],
  tail: [["tail -n 50 /var/log/app/app.log", "last 50 lines"], ["tail -f access.log", "follow live"]],
  head: [["head -n 5 file", "first 5 lines"]],
  sed: [["sed -i 's/debug/info/' config.yml", "replace in place"]],
  sort: [["du -h /var/log | sort -h", "sort by human size"], ["sort -n file", "numeric"]],
  wc: [["grep 502 access.log | wc -l", "count matching lines"]],
  chmod: [["chmod 600 ~/.ssh/authorized_keys", "owner-only file"], ["chmod 700 ~/.ssh", "owner-only dir"], ["chmod +x script.sh", "make executable"]],
  rm: [["sudo rm /var/log/app/app.log", "delete a file"], ["rm -r dir/", "delete a directory"]],
  truncate: [["truncate -s 0 huge.log", "empty a file without deleting it"]],
  mkdir: [["sudo mkdir -p /etc/logrotate.d", "create (with parents)"]],
  cp: [["cp app.conf app.conf.bak", "copy (make backups before edits!)"]],
  mv: [["mv old new", "rename/move"]],
  crontab: [["sudo crontab -l", "list root's scheduled jobs"], ["sudo crontab -e", "edit them"], ["0 3 * * * bash /opt/scripts/backup.sh", "‘daily at 03:00’ entry"]],
  bash: [["bash /opt/scripts/backup.sh", "run a script and watch it fail honestly"]],
  systemctl: [["systemctl status nginx", "is it up, and why not"], ["sudo systemctl restart app", "restart"], ["sudo systemctl enable app", "start at boot"], ["sudo systemctl daemon-reload", "after editing unit files"]],
  journalctl: [["journalctl -u app", "a service's logs"], ["journalctl -xeu app", "recent, with explanations"]],
  ps: [["ps aux", "all processes"], ["ps aux | grep node", "find one"]],
  top: [["top", "live CPU/memory, sorted by pain"]],
  free: [["free -m", "memory in MB"]],
  kill: [["kill 4121", "polite stop"], ["kill -9 4121", "impolite stop"]],
  dmesg: [["dmesg | grep -i oom", "did the kernel kill something"]],
  ping: [["ping web-2", "is it reachable"]],
  curl: [["curl -I https://shipfa.st", "status code only"], ["curl localhost:3000/health", "hit an endpoint"]],
  dig: [["dig api.shipfa.st", "what DNS says"], ["dig shipfa.st", "check the apex too"]],
  ss: [["ss -tlnp", "what's listening on which port"]],
  nc: [["nc -zv db-1 5432", "is that port open from here"]],
  ssh: [["ssh web-2", "jump to a host"], ["exit", "come back"]],
  iptables: [["sudo iptables -A INPUT -s 185.220.0.0/16 -j DROP", "drop a subnet"]],
  openssl: [["openssl x509 -enddate -noout -in cert.pem", "when does this cert die"]],
  certbot: [["sudo certbot renew", "renew certs (then reload nginx!)"]],
  nginx: [["sudo nginx -t", "test config BEFORE reload"], ["sudo nginx -s reload", "apply config"]],
  docker: [["docker ps -a", "containers incl. dead ones"], ["docker logs api", "why it crashed"], ["docker inspect api", "OOMKilled? limits? env?"], ["docker restart api", "turn it off and on"], ["docker stats", "live resource use"]],
  "docker-compose": [["docker-compose up -d", "apply the stack"], ["docker-compose down", "stop it all"]],
  kubectl: [["kubectl get pods", "fleet status"], ["kubectl logs api-x2", "container output"], ["kubectl describe pod api-x2", "config + events"], ["kubectl apply -f deploy.yml", "apply a manifest"], ["kubectl rollout undo deployment/api", "rollback a deploy"], ["kubectl scale deploy/api --replicas=0", "emergency stop"]],
  git: [["git log --oneline", "recent commits"], ["git show f3a9c21", "what a commit changed"], ["git revert f3a9c21", "undo it safely"], ["git status", "what's modified"], ["git add . && git commit -m 'fix' && git push", "ship a fix"]],
  gh: [["gh run list", "CI runs"], ["gh run view", "the failing log"], ["gh run rerun", "try again after a fix"]],
  aws: [["aws ec2 describe-instances", "cloud inventory"], ["aws ce get-cost-and-usage", "where the money goes"], ["aws iam list-access-keys", "credentials audit"], ["aws ec2 stop-instances --instance-ids i-...", "stop a box"], ["aws logs tail /app/api", "cloud logs"], ["aws autoscaling describe-auto-scaling-groups", "ASG state"]],
  terraform: [["terraform plan", "diff against reality — READ it"], ["terraform apply", "make it so"], ["terraform force-unlock ID", "clear a stale lock"], ["terraform state list", "what tf manages"]],
  ansible: [["ansible all -m ping", "who in the fleet answers"]],
  "ansible-playbook": [["ansible-playbook patch.yml", "run the play against the fleet"]],
  psql: [["psql -c 'select count(*) from users'", "one query, straight answer"]],
  pg_dump: [["pg_dump appdb > /var/backups/app.sql", "dump a database"]],
  ask: [["ask how do I check disk space", "Grace teaches the concept"], ["ask exactly", "then gives the precise line"]],
  tldr: [["tldr kubectl", "you're doing it"]],
};

export const DOMAINS = {
  "files & text": ["ls", "cd", "cat", "nano", "find", "du", "df", "grep", "tail", "head", "sed", "sort", "wc", "chmod", "rm", "truncate", "mkdir", "cp", "mv"],
  "system & services": ["systemctl", "journalctl", "ps", "top", "free", "kill", "dmesg", "crontab", "bash"],
  "network": ["ping", "curl", "dig", "ss", "nc", "ssh", "iptables"],
  "tls / certs": ["openssl", "certbot", "nginx"],
  "docker": ["docker", "docker-compose"],
  "kubernetes": ["kubectl"],
  "git & ci": ["git", "gh"],
  "aws": ["aws"],
  "terraform & ansible": ["terraform", "ansible", "ansible-playbook"],
  "database": ["psql", "pg_dump"],
  "help": ["ask", "tldr"],
};

export const CMD_DOMAIN = {};
for (const [dom, cmds] of Object.entries(DOMAINS)) for (const c of cmds) CMD_DOMAIN[c] = dom;

cmd("tldr", (ctx, args) => {
  const name = args[0];
  if (!name) {
    ctx.out("tldr — practical examples. Usage: tldr <command>", "t-info");
    ctx.out("covered: " + Object.keys(TLDR).join(" "), "t-dim");
    return 0;
  }
  const entries = TLDR[name];
  if (!entries) {
    ctx.err(`tldr: no page for '${name}'${registry[name] ? " — try `man " + name + "`" : " (not a command here)"}`);
    return 1;
  }
  ctx.out(`${name} — quick examples:`, "t-info");
  for (const [c, d] of entries) {
    ctx.out(`  ${c}`, "t-cmd");
    ctx.out(`      ${d}`, "t-dim");
  }
  return 0;
}, "tldr CMD — practical examples, fast");
