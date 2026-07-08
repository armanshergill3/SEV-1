/* Levels 11–21: SERIES A (k8s, monitoring, terraform), SERIES B (ansible,
 * ddos, autoscaling, database disaster, failover) and the pre-IPO finale. */
import {
  makeWorld, makeHost, makeRepo, makeContainer, makePod, baseFs, dir, file, svc,
  getNode, pushAlert,
} from "./world.js";

const k8sBase = () => ({
  nodes: [{ name: "node-1", status: "Ready" }, { name: "node-2", status: "Ready" }, { name: "node-3", status: "Ready" }],
  pods: [], deployments: [], services: [], ingresses: [], events: [], secrets: [],
});

export const LEVELS_B = [

/* ================= L11 — CRASHLOOP ENV ================= */
{
  id: 11, stage: 2, title: "CrashLoopBackOff, my old friend", domain: "kubernetes",
  sev: "SEV-1", par: 480,
  brief: "First week on Kubernetes. The api deployment crashloops after Marco's 'simple' release. The architect who insisted on k8s is on a beach, unreachable.",
  real: { label: "Missing/renamed env+secret is the #1 rookie crashloop in kubernetes-failure-stories", url: "https://raw.githubusercontent.com/hjacobs/kubernetes-failure-stories/master/README.md" },
  hints: [
    "`kubectl get pods` → CrashLoopBackOff. `kubectl logs api-...` → what's missing?",
    "`kubectl describe pod api-...` shows env. The deployment yaml references secret key `DB_URL` but the secret has `DATABASE_URL` (kubectl get secrets).",
    "Fix /srv/k8s/deployment.yml (secretKeyRef name), `kubectl apply -f /srv/k8s/deployment.yml`, watch pods go Running.",
  ],
  build() {
    const fs = baseFs("you", {
      srv: { k8s: dir({ "deployment.yml": file("apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: api\nspec:\n  replicas: 2\n  template:\n    spec:\n      containers:\n      - name: api\n        image: shipfast/api:3.0.0\n        env:\n        - name: DATABASE_URL\n          valueFrom:\n            secretKeyRef:\n              name: app-secrets\n              key: DB_URL") }) },
    });
    const h = makeHost("ops-1", { fs, services: {} });
    const k8s = k8sBase();
    const mkApiPod = (n, broken) => makePod(`api-7d4f8b${n}`, { deployment: "api", ready: !broken, status: broken ? "CrashLoopBackOff" : "Running", restarts: broken ? 8 : 0, image: "shipfast/api:3.0.0",
      env: broken ? { NODE_ENV: "production" } : { NODE_ENV: "production", DATABASE_URL: "postgres://…" },
      logs: broken ? ["FATAL: environment variable DATABASE_URL is not set", "    at Object.config (/app/src/db.js:12)", "process exited with code 1"] : ["server listening on :3000"],
      events: broken ? ["Warning  BackOff  restarting failed container", "Warning  CreateContainerConfigError  couldn't find key DB_URL in Secret default/app-secrets"] : [] });
    k8s.pods = [mkApiPod("x2", true), mkApiPod("k9", true), makePod("web-5c9d1", { image: "shipfast/web:1.9", logs: ["ok"] })];
    k8s.deployments = [{ name: "api", replicas: 2, ready: 0 }, { name: "web", replicas: 1, ready: 1 }];
    k8s.services = [{ name: "api", type: "ClusterIP", ip: "10.96.12.4", ports: "3000/TCP" }];
    k8s.secrets = [{ name: "app-secrets", data: 1, keys: ["DATABASE_URL"] }];
    k8s.events = [{ type: "Warning", reason: "CreateContainerConfigError", obj: "pod/api-7d4f8bx2", msg: "couldn't find key DB_URL in Secret default/app-secrets" }];
    const world = makeWorld({ hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } }, k8s });
    return {
      world,
      comps: () => [
        { name: "ingress", st: "up" },
        { name: "api pods", st: k8s.deployments[0].ready >= 2 ? "up" : "down" },
        { name: "web", st: "up" },
        { name: "secret", st: "up" },
      ],
      siteUp: () => k8s.deployments[0].ready >= 1,
      goals: [
        { text: "Read the crashloop logs/events", check: (w, g) => g.flag("sawLogs") },
        { text: "Fix the secretKeyRef (DB_URL → DATABASE_URL) in deployment.yml", check: () => /key:\s*DATABASE_URL/.test(getNode(h, "/srv/k8s/deployment.yml")?.content || "") },
        { text: "Apply the fixed manifest", check: (w) => w.flags.applied },
        { text: "Both api pods Running and ready", check: () => k8s.deployments[0].ready >= 2 },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 deploy api:3.0.0 → pods CrashLoopBackOff (0/2 ready) — error budget burning" },
        { at: 14, from: "marco", text: "I renamed the env var to DB_URL because it's 'cleaner'. I renamed it in the DEPLOYMENT. was I supposed to rename it somewhere else 🙃" },
        { at: 50, from: "priya", text: "the architect said kubernetes would make things 'self-healing'?? it is self-HURTING" },
        { on: "goal:1", from: "marco", text: "so the secret keeps the OLD name and the deployment must MATCH it. kubernetes is just spicy spreadsheets" },
        { on: "goal:3", from: "priya", text: "green pods!! I'm telling the board k8s was my idea now" },
      ],
      rootCause: { q: "Root cause?", options: [
        "Bad image build",
        "Deployment referenced secret key DB_URL which doesn't exist — pods died on config, then crashloop backoff",
        "Node out of resources",
        "Cluster DNS failure",
      ], correct: 1 },
      hooks: {
        k8sSeen(game) { game.setFlag("sawLogs"); },
        kubeApply(content, path, w, game) {
          if (!/key:\s*DATABASE_URL/.test(content)) {
            return { code: 1, lines: [{ text: "deployment.apps/api configured — but pods still reference missing key (check secretKeyRef.key)", cls: "t-err" }] };
          }
          w.flags.applied = true;
          k8s.pods = k8s.pods.filter((p) => p.deployment !== "api");
          k8s.pods.unshift(mkApiPod("n1", false), mkApiPod("n2", false));
          k8s.deployments[0].ready = 2;
          game.onMutation("kube-apply", path);
          return { code: 0, lines: [{ text: "deployment.apps/api configured", cls: "t-ok" }, { text: "→ rollout: 2/2 new pods Running", cls: "t-ok" }] };
        },
        httpRequest: (url, w, game) => k8s.deployments[0].ready >= 1 ? { code: 200, body: "api ok" } : { code: 503, body: "503 no healthy upstream" },
      },
      series: { "5xx/s": [0, 140, 180, 175], "ready pods": [2, 0, 0, 0] },
    };
  },
},

