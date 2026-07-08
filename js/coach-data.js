/* Per-level coaching lines (Grace's idle nudges, one per goal), the clean
 * "senior's path" replay, Marco tribal-knowledge gates, and audit beats. */

export const COACH = {
  1: {
    goals: [
      "What's the first thing you check when writes fail? How full is the disk — there's a command for exactly that.",
      "Space is free but the app is still down. What manages services on Linux, and how do you poke it?",
      "It says running — would you bet the demo on it? Prove the site answers like a user would.",
      "It WILL fill again. What rotates logs on every sane Linux box?",
    ],
    path: [
      ["df -h", "quantify the problem before touching anything"],
      ["du -h /var/log", "narrow down WHERE the bytes are"],
      ["find / -size +1G -type f", "name the exact culprit"],
      ["sudo rm /var/log/app/app.log", "free the space (root-owned → sudo)"],
      ["sudo systemctl restart app", "bring the dead service back"],
      ["curl -I http://localhost", "verify like a user, not like a hopeful engineer"],
      ["echo '...' > /etc/logrotate.d/app", "make recurrence impossible — the senior move"],
    ],
  },
  2: {
    goals: [
      "Browsers say the cert is bad. Don't trust them — interrogate the cert file itself, or curl the site and read the error.",
      "The cert is provably expired. What's the Let's Encrypt tool that renews?",
      "Renewed on disk — but nginx serves from memory. How do you make it pick up the new file?",
      "90 days from now this repeats. Where do scheduled jobs live?",
    ],
    path: [
      ["curl -I https://shipfa.st", "reproduce the user's pain"],
      ["openssl x509 -enddate -noout -in /etc/letsencrypt/live/shipfa.st/fullchain.pem", "confirm the expiry date"],
      ["sudo certbot renew", "renew"],
      ["sudo nginx -s reload", "make nginx serve the new cert"],
      ["sudo crontab -e  →  0 3 * * 1 certbot renew", "automate so it never pages you again"],
    ],
  },
  3: {
    goals: [
      "The service failed to start. systemd keeps receipts — status and the journal. Read the ACTUAL error.",
      "It can't find the binary. Where IS node really, and what does the unit file claim?",
      "You edited a unit file. systemd doesn't re-read those by itself — there's a reload for the daemon.",
      "Running isn't enough — what happens on the NEXT reboot? There's a verb for boot-time.",
    ],
    path: [
      ["systemctl status app", "see the failure state"],
      ["journalctl -xeu app", "read the exact error: /usr/bin/nodejs missing"],
      ["which node", "find the real binary path"],
      ["sudo nano /etc/systemd/system/app.service", "fix ExecStart"],
      ["sudo systemctl daemon-reload", "make systemd re-read units"],
      ["sudo systemctl start app && sudo systemctl enable app", "up now AND after reboots"],
    ],
  },
  4: {
    goals: [
      "Don't audit the script by reading — RUN it and let it fail honestly.",
      "It writes to a directory that doesn't exist. Fix the path in the script (or create the dir).",
      "Now produce an actual backup file and confirm it has real bytes in it.",
      "The cron path has a typo — list root's crontab and compare character by character.",
    ],
    path: [
      ["bash /opt/scripts/backup.sh", "reproduce the silent failure loudly"],
      ["sed -i 's#/backup/#/var/backups/#' /opt/scripts/backup.sh", "point it somewhere real"],
      ["bash /opt/scripts/backup.sh && ls -lh /var/backups", "prove a backup exists"],
      ["sudo crontab -e", "fix /opt/script → /opt/scripts"],
    ],
  },
  5: {
    goals: [
      "Normal ssh is dead. Providers keep a back door for exactly this — check the level brief for the rescue host.",
      "sshd refuses keys that are too OPEN. What modes should .ssh (dir) and authorized_keys (file) have?",
      "Exit the rescue session and prove regular ssh works again.",
      "The deploy agent died with ssh — services don't resurrect themselves.",
    ],
    path: [
      ["ssh rescue-1", "use the emergency console"],
      ["ls -la /home/deploy/.ssh", "see the 777 crime scene"],
      ["chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys", "StrictModes-compliant perms"],
      ["exit && ssh deploy-1", "verify the normal path"],
      ["sudo systemctl restart deployer", "restore the deploy pipeline"],
    ],
  },
  6: {
    goals: [
      "Something secret reached the repo. The commit history names everything — list it, then open the suspicious one.",
      "The key is burned forever (history is public). What's the IAM command that kills a key?",
      "Strange GPU instances are billing you by the minute. Inventory them, then terminate — triple-check the IDs.",
      "The secret file is still in the working tree. Remove it and commit.",
    ],
    path: [
      ["git log --oneline && git show f3a9c21", "find the leak commit"],
      ["aws iam list-access-keys", "identify the compromised key"],
      ["aws iam delete-access-key --access-key-id AKIA9X4QQ7EXAMPLE", "revoke FIRST — money second"],
      ["aws ec2 describe-instances", "inventory the damage"],
      ["aws ec2 terminate-instances --instance-ids i-9f8e7d6c i-9f8e7d6d i-9f8e7d6e", "kill the miners"],
      ["rm /srv/app/.env && git add . && git commit -m 'remove secrets'", "clean the tree (history rewrite comes later)"],
    ],
  },
  7: {
    goals: [
      "CI is red — the run log names the exact failing step. There's a gh command to view it.",
      "Engine mismatch: the workflow pins an old node. Where do GitHub workflows live in a repo?",
      "A fix that isn't pushed doesn't exist. add → commit → push.",
      "Push triggers CI — watch it go green, rerun if needed.",
    ],
    path: [
      ["gh run list && gh run view", "read the EBADENGINE error"],
      ["nano /srv/app/.github/workflows/deploy.yml", "node-version: 14 → 20"],
      ["git add . && git commit -m 'ci: fix node version' && git push", "ship it — push triggers CI"],
    ],
  },
  8: {
    goals: [
      "A container in a restart loop has last words. Two docker commands show them: one for output, one for state.",
      "OOMKilled inside a 256m limit. Two honest fixes: raise the cgroup, or revert the hungry code. Choose.",
      "Compose applies whatever the yml says — bring the stack up.",
      "Trust nothing — curl it.",
    ],
    path: [
      ["docker ps -a && docker logs api", "see the heap-out-of-memory death"],
      ["docker inspect api", "confirm OOMKilled:true, Memory:256m"],
      ["nano /srv/app/docker-compose.yml", "mem_limit: 256m → 512m (or git revert c4d0e9a)"],
      ["docker-compose up -d", "apply"],
      ["curl -I http://localhost", "verify"],
    ],
  },
  9: {
    goals: [
      "Web works, mobile doesn't — different HOSTNAMES. Ask DNS about the one that's failing.",
      "NXDOMAIN means no record. What IP should it have? The www record knows.",
      "Route53 takes a change-batch JSON — there's a template file in /srv/dns to fill in.",
      "dig until NOERROR, curl until 200.",
    ],
    path: [
      ["dig api.shipfa.st", "NXDOMAIN — proof it's DNS"],
      ["aws route53 list-resource-record-sets", "find the LB IP from www (203.0.113.10)"],
      ["nano /srv/dns/api-record.json", "Name: api.shipfa.st, Value: 203.0.113.10"],
      ["aws route53 change-resource-record-sets --hosted-zone-id Z0423 --change-batch file:///srv/dns/api-record.json", "UPSERT the record"],
      ["dig api.shipfa.st && curl https://api.shipfa.st/health", "verify both layers"],
    ],
  },
  10: {
    goals: [
      "Money is a metric. Cost Explorer by service — the top three lines ARE the incident.",
      "Idle staging boxes bill 24/7. Inventory, then stop them.",
      "A billion debug log lines = one config line. Find the logging config, calm it down, restart what reads it.",
      "The backup pushes terabytes through NAT. The script's own comment names the free path.",
    ],
    path: [
      ["aws ce get-cost-and-usage", "rank the bleeding"],
      ["aws ec2 describe-instances && aws ec2 stop-instances --instance-ids i-5t6y7u8i i-5t6y7u8j", "stop idle staging"],
      ["sed -i 's/level: debug/level: info/' /srv/app/config/logging.yml && docker restart api", "cut log volume at the source"],
      ["nano /opt/scripts/backup.sh", "add --endpoint-url (S3 gateway, free) per the comment"],
    ],
  },
  11: {
    goals: [
      "CrashLoopBackOff: the pod's logs and events name the missing thing. Read both.",
      "The deployment asks the secret for a key that doesn't exist. What keys DOES the secret have?",
      "Manifests are truth — fix the yaml, apply it.",
      "Watch pods go Running 2/2 before you believe anything.",
    ],
    path: [
      ["kubectl get pods && kubectl logs api-7d4f8bx2", "DATABASE_URL is not set"],
      ["kubectl describe pod api-7d4f8bx2", "events: couldn't find key DB_URL"],
      ["kubectl get secrets", "secret has DATABASE_URL — the deployment asks for DB_URL"],
      ["nano /srv/k8s/deployment.yml", "secretKeyRef key → DATABASE_URL"],
      ["kubectl apply -f /srv/k8s/deployment.yml && kubectl get pods", "apply and verify"],
    ],
  },
  12: {
    goals: [
      "502 at the edge, healthy pods — so the break is in ROUTING. Trace ingress → service → pod.",
      "The service listens on 3000; what port does the ingress send to? Compare.",
      "Fix the yaml, apply, curl until 200.",
    ],
    path: [
      ["curl -I https://shipfa.st && kubectl get pods", "502 but pods healthy → routing"],
      ["kubectl get svc && kubectl get ingress", "svc: 3000, ingress: 8080 — mismatch"],
      ["nano /srv/k8s/ingress.yml && kubectl apply -f /srv/k8s/ingress.yml", "port 8080 → 3000"],
      ["curl -I https://shipfa.st", "200"],
    ],
  },
  13: {
    goals: [
      "41 alerts, 1 real. Which alert names a resource that RUNS OUT? Disks run out; CPU just complains.",
      "ssh to the noisy node and find what's eating its disk.",
      "Thresholds that fire on normal operation train humans to ignore alerts. Raise cpu/mem to actually-abnormal.",
      "Prometheus reads rules at start — restart it.",
    ],
    path: [
      ["ssh node-2 && df -h && du -h /var/log/containers", "find the heap dumps"],
      ["sudo rm -r /var/log/containers/old-debug-dumps && exit", "clear the real problem"],
      ["nano /etc/prometheus/alerts.yml", "cpu>20 → cpu>85, mem>50 → mem>90"],
      ["sudo systemctl restart prometheus", "load the sane thresholds"],
    ],
  },
  14: {
    goals: [
      "The lock error prints everything you need — including the ID. Read errors fully before acting.",
      "Plan says it will DESTROY the https rule. Why? Because code is law and the console change isn't in code.",
      "Codify reality: add the 443 block to main.tf until plan says 'No changes'.",
      "Only apply a plan you've read and accepted.",
    ],
    path: [
      ["terraform plan", "read the lock error → ID 8f1c2a44"],
      ["terraform force-unlock 8f1c2a44", "clear the stale lock"],
      ["terraform plan", "see the destructive drift — do NOT apply"],
      ["nano /srv/infra/main.tf", "add the 443 ingress block (copy the 80 one)"],
      ["terraform plan && terraform apply", "'No changes' → safe apply"],
    ],
  },
  15: {
    goals: [
      "Latency 4s but everything 'up' — check what the app's logs complain about.",
      "maxmemory 64mb on a 16GB box, noeviction policy. That config has a laptop's name on it. Fix both lines.",
      "Configs load at start — restart redis.",
      "Verify p99 came back down.",
    ],
    path: [
      ["journalctl -u api", "OOM command not allowed — redis is full and refusing"],
      ["cat /etc/redis/redis.conf", "64mb + noeviction: dev config in prod"],
      ["nano /etc/redis/redis.conf", "maxmemory 2gb, maxmemory-policy allkeys-lru"],
      ["sudo systemctl restart redis && curl localhost", "restart + verify p99"],
    ],
  },
  16: {
    goals: [
      "Before patching a fleet, survey it: which hosts even answer?",
      "web-2 fails on apt with 'no space' — that's a per-host problem; go fix that host.",
      "web-4 isn't an ssh problem, it's a POWER problem. Check the cloud inventory.",
      "Re-run the playbook until the recap says ok=6.",
    ],
    path: [
      ["ansible all -m ping", "web-4 unreachable, others pong"],
      ["ansible-playbook /srv/ansible/patch.yml", "web-2 fails: disk full"],
      ["ssh web-2 && sudo rm /var/log/journal-archive/old.journal && exit", "free web-2's disk"],
      ["aws ec2 describe-instances && aws ec2 start-instances --instance-ids i-web4aaaa", "web-4 was stopped"],
      ["ansible-playbook /srv/ansible/patch.yml", "6/6 patched"],
    ],
  },
  17: {
    goals: [
      "40k req/s isn't fame. The access log shows the pattern: one path, one user-agent, one /16.",
      "Layer 1: rate-limit the abused endpoint in nginx (the config has the lines commented). Test before reload.",
      "Layer 2: drop the attacking subnet at the firewall.",
      "Confirm real users get 200s and the edge CPU breathes.",
    ],
    path: [
      ["tail -n 20 /var/log/nginx/access.log", "same path, python-requests, 185.220.0.0/16"],
      ["nano /etc/nginx/nginx.conf", "uncomment limit_req_zone + limit_req"],
      ["sudo nginx -t && sudo nginx -s reload", "test THEN reload — always"],
      ["sudo iptables -A INPUT -s 185.220.0.0/16 -j DROP", "drop the source"],
      ["curl -I https://shipfa.st", "verify recovery"],
    ],
  },
  18: {
    goals: [
      "48 instances obeying a broken signal. What changed this morning? The exporter repo's git log knows.",
      "Revert the hot-loop commit and push — CI redeploys, CPU falls, the SIGNAL heals.",
      "Now (and only now) scale the ASG down — otherwise it climbs right back.",
      "Check the cost projection so finance unclenches.",
    ],
    path: [
      ["aws autoscaling describe-auto-scaling-groups", "desired=48: the symptom"],
      ["cd /srv/exporter && git log --oneline && git show b7e2f10", "the 1ms hot loop"],
      ["git revert b7e2f10 && git push", "heal the signal first"],
      ["aws autoscaling update-auto-scaling-group --auto-scaling-group-name web-asg --desired-capacity 6 --max-size 12", "then the number"],
      ["aws ce get-cost-and-usage", "confirm the burn stops"],
    ],
  },
  19: {
    goals: [
      "Verify the damage with one psql query — and notice the replica still has the table. The clock is its lag.",
      "STOP WRITES before anything else. Scaling the app to zero protects the replica's copy.",
      "Promote the replica. The script exists; the courage you bring yourself.",
      "Point the app at the new primary (the configmap), apply it.",
      "Scale up, count the rows, breathe.",
    ],
    path: [
      ["psql -c 'select count(*) from user_sessions'", "relation does not exist — but the replica lags 4 min"],
      ["kubectl scale deploy/api --replicas=0", "freeze writes — protect the surviving copy"],
      ["bash /opt/scripts/promote_replica.sh", "promote the replica"],
      ["nano /srv/k8s/db-config.yml && kubectl apply -f /srv/k8s/db-config.yml", "DB_HOST → db-replica-1"],
      ["kubectl scale deploy/api --replicas=4 && psql -c 'select count(*) from user_sessions'", "restore + verify 41,082 rows"],
    ],
  },
  20: {
    goals: [
      "Confirm the blast radius: ping both regions. Dead is data, alive is hope.",
      "The EU standby was never re-enabled after the drill. Start it AND enable it.",
      "The failover record watches a dead endpoint (/healthz). Fix the JSON and UPSERT.",
      "curl until you see the EU banner.",
    ],
    path: [
      ["ping prod-use1 && ping prod-euw1", "us dead, eu alive"],
      ["ssh prod-euw1 && sudo systemctl start app && sudo systemctl enable app && exit", "wake the standby properly"],
      ["nano /srv/dns/failover.json", "healthcheck /healthz → /health, target 198.51.100.20"],
      ["aws route53 change-resource-record-sets --hosted-zone-id Z0423 --change-batch file:///srv/dns/failover.json", "fail over for real"],
      ["curl https://shipfa.st", "served from eu-west-1"],
    ],
  },
  21: {
    goals: [
      "Triage by blast radius: the bad deploy causes most 500s. There's a one-command rollback.",
      "The cert is a level-2 rerun — renew on edge-1, reload nginx. You've done this since the garage.",
      "Quota blocks scaling — Sam's ticket needs your confirmation in chat, THEN scale.",
      "curl until everything is green, then watch the clock NOT hit midnight.",
    ],
    path: [
      ["kubectl rollout undo deployment/api", "biggest bleed first"],
      ["ssh edge-1 && sudo certbot renew && sudo nginx -s reload && exit", "the garage-era ritual, executed calmly"],
      ["(confirm quota in chat) aws autoscaling update-auto-scaling-group --auto-scaling-group-name web-asg --desired-capacity 20 --max-size 24", "capacity through people, then API"],
      ["curl -I https://shipfa.st", "all green, 23:47"],
    ],
  },
};