/* ================= L12 — INGRESS PORT ================= */
{
  id: 12, stage: 2, title: "502: the loneliest status code", domain: "kubernetes / ingress",
  sev: "SEV-1", par: 420,
  brief: "Someone 'tidied' the k8s manifests in a refactor PR. Now the ingress sends traffic to a port nobody is listening on. The pods are fine. The users are not.",
  real: { label: "Service/port mismatches behind ingresses: a classic of kubernetes-failure-stories", url: "https://raw.githubusercontent.com/hjacobs/kubernetes-failure-stories/master/README.md" },
  hints: [
    "`curl -I https://shipfa.st` → 502. Pods are Running (`kubectl get pods`). So: routing.",
    "`kubectl get svc` → api service listens 3000. `kubectl get ingress` + /srv/k8s/ingress.yml → ingress targets 8080. Mismatch.",
    "Fix ingress.yml port to 3000, `kubectl apply -f /srv/k8s/ingress.yml`, curl until 200.",
  ],
  build() {
    const fs = baseFs("you", {
      srv: { k8s: dir({ "ingress.yml": file("apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: main\nspec:\n  rules:\n  - host: shipfa.st\n    http:\n      paths:\n      - path: /\n        backend:\n          service:\n            name: api\n            port:\n              number: 8080") }) },
    });
    const h = makeHost("ops-1", { fs, services: {} });
    const k8s = k8sBase();
    k8s.pods = [makePod("api-66fb1", { deployment: "api", logs: ["listening :3000"] }), makePod("api-66fb2", { deployment: "api", logs: ["listening :3000"] })];
    k8s.deployments = [{ name: "api", replicas: 2, ready: 2 }];
    k8s.services = [{ name: "api", type: "ClusterIP", ip: "10.96.12.4", ports: "3000/TCP" }];
    k8s.ingresses = [{ name: "main", host: "shipfa.st", address: "203.0.113.10", port: 8080 }];
    const world = makeWorld({ hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } }, k8s });
    return {
      world,
      comps: (w) => [
        { name: "ingress", st: w.flags.fixed ? "up" : "down" },
        { name: "svc api:3000", st: "up" },
        { name: "pods 2/2", st: "up" },
      ],
      siteUp: (w) => !!w.flags.fixed,
      goals: [
        { text: "Confirm 502 at the edge but healthy pods", check: (w, g) => g.flag("sawMismatch") },
        { text: "Fix the ingress port (3000)", check: () => /number:\s*3000/.test(getNode(h, "/srv/k8s/ingress.yml")?.content || "") },
        { text: "Apply and verify 200", check: (w) => !!w.flags.fixed && !!w.flags.verified },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 edge 502 rate 100% — upstream connect error to 10.96.12.4:8080" },
        { at: 12, from: "lena", text: "the refactor PR said 'no functional changes' 😐 it had 47 files 😐😐" },
        { on: "goal:1", from: "marco", text: "8080 vs 3000. one number. FORTY-SEVEN FILES and it's one number" },
        { on: "goal:2", from: "priya", text: "up! adding 'no functional changes' to the list of banned phrases, next to 'quick question'" },
      ],
      rootCause: { q: "Root cause?", options: [
        "Pods were unhealthy",
        "The refactor changed the ingress backend port to one the service doesn't expose",
        "nginx ingress controller crashed",
        "DNS pointed at the wrong LB",
      ], correct: 1 },
      hooks: {
        k8sSeen(game) { game.setFlag("sawMismatch"); },
        kubeApply(content, path, w, game) {
          if (!/number:\s*3000/.test(content)) return { code: 1, lines: [{ text: "ingress configured — but backend port still wrong", cls: "t-err" }] };
          w.flags.fixed = true; k8s.ingresses[0].port = 3000;
          game.onMutation("kube-apply", path);
          return { code: 0, lines: [{ text: "ingress.networking.k8s.io/main configured", cls: "t-ok" }] };
        },
        httpRequest(url, w, game) {
          if (!w.flags.fixed) { game.setFlag("sawMismatch"); return { code: 502, body: "502 Bad Gateway — upstream connect error :8080" }; }
          game.setFlag("verified"); return { code: 200, body: "shipfa.st" };
        },
      },
      series: { "502/s": [0, 220, 240, 235], "pod health": [2, 2, 2, 2] },
    };
  },
},

/* ================= L13 — ALERT FATIGUE ================= */
{
  id: 13, stage: 2, title: "The boy who cried CRITICAL", domain: "monitoring",
  sev: "SEV-2", par: 540,
  brief: "41 alerts are firing. Forty are noise from thresholds someone set to 'paranoid'. One is real and getting worse. You've been paged 9 times since midnight.",
  real: { label: "Alert fatigue burying real incidents is a recurring theme in SRE postmortems and r/sre 'on-call horror' threads", url: "https://hn.algolia.com/api/v1/search?query=alert%20fatigue%20on-call&tags=story" },
  hints: [
    "Triage the alert panel: 'cpu > 20%' on every box is noise. 'node-2 disk 91%' is real and climbing.",
    "Fix the real one first: `ssh node-2`, find what's eating disk (du / find), clear it.",
    "Then fix the rules: /etc/prometheus/alerts.yml — cpu 20→85, memory 50→90, keep disk at 85. Reload with `sudo systemctl restart prometheus`.",
  ],
  build() {
    const ops = makeHost("ops-1", {
      fs: baseFs("you", { etc: { prometheus: dir({ "alerts.yml": file("groups:\n- name: everything\n  rules:\n  - alert: HighCPU\n    expr: cpu_percent > 20\n  - alert: HighMemory\n    expr: mem_percent > 50\n  - alert: DiskFilling\n    expr: disk_percent > 85\n  - alert: PodRestart\n    expr: restarts > 0") }) } }),
      services: { prometheus: svc({ desc: "metrics & alerting" }) },
    });
    const node2 = makeHost("node-2", {
      ip: "10.0.2.12",
      fs: baseFs("you", { varlog: { "containers": dir({ "old-debug-dumps": dir({ "heap-1.dump": file("", { size: 6.2e9 }), "heap-2.dump": file("", { size: 7.1e9 }), "heap-3.dump": file("", { size: 5.8e9 }) }) }) } }),
      disks: [{ mount: "/", fs: "/dev/nvme0n1", sizeG: 80, usedG: 73.1 }],
      services: { kubelet: svc({ desc: "k8s node agent" }) },
    });
    const world = makeWorld({ hosts: { "ops-1": ops, "node-2": node2 }, start: "ops-1", dns: { "shipfa.st": { A: "203.0.113.10" } } });
    for (let i = 0; i < 8; i++) pushAlert(world, "warn", `HighCPU node-${(i % 3) + 1}`, `cpu 2${i}% > 20%`);
    pushAlert(world, "crit", "DiskFilling node-2", "disk 91% and rising");
    for (let i = 0; i < 3; i++) pushAlert(world, "warn", `HighMemory web-${i}`, `mem 5${i}% > 50%`);
    return {
      world,
      comps: () => [
        { name: "node-1", st: "up" },
        { name: "node-2 disk", st: node2.disks[0].usedG / 80 > 0.85 ? "down" : "up" },
        { name: "node-3", st: "up" },
        { name: "alert rules", st: /cpu_percent > 8\d/.test(getNode(ops, "/etc/prometheus/alerts.yml")?.content || "") ? "up" : "warn" },
      ],
      siteUp: () => true,
      goals: [
        { text: "Find the one real alert among the noise (node-2 disk)", check: (w, g) => g.flag("foundReal") },
        { text: "Clear node-2's disk below 80% (old heap dumps)", check: () => node2.disks[0].usedG / 80 < 0.8 },
        { text: "Raise the noisy thresholds (cpu ≥80, mem ≥85) in alerts.yml", check: () => {
            const c = getNode(ops, "/etc/prometheus/alerts.yml")?.content || "";
            return /cpu_percent > (8\d|9\d)/.test(c) && /mem_percent > (8\d|9\d)/.test(c);
          } },
        { text: "Restart prometheus to load the new rules", check: (w) => !!w.flags.promReloaded },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "⚠⚠⚠ 41 alerts firing. 9 pages sent to: you. have a normal day" },
        { at: 16, from: "marco", text: "I set the thresholds 'conservative' so we'd 'never miss anything'. we now miss everything because nobody reads 41 alerts" },
        { at: 60, from: "priya", text: "you look terrible (caring, not mean). when did you last sleep through a night?" },
        { on: "goal:1", from: "alertbot", text: "✅ DiskFilling node-2 resolved. (this alert was real. it remembers who believed in it)" },
        { on: "goal:3", from: "priya", text: "9 pages a night → only real ones now. adding 'alert hygiene' to the SOC2 doc and 'sleep' to your calendar" },
      ],
      rootCause: { q: "The deeper lesson?", options: [
        "Monitoring is overrated",
        "Alerts that don't require action train humans to ignore alerts — the real disk alert was buried under noise",
        "node-2 needed a bigger disk",
        "Prometheus was misconfigured by default",
      ], correct: 1 },
      hooks: {
        onMutation(kind, d, w, game) {
          if (kind === "ssh" && d === "node-2") game.setFlag("foundReal");
          if (kind === "svc-start" && d === "prometheus") {
            const c = getNode(ops, "/etc/prometheus/alerts.yml")?.content || "";
            if (/cpu_percent > (8\d|9\d)/.test(c)) { w.flags.promReloaded = true; w.monitoring.alerts = w.monitoring.alerts.filter((a) => a.sev === "crit" && node2.disks[0].usedG / 80 > 0.85); }
          }
          if (kind === "rm" || kind === "truncate") {
            if (node2.disks[0].usedG / 80 < 0.85) { for (const a of w.monitoring.alerts) if (a.name.includes("node-2")) a.active = false; }
          }
        },
        httpRequest: () => ({ code: 200, body: "shipfa.st" }),
      },
      series: { "alerts firing": [38, 40, 41, 41], "pages to you": [2, 5, 7, 9] },
    };
  },
},

/* ================= L14 — TERRAFORM LOCK + DRIFT ================= */
{
  id: 14, stage: 2, title: "terraform plan: 1 to destroy (it's prod)", domain: "terraform",
  sev: "SEV-2", par: 540,
  brief: "Marco's terraform apply crashed mid-run and left the state locked. Worse: someone clicked changes into the AWS console last week, so the config has drifted — and the plan wants to 'fix' prod by destroying things.",
  real: { label: "State locks and console-drift destroys are the two great Terraform fears (r/Terraform passim)", url: "https://hn.algolia.com/api/v1/search?query=terraform%20destroy%20accident&tags=story" },
  hints: [
    "`terraform plan` → state locked. Read the lock info, then `terraform force-unlock 8f1c2a44` (the ID from the error).",
    "Now plan shows: security group rule for :443 will be REMOVED (someone added it in the console). Don't apply that — codify it instead.",
    "Add the 443 ingress block to /srv/infra/main.tf (copy the 80 block), `terraform plan` → 'no changes', then `terraform apply`.",
  ],
  build() {
    const fs = baseFs("you", {
      srv: { infra: dir({ "main.tf": file('resource "aws_security_group" "web" {\n  name = "web-sg"\n\n  ingress {\n    from_port = 80\n    to_port   = 80\n    protocol  = "tcp"\n    cidr_blocks = ["0.0.0.0/0"]\n  }\n}\n\nresource "aws_instance" "prod" {\n  ami           = "ami-0abc123"\n  instance_type = "t3.large"\n}') }) },
    });
    const h = makeHost("ops-1", { fs, services: {} });
    const world = makeWorld({
      hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } },
      tf: { locked: true, lockId: "8f1c2a44", resources: [{ addr: "aws_security_group.web" }, { addr: "aws_instance.prod" }], consoleDrift: true },
    });
    return {
      world,
      comps: (w) => [
        { name: "state lock", st: w.tf.locked ? "down" : "up" },
        { name: "sg drift", st: w.tf.consoleDrift ? "warn" : "up" },
        { name: "prod :443", st: "up" },
      ],
      siteUp: () => true,
      goals: [
        { text: "Unlock the stale state lock (correct lock ID)", check: (w) => !w.tf.locked },
        { text: "Read the plan — recognize the destructive change", check: (w, g) => g.flag("sawPlan") },
        { text: "Codify the console change (443 ingress in main.tf) until plan is clean", check: (w, g) => g.flag("cleanPlan") },
        { text: "Apply safely", check: (w) => !!w.flags.applied },
      ],
      msgs: [
        { at: 1, from: "marco", text: "my terraform apply died when my wifi dropped and now it says LOCKED?? am I... am I the lock" },
        { at: 40, from: "priya", text: "also heads-up, two weeks ago I added the https rule in the AWS console myself. it was one click! the console SUGGESTED it!" },
        { on: "goal:1", from: "marco", text: "wait the plan wants to DELETE the https rule?? because it's not in the code?? terraform really said 'if I didn't write it, it dies'" },
        { on: "goal:3", from: "priya", text: "okay new rule, I don't click things in the console anymore. the console and I are on a break" },
      ],
      rootCause: { q: "Why did the plan want to destroy a working rule?", options: [
        "Terraform bug",
        "State corruption from the crashed apply",
        "Manual console changes aren't in code; terraform treats reality that differs from config as something to revert",
        "Wrong AWS region",
      ], correct: 2 },
      hooks: {
        tfPlan(w, game) {
          const tf = getNode(h, "/srv/infra/main.tf")?.content || "";
          const has443 = /from_port\s*=\s*443/.test(tf);
          game.setFlag("sawPlan");
          if (!has443 && w.tf.consoleDrift) {
            return { code: 2, lines: [
              { text: "aws_security_group.web: Refreshing state...", cls: "t-dim" },
              { text: "  ~ ingress rule :443 (added outside Terraform) will be REMOVED", cls: "t-err" },
              { text: "Plan: 0 to add, 1 to change (destructive), 0 to destroy.", cls: "t-warn" },
              { text: "⚠ applying this would drop HTTPS on prod.", cls: "t-warn" },
            ] };
          }
          game.setFlag("cleanPlan"); w.tf.consoleDrift = false;
          return { code: 0, lines: [{ text: "No changes. Your infrastructure matches the configuration.", cls: "t-ok" }] };
        },
        tfApply(w, game) {
          const tf = getNode(h, "/srv/infra/main.tf")?.content || "";
          if (!/from_port\s*=\s*443/.test(tf) && w.tf.consoleDrift) {
            game.recklessAction("applied a destructive plan — HTTPS dropped for 4 minutes");
            return { code: 1, lines: [{ text: "aws_security_group.web: Modifying... rule :443 destroyed", cls: "t-err" }, { text: "⚠ alerts: TLS connection failures spiking. Re-add the rule (in code this time).", cls: "t-err" }] };
          }
          w.flags.applied = true;
          return { code: 0, lines: [{ text: "Apply complete! Resources: 0 added, 1 changed, 0 destroyed.", cls: "t-ok" }] };
        },
        tfValidate: () => ({ code: 0, lines: [{ text: "Success! The configuration is valid.", cls: "t-ok" }] }),
        httpRequest: () => ({ code: 200, body: "shipfa.st" }),
      },
      series: { "drift items": [1, 1, 1, 1], "applies blocked": [1, 1, 1, 1] },
    };
  },
},