/* Marco-as-Brent gates: tribal knowledge only Marco holds, until a runbook
 * exists. key = knowledge category (runbook written once removes all gates
 * of that key). */
export const TRIBAL = {
  4:  { key: "legacy-scripts", q: "where the garage-era ops scripts live", a: "they're in /opt/scripts/ — backup.sh is mine. cron for it is under ROOT's crontab, not yours. yes I know. garage rules." },
  6:  { key: "aws-account", q: "which IAM keys belong to whom", a: "AKIA9X4...EXAMPLE is my laptop CLI key (marco-cli). AKIA2P7... is the CI deployer — do NOT kill that one or deploys die." },
  10: { key: "aws-account", q: "what the staging boxes are for", a: "staging-loadtest was for the launch load test (done). staging-old is... honestly I forgot it existed. both safe to stop." },
  15: { key: "legacy-scripts", q: "where the redis config came from", a: "I scp'd my laptop's redis.conf to /etc/redis/redis.conf in 2025. the 64mb cap made sense on my laptop. it has not made sense since." },
  19: { key: "database", q: "the replica setup", a: "db-replica-1 streams from primary with ~4 min lag. promote script: /opt/scripts/promote_replica.sh. app reads DB_HOST from the db-config configmap in /srv/k8s/." },
  21: { key: "database", q: "what the confetti deploy touched", a: "api:9.0.0-rc1, only the promo banner — rollback to 8.4.2 is clean, no migrations in between. I checked TWICE this time." },
};