/* ================= L15 — REDIS EVICTION ================= */
{
  id: 15, stage: 2, title: "Redis remembers the dev laptop fondly", domain: "linux / caching",
  sev: "SEV-1", par: 480,
  brief: "API latency went vertical. Redis is full — still running with the 64mb dev config that got scp'd to prod a year ago — and its policy is to reject writes rather than evict.",
  real: { label: "redis 'OOM command not allowed' from leftover dev maxmemory configs: a ServerFault evergreen", url: "https://api.stackexchange.com/2.3/search/advanced?site=serverfault&q=redis%20OOM%20command%20not%20allowed" },
  hints: [
    "`journalctl -u api` / app logs → 'OOM command not allowed when used memory > maxmemory'.",
    "`cat /etc/redis/redis.conf` → maxmemory 64mb, maxmemory-policy noeviction. That's a dev config on a 16GB prod box.",
    "Set maxmemory 2gb and maxmemory-policy allkeys-lru, then `sudo systemctl restart redis`. Verify latency falls (curl).",
  ],
  build() {
    const fs = baseFs("you", {
      etc: { redis: dir({ "redis.conf": file("# copied from marco-laptop 2025-03-02\nmaxmemory 64mb\nmaxmemory-policy noeviction\nsave 900 1") }) },
    });
    const h = makeHost("cache-1", {
      ip: "10.0.1.30", fs, mem: { totalM: 16384, usedM: 2400 },
      services: {
        redis: svc({ desc: "in-memory cache", journal: ["redis[833]: WARNING maxmemory 64mb reached", "redis[833]: OOM command not allowed when used memory > 'maxmemory'"] }),
        api: svc({ desc: "api (co-located, garage habits die hard)", journal: ["api: redis error: OOM command not allowed", "api: falling back to db for ALL reads — latency 4100ms"] }),
      },
    });
    const world = makeWorld({ hosts: { "cache-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } } });
    return {
      world,
      comps: (w) => [
        { name: "api", st: w.flags.redisFixed ? "up" : "warn" },
        { name: "redis 64mb", st: w.flags.redisFixed ? "up" : "down" },
        { name: "p99 4.1s", st: w.flags.redisFixed ? "up" : "down" },
      ],
      siteUp: (w) => !!w.flags.redisFixed,
      goals: [
        { text: "Find the OOM evidence in logs", check: (w, g) => g.flag("sawRedis") },
        { text: "Fix redis.conf (maxmemory ≥1gb, policy allkeys-lru)", check: () => {
            const c = getNode(h, "/etc/redis/redis.conf")?.content || "";
            return /maxmemory\s+(\d+(gb|g)|[1-9]\d{3,}mb)/i.test(c) && /allkeys-lru/.test(c);
          } },
        { text: "Restart redis with the new config", check: (w) => !!w.flags.redisFixed },
        { text: "Verify the api is fast again", check: (w, g) => g.flag("verified") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 p99 latency 4100ms (slo: 300ms) — db read rate 60x normal" },
        { at: 20, from: "marco", text: "found it in the config header: 'copied from marco-laptop'. past me strikes again. past me is my nemesis" },
        { on: "goal:1", from: "marco", text: "noeviction means it just REFUSES?? I'd assumed cache full = forgets old stuff. like me" },
        { on: "goal:3", from: "lena", text: "search is instant again. a user emailed 'did you upgrade servers?' no, carl. we read a config file" },
      ],
      rootCause: { q: "Root cause?", options: [
        "Redis memory leak",
        "Dev config in prod: 64mb cap + noeviction → writes rejected → cache useless → all reads hit the db",
        "Network latency to redis",
        "API needed more replicas",
      ], correct: 1 },
      hooks: {
        redisSeen(game) { game.setFlag("sawRedis"); },
        tryStartService(name, s, w) {
          if (name !== "redis") return true;
          const c = getNode(h, "/etc/redis/redis.conf")?.content || "";
          if (/maxmemory\s+(\d+(gb|g)|[1-9]\d{3,}mb)/i.test(c) && /allkeys-lru/.test(c)) { w.flags.redisFixed = true; return true; }
          return "redis restarted — but still capped (config unchanged). p99 still 4s.";
        },
        httpRequest(url, w, game) {
          if (w.flags.redisFixed) { game.setFlag("verified"); return { code: 200, body: "ok (p99: 240ms)" }; }
          return { code: 200, body: "ok (p99: 4100ms — technically up, spiritually down)" };
        },
      },
      series: { "p99 ms": [240, 3900, 4100, 4150], "cache hit %": [96, 4, 2, 2] },
    };
  },
},

/* ================= L16 — ANSIBLE FLEET ================= */
{
  id: 16, stage: 3, title: "Patch six servers before the scanner does", domain: "ansible",
  sev: "SEV-2", par: 600,
  brief: "A critical OpenSSL CVE dropped this morning. Six web hosts need patching today — SOC2 says so, the scanner says so, Priya's lawyer says so. The playbook fails on two hosts.",
  real: { label: "Fleet patching with stragglers (disk-full apt failures, dead ssh) is the daily bread of r/ansible", url: "https://hn.algolia.com/api/v1/search?query=openssl%20critical%20vulnerability&tags=story" },
  hints: [
    "`ansible all -m ping` — web-4 is unreachable, the rest pong. `ansible-playbook /srv/ansible/patch.yml` — web-2 fails on apt (disk full).",
    "web-2: `ssh web-2`, free the disk (find the big thing in /var/log), exit. web-4: it's powered off — `aws ec2 describe-instances` → start it.",
    "Re-run with `ansible-playbook /srv/ansible/patch.yml` until 6/6 ok=patched.",
  ],
  build() {
    const mkWeb = (n, opts = {}) => makeHost(`web-${n}`, {
      ip: `10.0.3.1${n}`,
      fs: baseFs("you", n === 2 ? { varlog: { "journal-archive": dir({ "old.journal": file("", { size: 17e9 }) }) } } : {}),
      disks: n === 2 ? [{ mount: "/", fs: "/dev/vda1", sizeG: 20, usedG: 19.7 }] : undefined,
      services: { nginx: svc({ desc: "web" }) },
      reachable: opts.reachable ?? true,
    });
    const hosts = { "ops-1": makeHost("ops-1", { fs: baseFs("you", { srv: { ansible: dir({ "patch.yml": file("---\n- hosts: web\n  become: yes\n  tasks:\n    - name: update openssl\n      apt:\n        name: openssl\n        state: latest\n        update_cache: yes"), "inventory.ini": file("[web]\nweb-1\nweb-2\nweb-3\nweb-4\nweb-5\nweb-6") }) } }), services: {} }) };
    for (let i = 1; i <= 6; i++) hosts[`web-${i}`] = mkWeb(i, { reachable: i !== 4 });
    const world = makeWorld({
      hosts, start: "ops-1", dns: { "shipfa.st": { A: "203.0.113.10" } },
      ansible: { hosts: [1, 2, 3, 4, 5, 6].map((i) => ({ name: `web-${i}`, get reachable() { return hosts[`web-${i}`].reachable; }, patched: false })) },
      aws: { instances: [
        { id: "i-web4aaaa", type: "t3.small", state: "stopped", name: "web-4", az: "us-east-1a" },
        ...[1, 2, 3, 5, 6].map((i) => ({ id: `i-web${i}xxxx`, type: "t3.small", state: "running", name: `web-${i}`, az: "us-east-1a" })),
      ], iamKeys: [], s3: {}, costs: [{ service: "EC2", amount: 120 }] },
    });
    return {
      world,
      comps: (w) => w.ansible.hosts.map((hh) => ({ name: hh.name + (hh.patched ? " ✓" : ""), st: hh.patched ? "up" : hh.reachable ? "warn" : "down" })),
      siteUp: () => true,
      goals: [
        { text: "Survey the fleet (ansible ping)", check: (w, g) => g.flag("pinged") },
        { text: "Fix web-2 (apt failing: disk full)", check: (w) => hosts["web-2"].disks[0].usedG / 20 < 0.85 },
        { text: "Fix web-4 (instance stopped — start it)", check: () => hosts["web-4"].reachable },
        { text: "Playbook green on all 6 (openssl patched)", check: (w) => w.ansible.hosts.every((hh) => hh.patched) },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔶 CVE-2026-31337 (openssl, CVSS 9.8) — 6 hosts flagged by scanner. SOC2 SLA: patch within 24h" },
        { at: 25, from: "priya", text: "the auditor emailed about the CVE before OUR SCANNER did. how does he KNOW. is he in the walls" },
        { on: "goal:1", from: "marco", text: "web-2's disk is full of... journal archives? from 2024?? who archives logs onto the same disk (it was me)" },
        { on: "goal:2", from: "sam", text: "web-4 was STOPPED?? I stopped it last sprint to 'save money' and forgot. I have learned what tags are for" },
        { on: "goal:3", from: "priya", text: "6/6 patched, scanner green, auditor sent a thumbs up emoji. a THUMBS UP. frame it" },
      ],
      rootCause: { q: "Best practice this level teaches?", options: [
        "Patch manually, ansible is overkill",
        "Fleet operations always have stragglers — automation plus per-host diagnosis (disk, power, ssh) is the real skill",
        "Never stop instances",
        "Disable the security scanner",
      ], correct: 1 },
      hooks: {
        pingSeen(game) { game.setFlag("pinged"); },
        awsExtra(args, w, game) {
          if (args[0] === "ec2" && args[1] === "start-instances") {
            const ids = args.filter((a) => a.startsWith("i-"));
            const lines = [];
            for (const id of ids) {
              const inst = w.aws.instances.find((x) => x.id === id);
              if (!inst) { lines.push({ text: `InvalidInstanceID.NotFound: ${id}`, cls: "t-err" }); continue; }
              inst.state = "running";
              if (inst.name === "web-4") hosts["web-4"].reachable = true;
              lines.push({ text: `${id} (${inst.name})  stopped → pending → running`, cls: "t-ok" });
            }
            game.onMutation("ec2-start", ids.join(","));
            return { code: 0, lines };
          }
          return null;
        },
        playbookRun(content, args, w, game) {
          const lines = [{ text: "PLAY [web] " + "*".repeat(40), cls: "t-dim" }];
          let failed = 0;
          for (const hh of w.ansible.hosts) {
            const hostObj = hosts[hh.name];
            if (!hh.reachable) { lines.push({ text: `fatal: [${hh.name}]: UNREACHABLE! ssh timeout`, cls: "t-err" }); failed++; continue; }
            if (hostObj.disks[0].usedG / hostObj.disks[0].sizeG > 0.95) {
              lines.push({ text: `fatal: [${hh.name}]: FAILED! apt: "No space left on device /var/cache/apt"`, cls: "t-err" }); failed++; continue;
            }
            hh.patched = true;
            lines.push({ text: `changed: [${hh.name}] openssl 3.0.13 → 3.0.14 (patched)`, cls: "t-ok" });
          }
          lines.push({ text: `PLAY RECAP: ok=${6 - failed} failed=${failed}`, cls: failed ? "t-warn" : "t-ok" });
          game.onMutation("playbook", String(failed));
          return { code: failed ? 2 : 0, lines };
        },
        httpRequest: () => ({ code: 200, body: "shipfa.st" }),
      },
      series: { "hosts patched": [0, 0, 0, 0], "scanner findings": [6, 6, 6, 6] },
    };
  },
},

/* ================= L17 — DDOS ================= */
{
  id: 17, stage: 3, title: "Forty thousand requests per second of pure spite", domain: "networking / security",
  sev: "SEV-1", par: 540,
  brief: "Traffic is 40x normal and it's not a marketing win — one endpoint, one bot pattern, thousands of IPs from the same /16. The site is on its knees during business hours.",
  real: { label: "L7 floods on a single expensive endpoint are a classic — see Cloudflare incident write-ups and HN DDoS threads", url: "https://www.cloudflarestatus.com/api/v2/incidents.json" },
  hints: [
    "`tail -n 20 /var/log/nginx/access.log` — same path (/api/search), same UA, IPs all in 185.220.0.0/16.",
    "Two layers: rate-limit the endpoint in /etc/nginx/nginx.conf (limit_req_zone + limit_req in the search location), `sudo nginx -t`, reload.",
    "Then drop the subnet: `sudo iptables -A INPUT -s 185.220.0.0/16 -j DROP`. Watch req/s fall on the graph.",
  ],
  build() {
    const access = Array.from({ length: 18 }, (_, i) =>
      `185.220.${100 + (i % 40)}.${i * 3 % 250} - - [11/Jun/2026:11:0${i % 10}] "GET /api/search?q=${"a".repeat(i % 5 + 1)} HTTP/1.1" 200 91 "-" "python-requests/2.31"`);
    const fs = baseFs("you", {
      etc: { nginx: dir({ "nginx.conf": file("http {\n  # limit_req_zone $binary_remote_addr zone=search:10m rate=5r/s;\n  server {\n    listen 80;\n    location /api/search {\n      # limit_req zone=search burst=10;\n      proxy_pass http://app;\n    }\n  }\n}") }) },
      varlog: { nginx: dir({ "access.log": file(access.join("\n"), { size: 2.1e9 }) }) },
    });
    const h = makeHost("edge-1", {
      fs, services: { nginx: svc({ desc: "edge proxy" }), app: svc({ desc: "api" }) },
      procs: [{ pid: 412, user: "root", cpu: 96, mem: 30, cmd: "nginx: worker" }],
    });
    const world = makeWorld({ hosts: { "edge-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } } });
    return {
      world,
      comps: (w) => [
        { name: "edge cpu", st: w.flags.blocked && w.flags.limited ? "up" : "down" },
        { name: "rate limit", st: w.flags.limited ? "up" : "down" },
        { name: "fw block", st: w.flags.blocked ? "up" : "down" },
        { name: "real users", st: w.flags.blocked || w.flags.limited ? "warn" : "down" },
      ],
      siteUp: (w) => !!(w.flags.limited && w.flags.blocked),
      goals: [
        { text: "Identify the attack pattern in access logs", check: (w, g) => g.flag("sawPattern") },
        { text: "Rate-limit /api/search in nginx (uncomment + valid config + reload)", check: (w) => !!w.flags.limited },
        { text: "Drop the attacking /16 at the firewall", check: (w) => !!w.flags.blocked },
        { text: "Confirm legit traffic recovers (curl 200, cpu sane)", check: (w, g) => g.flag("recovered") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 req/s 40,000 (normal: 900) — edge cpu 96% — p99 9s" },
        { at: 10, from: "priya", text: "is this VIRAL?? are we VIRAL?? ...why does being viral look exactly like being attacked" },
        { at: 28, from: "lena", text: "every request is /api/search with user-agent python-requests. virality has never used python-requests" },
        { on: "goal:2", from: "marco", text: "dropping a /16 feels so powerful. sixty-five thousand addresses, gone. anyway they'll rotate, the rate-limit is the real fix" },
        { on: "goal:3", from: "priya", text: "we're up, the bots get 429s, and I told twitter we 'mitigated an attack'. engagement is UP. crisis = content" },
      ],
      rootCause: { q: "Why both fixes (limit + block)?", options: [
        "Redundancy is fashionable",
        "The block stops THIS attacker; the rate-limit caps damage from ANY future flood — pattern-specific + pattern-agnostic defense",
        "iptables alone would've been enough",
        "nginx limits are cosmetic",
      ], correct: 1 },
      hooks: {
        logSeen(game) { game.setFlag("sawPattern"); },
        nginxTest(w, game) {
          const c = getNode(h, "/etc/nginx/nginx.conf")?.content || "";
          const zoneOk = /^\s*limit_req_zone/m.test(c) && !/#\s*limit_req_zone/.test(c);
          const reqOk = /^\s*limit_req\s+zone=search/m.test(c) && !/#\s*limit_req\s+zone/.test(c);
          if (zoneOk && reqOk) return { code: 0, lines: [{ text: "nginx: configuration file /etc/nginx/nginx.conf test is successful", cls: "t-ok" }] };
          return { code: 1, lines: [{ text: "nginx: config test ok, but limit_req directives are still commented out — the flood flows on", cls: "t-warn" }] };
        },
        onMutation(kind, d, w, game) {
          if (kind === "nginx-reload") {
            const c = getNode(h, "/etc/nginx/nginx.conf")?.content || "";
            if (/^\s*limit_req\s+zone=search/m.test(c)) { w.flags.limited = true; h.procs[0].cpu = w.flags.blocked ? 12 : 60; }
          }
          if (kind === "firewall" && /185\.220\.0\.0\/16|185\.220\./.test(d) && /DROP|deny/.test(d)) {
            w.flags.blocked = true; h.procs[0].cpu = w.flags.limited ? 12 : 55;
          }
        },
        httpRequest(url, w, game) {
          if (w.flags.limited && w.flags.blocked) { game.setFlag("recovered"); return { code: 200, body: "shipfa.st (p99: 180ms)" }; }
          return { code: 503, body: "503 — upstream saturated" };
        },
      },
      series: { "req/s (k)": [0.9, 38, 41, 40], "edge cpu %": [22, 94, 96, 97] },
    };
  },
},

/* ================= L18 — RUNAWAY AUTOSCALING ================= */
{
  id: 18, stage: 3, title: "The autoscaler that scaled to the moon", domain: "aws / autoscaling",
  sev: "SEV-1", par: 540,
  brief: "A bad metrics-exporter deploy pegged CPU on every box. The autoscaler did exactly what it was told: it scaled. 48 instances and climbing. Finance noticed before monitoring did, which is its own incident.",
  real: { label: "Feedback-loop scaling incidents appear in k8s failure stories and many cloud postmortems", url: "https://raw.githubusercontent.com/hjacobs/kubernetes-failure-stories/master/README.md" },
  hints: [
    "`aws autoscaling describe-auto-scaling-groups` → desired 48. `git log` in /srv/exporter — Sam's deploy this morning. `git show` it.",
    "Revert the bad commit (`git revert b7e2f10`) and push — CI redeploys the exporter; CPU falls.",
    "Then calm the ASG: `aws autoscaling update-auto-scaling-group --auto-scaling-group-name web-asg --desired-capacity 6 --max-size 12`.",
  ],
  build() {
    const fs = baseFs("you", {
      srv: { exporter: dir({ "main.go": file("// metrics exporter"), "README.md": file("scrapes node metrics") }) },
    });
    const h = makeHost("ops-1", { fs, services: {} });
    const world = makeWorld({
      hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } },
      git: makeRepo({ dir: "/srv/exporter", commits: [
        { h: "b7e2f10", msg: "perf: tighter scrape loop (1ms interval for accuracy!)", author: "Sam <sam@shipfa.st>", date: "this morning", diff: ["-  time.Sleep(15 * time.Second)", "+  // time.Sleep removed — MORE DATA", "+  for { scrape() } // hot loop"] },
        { h: "a1c4d77", msg: "fix: label cardinality", author: "you <you@shipfa.st>", date: "last week", diff: [] },
      ], pushHook: null }),
      aws: {
        instances: [{ id: "i-0a1b2c3d", type: "c5.large", state: "running", name: "web-asg (x48)", az: "us-east-1*" }],
        iamKeys: [], s3: {},
        costs: [{ service: "EC2 c5.large x48", amount: 1209.6, note: "← autoscaled" }, { service: "everything else", amount: 130 }],
        asgs: [{ name: "web-asg", min: 2, max: 50, desired: 48, instances: 48 }],
      },
    });
    return {
      world,
      comps: (w) => [
        { name: `asg x${w.aws.asgs[0].desired}`, st: w.aws.asgs[0].desired > 12 ? "down" : "up" },
        { name: "exporter", st: w.git.commits[0].msg.startsWith("Revert") ? "up" : "down" },
        { name: "cpu loop", st: w.git.commits[0].msg.startsWith("Revert") ? "up" : "down" },
        { name: "$ burn", st: w.aws.asgs[0].desired > 12 ? "down" : "up" },
      ],
      siteUp: () => true,
      goals: [
        { text: "Find why CPU is pegged (git log/show on the exporter)", check: (w, g) => g.flag("sawCommit") },
        { text: "Revert the hot-loop commit and push", check: (w) => w.git.commits[0].msg.startsWith("Revert") && w.flags.pushed },
        { text: "Scale the ASG back to sanity (desired ≤8, max ≤16)", check: (w) => w.aws.asgs[0].desired <= 8 && w.aws.asgs[0].max <= 16 },
        { text: "Confirm cost projection drops (cost explorer)", check: (w, g) => g.flag("checkedCost") },
      ],
      msgs: [
        { at: 1, from: "priya", text: "finance slacked me a screenshot of the AWS console with 47 fire emojis. since when does FINANCE have console access. since when are there 48 SERVERS" },
        { at: 18, from: "sam", text: "the scrape loop change was me!! 1ms felt more... real-time? I have since learned what a busy-loop is. the hard way. sorry. SORRY" },
        { on: "goal:1", from: "sam", text: "revert is in. I'm writing 'sleep() is not a weakness' on a sticky note" },
        { on: "goal:2", from: "priya", text: "6 instances. like civilized people. finance has unfollowed the AWS console (I revoked their access)" },
      ],
      rootCause: { q: "The feedback loop was:", options: [
        "More users → more load → more instances (normal)",
        "Hot-loop exporter pegged CPU on every node → ASG read 100% CPU as load → scaled out → new nodes also pegged → repeat to max",
        "AWS billed wrong",
        "ASG max was too low",
      ], correct: 1 },
      hooks: {
        gitRead(game) { game.setFlag("sawCommit"); },
        costSeen(game, w) { if (w.aws.asgs[0].desired <= 8) game.setFlag("checkedCost"); },
        gitPush(ctx, w, game) {
          w.flags.pushed = true;
          if (w.git.commits[0].msg.startsWith("Revert")) ctx.out("[ci] exporter redeployed — node CPU falling: 97% → 12%", "t-ok");
        },
        asgUpdate(args, w, game) {
          const dIdx = args.indexOf("--desired-capacity"); const mIdx = args.indexOf("--max-size");
          const asg = w.aws.asgs[0];
          if (dIdx >= 0) asg.desired = parseInt(args[dIdx + 1]);
          if (mIdx >= 0) asg.max = parseInt(args[mIdx + 1]);
          if (!w.git.commits[0].msg.startsWith("Revert") && asg.desired < 20) {
            return { code: 0, lines: [{ text: `asg updated (desired=${asg.desired}) — ⚠ but CPU is still pegged; it will scale right back up until the exporter is fixed`, cls: "t-warn" }] };
          }
          asg.instances = asg.desired;
          game.onMutation("asg", String(asg.desired));
          return { code: 0, lines: [{ text: `web-asg updated: desired=${asg.desired} max=${asg.max} — instances draining`, cls: "t-ok" }] };
        },
        httpRequest: () => ({ code: 200, body: "shipfa.st" }),
      },
      series: { "instances": [6, 31, 44, 48], "node cpu %": [30, 97, 98, 98] },
    };
  },
},

/* ================= L19 — DB MIGRATION DISASTER ================= */
{
  id: 19, stage: 3, title: "The migration ran on prod. The migration was wrong.", domain: "database / incident command",
  sev: "SEV-1", par: 720,
  brief: "Marco's cleanup migration dropped the user_sessions table — on prod, where it was very much still in use. Every user is logged out and signups are erroring. The replica still has the data. Breathe. Sequence matters now.",
  real: { label: "Directly inspired by GitLab's 2017 database incident — the postmortem every engineer should read", url: "https://about.gitlab.com/blog/postmortem-of-database-outage-of-january-31/" },
  hints: [
    "Verify: `psql -c 'select count(*) from user_sessions'` → relation does not exist. Replica lagged 4 min behind = data still there. STOP WRITES FIRST.",
    "1) `kubectl scale deploy/api --replicas=0` (maintenance). 2) promote replica: `bash /opt/scripts/promote_replica.sh`. 3) repoint app: edit /srv/k8s/db-config.yml host → db-replica-1, `kubectl apply -f` it.",
    "4) `kubectl scale deploy/api --replicas=4`, then verify counts via psql. Order is everything — scaling up before promoting loses the data forever.",
  ],
  build() {
    const fs = baseFs("you", {
      opt: { scripts: dir({ "promote_replica.sh": file("#!/bin/bash\n# promotes db-replica-1 to primary (pg_ctl promote)\necho 'promoting db-replica-1...'") }) },
      srv: { k8s: dir({ "db-config.yml": file("apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: db-config\ndata:\n  DB_HOST: db-primary-1\n  DB_PORT: \"5432\"") }) },
    });
    const h = makeHost("ops-1", { fs, services: {} });
    const k8s = k8sBase();
    k8s.pods = [makePod("api-9a1b2", { deployment: "api" }), makePod("api-9a1b3", { deployment: "api" }), makePod("api-9a1b4", { deployment: "api" }), makePod("api-9a1b5", { deployment: "api" })];
    k8s.deployments = [{ name: "api", replicas: 4, ready: 4 }];
    const world = makeWorld({ hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } }, k8s });
    world.flags.db = { promoted: false, repointed: false, sessionsOnPrimary: false };
    return {
      world,
      comps: (w) => [
        { name: "db-primary", st: "down" },
        { name: "db-replica (data ✓)", st: w.flags.db.promoted ? "up" : "warn" },
        { name: `api x${k8s.deployments[0].replicas}`, st: k8s.deployments[0].replicas === 0 ? "warn" : w.flags.db.repointed ? "up" : "down" },
        { name: "sessions", st: w.flags.db.promoted && w.flags.db.repointed ? "up" : "down" },
      ],
      siteUp: (w) => w.flags.db.promoted && w.flags.db.repointed && k8s.deployments[0].replicas > 0,
      goals: [
        { text: "Verify the damage and the replica's lag (psql)", check: (w, g) => g.flag("verified") },
        { text: "Stop the bleeding: scale api to 0 (protect the replica)", check: (w, g) => g.flag("scaledZero") },
        { text: "Promote the replica to primary", check: (w) => w.flags.db.promoted },
        { text: "Repoint the app (db-config → db-replica-1) and apply", check: (w) => w.flags.db.repointed },
        { text: "Scale back up and verify sessions are back", check: (w, g) => k8s.deployments[0].replicas >= 2 && g.flag("countOk") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 api 500 rate 100% — pg: relation \"user_sessions\" does not exist" },
        { at: 8, from: "marco", text: "I ran the cleanup migration. the terminal said prod. I thought it was the staging prompt that LOOKS like prod. I am going to be sick" },
        { at: 25, from: "priya", text: "every single user is logged out. support queue is a waterfall. tell me what you need. I'll keep everyone out of your hair" },
        { on: "goal:1", from: "priya", text: "you turned the site OFF on purpose?? ...marco explained replica protection. okay. I trust the process. the process better be fast" },
        { on: "goal:2", from: "marco", text: "replica promoted with all 41,082 sessions intact. I'm buying it a drink. can you buy a database a drink" },
        { on: "goal:4", from: "priya", text: "we're back, users are logging in, marco is writing the postmortem himself. blameless, but THOROUGH" },
      ],
      call: { at: 150, who: "priya", text: "Investors saw the outage tweet. They're asking if we lost customer data. What do I say — exactly?", choices: [
        { label: "\"Zero data loss: replica held everything. Downtime yes, loss no. Full postmortem within 48h.\"", trust: +8, reply: "she relays it. one investor replies 'that's a better answer than most public companies give'." },
        { label: "\"Say nothing until we're 100% done.\"", trust: -3, reply: "silence reads as panic. two more 'checking in' emails arrive. she handles it, annoyed." },
        { label: "\"Technically we only lost SESSIONS, which are ephemeral, which—\"", trust: -5, reply: "she stops you at 'technically'. 'never open with technically.' fair." },
      ] },
      rootCause: { q: "Why scale to 0 BEFORE promoting?", options: [
        "To save money during the incident",
        "Writes hitting the old primary would advance it past the replica — promoting later would mean choosing between losing those writes or the deleted data",
        "Kubernetes requires it",
        "It looks decisive in the postmortem",
      ], correct: 1 },
      hooks: {
        sqlQuery(q, w, game) {
          if (/user_sessions/.test(q) && !w.flags.db.repointed) { game.setFlag("verified"); return { code: 1, lines: [{ text: 'ERROR:  relation "user_sessions" does not exist', cls: "t-err" }, { text: "(db-replica-1 lags 4 min — the table still exists THERE. for now.)", cls: "t-warn" }] }; }
          if (/count/.test(q) && w.flags.db.repointed) { game.setFlag("countOk"); return { code: 0, lines: [{ text: " count \n-------\n 41082", cls: "t-ok" }] }; }
          return { code: 0, lines: [{ text: "(ok)", cls: "t-dim" }] };
        },
        onMutation(kind, d, w, game) {
          if (kind === "scale") {
            const [name, n] = d.split(":");
            if (name === "api" && n === "0") { game.setFlag("scaledZero"); k8s.deployments[0].ready = 0; k8s.pods = k8s.pods.filter((p) => p.deployment !== "api"); }
            if (name === "api" && parseInt(n) > 0 && w.flags.db.repointed) {
              k8s.deployments[0].ready = parseInt(n);
              for (let i = 0; i < parseInt(n); i++) k8s.pods.push(makePod(`api-new${i}`, { deployment: "api", logs: ["connected to db-replica-1", "listening :3000"] }));
            }
          }
        },
        scriptRan(content, w, game) {
          if (/promote/.test(content)) {
            if (!game.flag("scaledZero")) { game.recklessAction("promoted while writes were flowing"); game.term("⚠ promoted under live writes — 312 writes diverged (trust hit). Scale to 0 first next time.", "t-err"); }
            w.flags.db.promoted = true;
            game.term("db-replica-1 promoted to primary. user_sessions: 41,082 rows intact.", "t-ok");
          }
        },
        kubeApply(content, path, w, game) {
          if (/DB_HOST:\s*db-replica-1/.test(content)) {
            if (!w.flags.db.promoted) return { code: 1, lines: [{ text: "configmap applied — but db-replica-1 is still a read-only replica (promote it first)", cls: "t-warn" }] };
            w.flags.db.repointed = true;
            return { code: 0, lines: [{ text: "configmap/db-config configured → app now targets db-replica-1", cls: "t-ok" }] };
          }
          return { code: 1, lines: [{ text: "configmap applied (no effective change — DB_HOST unchanged)", cls: "t-warn" }] };
        },
        httpRequest: (url, w, game) => (w.flags.db.promoted && w.flags.db.repointed && k8s.deployments[0].replicas > 0) ? { code: 200, body: "ok" } : { code: 503, body: "503 maintenance" },
      },
      series: { "500/s": [0, 410, 430, 425], "sessions": [41, 41, 41, 41] },
    };
  },
},

/* ================= L20 — REGION FAILOVER ================= */
{
  id: 20, stage: 3, title: "us-east-1 is having a normal one", domain: "multi-region / dr",
  sev: "SEV-1", par: 600,
  brief: "AWS us-east-1 is degraded (again). Your DR plan says traffic fails over to eu-west-1 automatically. It did not. The health check watches the wrong endpoint and the EU stack drifted.",
  real: { label: "us-east-1 incidents take down half the internet on a regular basis — and untested failovers fail; statuspage incident APIs feed this level", url: "https://www.githubstatus.com/api/v2/incidents.json" },
  hints: [
    "`ping prod-use1` dead, `ping prod-euw1` alive. `dig shipfa.st` still points at the dead region — failover didn't fire.",
    "The route53 health check watches /healthz (removed months ago). Fix /srv/dns/failover.json to check /health and UPSERT via route53 change-resource-record-sets.",
    "EU app is stopped (drift): `ssh prod-euw1`, `sudo systemctl start app && sudo systemctl enable app`, then verify curl + dig point EU.",
  ],
  build() {
    const use1 = makeHost("prod-use1", { ip: "203.0.113.10", reachable: false, services: {} });
    const euw1 = makeHost("prod-euw1", {
      ip: "198.51.100.20",
      services: { nginx: svc({ desc: "web" }), app: svc({ active: false, enabled: false, desc: "app (never started since DR drill 2025)", journal: ["app: stopped 8 months ago after 'temporary' drill"] }) },
    });
    const ops = makeHost("ops-1", {
      fs: baseFs("you", { srv: { dns: dir({ "failover.json": file('{\n  "Changes": [{\n    "Action": "UPSERT",\n    "ResourceRecordSet": {\n      "Name": "shipfa.st",\n      "Type": "A",\n      "Failover": "SECONDARY",\n      "HealthCheckPath": "/healthz",\n      "ResourceRecords": [{ "Value": "198.51.100.20" }]\n    }\n  }]\n}') }) } }),
      services: {},
    });
    const world = makeWorld({
      hosts: { "ops-1": ops, "prod-use1": use1, "prod-euw1": euw1 }, start: "ops-1",
      dns: { "shipfa.st": { A: "203.0.113.10" } },
      aws: { instances: [{ id: "i-use1", type: "c5.large", state: "impaired", name: "prod-use1", az: "us-east-1a" }, { id: "i-euw1", type: "c5.large", state: "running", name: "prod-euw1", az: "eu-west-1a" }], iamKeys: [], s3: {}, costs: [{ service: "EC2", amount: 96 }] },
    });
    return {
      world,
      comps: (w) => [
        { name: "us-east-1", st: "down" },
        { name: "eu-west-1 app", st: euw1.services.app.active ? "up" : "down" },
        { name: "dns failover", st: (w.dns["shipfa.st"].A === "198.51.100.20") ? "up" : "down" },
        { name: "users", st: (w.dns["shipfa.st"].A === "198.51.100.20" && euw1.services.app.active) ? "up" : "down" },
      ],
      siteUp: (w) => w.dns["shipfa.st"].A === "198.51.100.20" && euw1.services.app.active,
      goals: [
        { text: "Confirm: us-east-1 dead, eu-west-1 reachable", check: (w, g) => g.flag("confirmed") },
        { text: "Start (and enable) the EU app server", check: () => euw1.services.app.active && euw1.services.app.enabled },
        { text: "Fix the failover record (health path /health) and UPSERT to EU", check: (w) => w.dns["shipfa.st"].A === "198.51.100.20" },
        { text: "Verify users land in EU (curl 200)", check: (w, g) => g.flag("verified") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴 upstream provider incident: us-east-1 'elevated error rates' (their words). our DR: did not engage" },
        { at: 12, from: "priya", text: "half the internet is down and HN is enjoying it. our investors however know we 'have multi-region'. we said it in a deck!!" },
        { at: 50, from: "marco", text: "the failover health check hits /healthz... we renamed that endpoint to /health in like NOVEMBER. the check has been failing-open for months" },
        { on: "goal:1", from: "sam", text: "the EU app was never re-enabled after the drill?? 'temporary' is the most dangerous word in infrastructure" },
        { on: "goal:3", from: "priya", text: "we failed over for real. the deck is retroactively true. drills every quarter from now on — calendar invite sent, no escapes" },
      ],
      rootCause: { q: "Why didn't failover fire automatically?", options: [
        "Route53 outage",
        "Untested DR: health check watched a removed endpoint and the standby was never re-enabled — failover only works if you drill it",
        "EU region was also down",
        "DNS TTL too long",
      ], correct: 1 },
      hooks: {
        netSeen(game, target, ok) { if (target.includes("euw1") && ok) game.setFlag("confirmed"); },
        route53Change(args, w, game) {
          const fileArg = args.find((a) => a.startsWith("file://"));
          const body = fileArg ? (getNode(ops, fileArg.replace("file://", ""))?.content || "") : args.join(" ");
          if (/198\.51\.100\.20/.test(body) && /\/health"/.test(body.replace(/healthz/g, "ZZZ")) && !/healthz/.test(body)) {
            w.dns["shipfa.st"] = { A: "198.51.100.20" };
            return { code: 0, lines: [{ text: '{ "ChangeInfo": { "Status": "INSYNC", "Comment": "failover → eu-west-1, healthcheck /health" } }', cls: "t-ok" }] };
          }
          return { code: 254, lines: [{ text: "InvalidChangeBatch: still pointing at the wrong target or stale /healthz path", cls: "t-err" }] };
        },
        httpRequest(url, w, game) {
          if (w.dns["shipfa.st"].A === "198.51.100.20" && euw1.services.app.active) { game.setFlag("verified"); return { code: 200, body: "shipfa.st — served from eu-west-1 🇪🇺" }; }
          return { error: "Connection timed out (us-east-1 unreachable)", errno: 28 };
        },
      },
      series: { "us-east err %": [2, 88, 99, 99], "eu ready": [0, 0, 0, 0] },
    };
  },
},

/* ================= L21 — FINALE ================= */
{
  id: 21, stage: 4, title: "IPO eve: everything, everywhere, all at once", domain: "everything",
  sev: "SEV-1", par: 900,
  brief: "Listing day is tomorrow morning. At 23:02 a 'safe' deploy goes out, the TLS cert hits its expiry, and the autoscaler slams into the account quota — all during the highest traffic in company history. Bankers are watching the status page. Sequence like a Principal.",
  real: { label: "Composite of real patterns: bad deploy + cert expiry + quota exhaustion are three of the most common postmortem causes in the wild", url: "https://github.com/danluu/post-mortems" },
  hints: [
    "Triage order: bleeding first. `kubectl rollout undo deployment/api` kills the bad deploy. That's half the 500s gone.",
    "Cert: `sudo certbot renew && sudo nginx -s reload` on edge-1 (you've done this before — garage era, level 2. full circle).",
    "Quota: support ticket is approved in chat — then `aws autoscaling update-auto-scaling-group --auto-scaling-group-name web-asg --desired-capacity 20 --max-size 24`. Verify, breathe, ring the bell.",
  ],
  build() {
    const fs = baseFs("you", {
      etc: { letsencrypt: dir({ live: dir({ "shipfa.st": dir({ "fullchain.pem": file("notAfter=Jun 11 23:59:00 2026 GMT") }) }) }) },
    });
    const edge = makeHost("edge-1", { fs, services: { nginx: svc({ desc: "edge" }) } });
    const k8s = k8sBase();
    k8s.pods = [
      makePod("api-bad1", { deployment: "api", ready: false, status: "CrashLoopBackOff", restarts: 4, image: "shipfast/api:9.0.0-rc1", logs: ["panic: nil pointer in promo_banner.go:17 (the IPO confetti feature)"] }),
      makePod("api-bad2", { deployment: "api", ready: false, status: "CrashLoopBackOff", restarts: 4, image: "shipfast/api:9.0.0-rc1", logs: ["panic: nil pointer in promo_banner.go:17"] }),
      makePod("api-old1", { deployment: "api", image: "shipfast/api:8.4.2", logs: ["ok"] }),
    ];
    k8s.deployments = [{ name: "api", replicas: 8, ready: 1 }];
    const world = makeWorld({
      hosts: { "edge-1": edge, "ops-1": makeHost("ops-1", { services: {} }) }, start: "ops-1",
      dns: { "shipfa.st": { A: "203.0.113.10" } }, k8s,
      aws: { instances: [], iamKeys: [], s3: {}, costs: [{ service: "EC2", amount: 400 }],
        asgs: [{ name: "web-asg", min: 4, max: 12, desired: 12, instances: 12 }] },
    });
    world.flags.certExpired = true;
    world.flags.quotaRaised = false;
    return {
      world,
      comps: (w) => [
        { name: "deploy", st: w.flags.rolledBack ? "up" : "down" },
        { name: "tls", st: w.flags.certRenewed && w.flags.nginxReloaded ? "up" : "down" },
        { name: "capacity", st: w.aws.asgs[0].desired >= 18 ? "up" : "down" },
        { name: "status page", st: (w.flags.rolledBack && w.flags.certRenewed && w.aws.asgs[0].desired >= 18) ? "up" : "down" },
        { name: "bankers", st: "warn" },
      ],
      siteUp: (w) => !!(w.flags.rolledBack && w.flags.certRenewed && w.flags.nginxReloaded && w.aws.asgs[0].desired >= 18),
      goals: [
        { text: "Roll back the confetti deploy (rollout undo)", check: (w) => !!w.flags.rolledBack },
        { text: "Renew the cert + reload edge (an old friend)", check: (w) => !!w.flags.certRenewed && !!w.flags.nginxReloaded },
        { text: "Get the quota raised (handle the chat), then scale to ≥18", check: (w) => w.aws.asgs[0].desired >= 18 },
        { text: "All green before midnight (curl 200)", check: (w, g) => g.flag("allGreen") },
      ],
      msgs: [
        { at: 1, from: "alertbot", text: "🔴🔴🔴 SEV-1: 5xx 64% · TLS expiring 23:59 · ASG at quota (12/12) · traffic 6x record high" },
        { at: 10, from: "priya", text: "I am in a room with nine bankers and a countdown clock. I told them my engineer has it. you have it, right. (you have it)" },
        { at: 30, from: "marco", text: "the deploy was the IPO confetti banner. it crashes if a user has no... confetti history?? rollback is clean, I checked" },
        { at: 70, from: "sam", text: "I filed the quota increase ticket — support approved!! you're clear to scale whenever" },
        { on: "goal:0", from: "marco", text: "old pods rolling in, 500s falling. the confetti will return. SAFELY. post-IPO" },
        { on: "goal:1", from: "priya", text: "the little padlock is back. a banker noticed. a BANKER. they're toasting the padlock" },
        { on: "goal:3", from: "priya", text: "status page: all green. clock says 23:47. you beat midnight. see you at the bell 🔔" },
      ],
      call: { at: 120, who: "investor", text: "R. Voss, lead investor. No pleasantries. The status page is red the night before listing. Give me one sentence I can repeat to the room.", choices: [
        { label: "\"Three known issues, three fixes in flight, green before midnight — and the postmortem will be public.\"", trust: +8, reply: "'...that's the sentence.' he hangs up. through the wall you hear him repeat it verbatim." },
        { label: "\"Who gave you this number?\"", trust: -6, reply: "'Priya. We're all watching, engineer.' click. the pressure somehow increases." },
        { label: "\"It's mostly DNS-adjacent.\"", trust: -3, reply: "a long pause. 'I know enough about computers to know that means nothing.' fair." },
      ] },
      rootCause: { q: "What separates a Principal from a Junior tonight?", options: [
        "Typing speed",
        "Sequencing: rollback the regression first (biggest blast radius), parallelize the cert, unblock capacity through people — calm beats clever",
        "Knowing more commands",
        "Blaming the right person quickly",
      ], correct: 1 },
      hooks: {
        rolloutUndo(name, w, game) {
          if (name !== "api") return { code: 1, lines: [{ text: `deployment "${name}" not found`, cls: "t-err" }] };
          w.flags.rolledBack = true;
          k8s.pods = k8s.pods.filter((p) => !p.name.includes("bad"));
          for (let i = 0; i < 7; i++) k8s.pods.push(makePod(`api-842-${i}`, { deployment: "api", image: "shipfast/api:8.4.2", logs: ["ok"] }));
          k8s.deployments[0].ready = 8;
          return { code: 0, lines: [{ text: "deployment.apps/api rolled back to revision 41 (api:8.4.2)", cls: "t-ok" }, { text: "→ 8/8 pods Running. 5xx rate falling: 64% → 9%", cls: "t-ok" }] };
        },
        certbotRun(args, w, game) {
          if (!args.includes("renew")) return { code: 1, lines: [{ text: "certbot: try `certbot renew`", cls: "t-err" }] };
          w.flags.certRenewed = true;
          return { code: 0, lines: [{ text: "Congratulations, all renewals succeeded (shipfa.st) — 23 minutes to spare", cls: "t-ok" }] };
        },
        onMutation(kind, d, w, game) { if (kind === "nginx-reload" && w.flags.certRenewed) w.flags.nginxReloaded = true; },
        asgUpdate(args, w, game) {
          const dIdx = args.indexOf("--desired-capacity"); const mIdx = args.indexOf("--max-size");
          const asg = w.aws.asgs[0];
          const wantDesired = dIdx >= 0 ? parseInt(args[dIdx + 1]) : asg.desired;
          if (wantDesired > 12 && !w.flags.quotaApproved) {
            return { code: 254, lines: [{ text: "ValidationError: You have requested more instances (20) than your current instance quota of 12 allows. (check chat — Sam filed a ticket)", cls: "t-err" }] };
          }
          if (dIdx >= 0) asg.desired = wantDesired;
          if (mIdx >= 0) asg.max = parseInt(args[mIdx + 1]);
          asg.instances = asg.desired;
          game.onMutation("asg", String(asg.desired));
          return { code: 0, lines: [{ text: `web-asg: desired=${asg.desired} max=${asg.max} — capacity climbing`, cls: "t-ok" }] };
        },
        chatAction: { at: 75, label: "✅ Confirm quota increase with AWS support (Sam's ticket)", effect(w, game) { w.flags.quotaApproved = true; game.term("[chat] AWS support: quota raised to 24 instances for account 8841-shipfast. Godspeed.", "t-ok"); } },
        httpRequest(url, w, game) {
          const ok = w.flags.rolledBack && w.flags.certRenewed && w.flags.nginxReloaded && w.aws.asgs[0].desired >= 18;
          if (ok) { game.setFlag("allGreen"); return { code: 200, body: "shipfa.st — 00:00 ready. see you at the bell." }; }
          if (!w.flags.certRenewed) return { error: "SSL certificate problem: certificate has expired", errno: 60 };
          return { code: 503, body: "503 — capacity/deploy still degraded" };
        },
      },
      series: { "5xx %": [2, 64, 61, 58], "traffic (x normal)": [1, 4, 6, 6] },
    };
  },
},
];