/* SOC 2 audit subplot — auditor messages by level id. */
export const AUDIT = {
  11: { at: 35, text: "Hi, Adrian from Meridian Audit (SOC 2 Type I engagement). Priya gave me read access to this channel. Pretend I'm not here. I will occasionally prove that I am." },
  13: { at: 40, text: "Observation for the record: 41 simultaneous alerts suggests alerting thresholds are not risk-calibrated (CC7.2). Watching with interest." },
  14: { at: 45, text: "Noting unmanaged infrastructure changes (console edits outside IaC) — that's a change-management finding unless remediated. Codifying it as code would remediate it. Just saying." },
  16: { at: 20, text: "CVE response timer started at 09:00. SLA per your own policy: 24h. I love a self-imposed deadline." },
  19: { at: 60, text: "For the record: production data modified by an engineer without a change ticket. I'll wait for the postmortem before writing anything in red ink." },
  21: { at: 45, text: "Final observation of the engagement: incident response tonight is textbook. Whoever built the runbooks — the report says 'mature operational controls'. Congratulations." },
};

/* Levels where a bad deploy is the trigger — the staging/automation
 * investment gives an early-warning message on these. */
export const DEPLOY_LEVELS = new Set([8, 11, 18, 21]);

/* "Similar scenarios you'll hit in the wild" — per level, for the debrief. */
export const VARIATIONS = {
  1: ["Docker eating the disk via unpruned images/layers — `docker system df`, then `docker system prune`.", "`journald` itself unbounded — cap it with `SystemMaxUse` in journald.conf.", "A single table's WAL or a core dump filling `/var` while the app looks 'fine'."],
  2: ["A wildcard cert covering many subdomains expiring and taking them ALL down at once.", "Cert renewed but a load balancer / CDN still serving the cached old one.", "An intermediate-CA chain issue: the leaf is valid but clients can't build the chain."],
  3: ["A service that starts manually but was never `enable`d — fine until the next reboot.", "`After=` ordering wrong, so the app starts before its database is ready.", "A unit referencing an env file that moved, failing with status=203."],
  4: ["Backups that 'run' but write 0-byte files because the DB credential rotated.", "Backups present but never restore-tested — they're corrupt and nobody knew.", "Retention misconfigured: disk fills with months of dumps, or they're deleted too soon."],
  5: ["`known_hosts` mismatch after a host rebuild blocking all automation.", "`fail2ban` banning the office IP after a deploy script retried too fast.", "A sudoers syntax error locking everyone out of privilege escalation."],
  6: ["A token in CI logs or a public S3 bucket instead of a commit.", "A leaked key used to exfiltrate the database rather than mine crypto.", "Secrets in an old commit even after deletion — history rewrite + rotation required."],
  7: ["A required CI secret missing on a forked-PR build.", "A flaky test failing 1-in-5 runs and blocking deploys intermittently.", "A runner image update changing the default toolchain version."],
  8: ["A memory leak that OOMs hours after deploy, not immediately.", "A JVM/Node heap flag mismatched to the container limit.", "A noisy-neighbor container starving others on the same host."],
  9: ["A TTL set too long, so a DNS fix takes hours to propagate globally.", "A dangling CNAME pointing at a decommissioned service (subdomain takeover risk).", "Split-horizon DNS resolving differently inside vs outside the VPC."],
  10: ["Cross-AZ data transfer charges quietly dwarfing compute.", "An unbounded CloudWatch/log retention bill.", "A forgotten managed service (NAT, load balancer, RDS) with no traffic."],
  11: ["An image tag that doesn't exist → ImagePullBackOff instead of config error.", "A readiness probe pointed at the wrong path, so pods never go Ready.", "A ConfigMap renamed but the Deployment still mounts the old name."],
  12: ["A Service selector not matching pod labels → endpoints empty, 503s.", "An ingress class annotation missing so no controller claims it.", "mTLS/port-name mismatch between Service and container port."],
  13: ["A pager storm from a flapping health check masking a real outage.", "Alert routing misconfigured so criticals go to an unwatched channel.", "Thresholds in absolute values that don't scale as traffic grows."],
  14: ["A `terraform destroy` run against the wrong workspace/environment.", "Provider version bump changing a default and forcing a resource replace.", "Two engineers applying concurrently, clobbering each other's state."],
  15: ["Connection-pool exhaustion masquerading as 'the database is slow'.", "A cache stampede after a flush — every miss hits the DB at once.", "TTLs too long serving stale data after a write."],
  16: ["A kernel CVE needing a coordinated reboot rollout across the fleet.", "Config drift: one host hand-edited and out of sync with the playbook.", "A package mirror outage breaking `apt` mid-rollout."],
  17: ["A legit traffic spike (launch/Black Friday) indistinguishable from an attack at first.", "An L7 attack on an expensive endpoint (search, export) at low request rates.", "A scraper rotating IPs faster than you can block them — rate-limit, don't whack-a-mole."],
  18: ["A retry storm: clients retrying failures and amplifying the load.", "An HPA scaling on the wrong metric (CPU when the bottleneck is I/O).", "Autoscaling hitting an account quota and silently failing to add capacity."],
  19: ["A migration locking a hot table and stalling all writes (no destructive drop needed).", "`DELETE` without a `WHERE` clause on prod.", "Restoring from backup only to find the backup predates critical data."],
  20: ["A failover that works but the standby can't handle full production load.", "Stateful data not replicated, so failover loses recent writes.", "DNS/health-check failover firing on a false positive and flapping."],
  21: ["Three unrelated issues coinciding under peak load — triage by blast radius.", "A 'safe' feature-flag flip behaving differently at scale.", "The calm-sequencing test: rollback first, parallelize independent fixes, unblock via people."],
};
