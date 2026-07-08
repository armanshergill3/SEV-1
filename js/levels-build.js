/* Build/task levels — proactive work you initiate, with a realistic fault
 * injected mid-task via onPhase(goalIndex, game) → game.injectGoals([...]).
 * IDs are 101+ so they never collide with the incident levels (1-21).
 * Shared by the campaign (a few are spliced in) and the Projects hub. */
import {
  makeWorld, makeHost, makeRepo, baseFs, dir, file, svc, getNode, makePod,
} from "./world.js";

const k8sBase = () => ({
  nodes: [{ name: "node-1", status: "Ready" }, { name: "node-2", status: "Ready" }],
  pods: [], deployments: [], services: [], ingresses: [], events: [], secrets: [],
});

export const LEVELS_BUILD = [

/* ===== 101 — ROLLING POD DEPLOY (k8s) ===== */
{
  id: 101, stage: 2, kind: "task", title: "Ship v2 to production (rolling update)", domain: "kubernetes",
  sev: "TASK", par: 480, campaign: true,
  brief: "Sprint task: the team merged api v2. Roll it out to the cluster with zero downtime. Update the Deployment image and apply it — then babysit the rollout.",
  real: { label: "Rolling updates that wedge on ImagePullBackOff (typo'd/missing tag) are the most common deploy snag", url: "https://raw.githubusercontent.com/hjacobs/kubernetes-failure-stories/master/README.md" },
  variations: ["A readiness probe pointed at the wrong path so new pods never go Ready and the rollout stalls at 50%.", "`imagePullPolicy: Always` + a deleted tag causing pulls to fail only on new nodes.", "A maxUnavailable misconfig taking down more pods than intended during the roll."],
  build() {
    const fs = baseFs("you", { srv: { k8s: dir({ "api-deploy.yml": file("apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: api\nspec:\n  replicas: 3\n  strategy:\n    type: RollingUpdate\n  template:\n    spec:\n      containers:\n      - name: api\n        image: shipfast/api:1.4.0") }) } });
    const h = makeHost("ops-1", { fs, services: {} });
    const k8s = k8sBase();
    const mk = (n, ver) => makePod(`api-${ver.replace(/\./g, "")}-${n}`, { deployment: "api", image: `shipfast/api:${ver}`, logs: [`listening :3000 (v${ver})`] });
    k8s.pods = [mk("a", "1.4.0"), mk("b", "1.4.0"), mk("c", "1.4.0")];
    k8s.deployments = [{ name: "api", replicas: 3, ready: 3, image: "shipfast/api:1.4.0" }];
    const world = makeWorld({ hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } }, k8s });
    world.flags.deployState = "v1";
    return {
      world,
      comps: (w) => [
        { name: "api deploy", st: w.flags.deployState === "v2ok" ? "up" : w.flags.deployState === "stuck" ? "down" : "up" },
        { name: `pods ${k8s.deployments[0].ready}/3`, st: k8s.deployments[0].ready >= 3 ? "up" : "warn" },
        { name: "version", st: w.flags.deployState === "v2ok" ? "up" : "warn" },
      ],
      siteUp: (w) => w.flags.deployState !== "stuck",
      optimal: [
        ["nano /srv/k8s/api-deploy.yml  (image → shipfast/api:2.0.0)", "edit the Deployment to the new version"],
        ["kubectl apply -f /srv/k8s/api-deploy.yml", "trigger the rolling update"],
        ["kubectl get pods", "watch — and catch the ImagePullBackOff"],
        ["kubectl describe pod api-...", "the events name the bad tag"],
        ["nano … image → shipfast/api:2.0.1 ; kubectl apply -f …", "fix to the tag CI actually published"],
        ["kubectl rollout status deployment/api", "confirm 3/3 healthy on v2.0.1"],
      ],
      goals: [
        { text: "Update the Deployment to v2 and apply it", coach: "Edit /srv/k8s/api-deploy.yml — change the image tag to shipfast/api:2.0.0 — then `kubectl apply -f` it.", check: (w) => w.flags.appliedV2 },
        // phase-2 goals injected on completion of goal 0
      ],
      onPhase(i, game) {
        if (i === 0 && !game.world.flags._faulted) {
          game.world.flags._faulted = true;
          game.world.flags.deployState = "stuck";
          // new pods fail to pull the (nonexistent) 2.0.0 tag
          const k = game.world.k8s;
          k.deployments[0].ready = 1;
          k.pods = [makePod("api-200-x1", { deployment: "api", ready: false, status: "ImagePullBackOff", restarts: 0, image: "shipfast/api:2.0.0",
            events: ["Warning  Failed  Failed to pull image \"shipfast/api:2.0.0\": not found in registry", "Warning  Failed  Error: ImagePullBackOff"], logs: [] }),
            makePod("api-140-c", { deployment: "api", image: "shipfast/api:1.4.0", logs: ["serving old version"] })];
          setTimeout(() => { import("./ui.js").then((UI) => UI.chatMsg("marco", "oh no. CI tagged it 2.0.1 not 2.0.0 (semver hiccup). the 2.0.0 tag never got pushed. the rollout's stuck pulling a ghost 😬")); }, 1500);
          game.injectGoals([
            { text: "Diagnose why the rollout is stuck", coach: "`kubectl get pods` shows ImagePullBackOff; `kubectl describe pod <name>` events name the bad image.", check: (w, g) => g.flag("diagnosedPull") },
            { text: "Fix the image tag (the real one is 2.0.1) and re-apply", coach: "Edit the yaml to shipfast/api:2.0.1 and `kubectl apply -f` again.", check: (w) => w.flags.appliedV201 },
            { text: "Confirm the rollout completed on v2.0.1 (3/3)", coach: "`kubectl rollout status deployment/api` or `kubectl get pods`.", check: (w) => w.flags.deployState === "v2ok" },
          ]);
        }
      },
      msgs: [
        { at: 1, from: "priya", text: "v2 is approved for prod whenever you're ready — no rush, but the investor demo uses the new dashboard 🙂" },
        { at: 2, from: "grace", text: "Rolling update = replace pods a few at a time so the site never fully drops. Apply, then WATCH it — don't walk away mid-roll." },
      ],
      rootCause: { q: "What's the discipline this task teaches?", options: [
        "Always deploy on Fridays",
        "A deploy isn't done when you hit apply — you watch the rollout to healthy, because tags, probes, and registries fail in ways only the live roll reveals",
        "Kubernetes is unreliable",
        "Never use rolling updates",
      ], correct: 1 },
      hooks: {
        k8sSeen(game) { game.setFlag("diagnosedPull"); },
        kubeApply(content, path, w, game) {
          const m = content.match(/image:\s*shipfast\/api:([\d.]+)/);
          const tag = m ? m[1] : null;
          const k = w.k8s;
          if (tag === "2.0.0") {
            w.flags.appliedV2 = true;
            return { code: 0, lines: [{ text: "deployment.apps/api configured", cls: "t-ok" }, { text: "→ rolling out shipfast/api:2.0.0 …", cls: "t-dim" }] };
          }
          if (tag === "2.0.1") {
            w.flags.appliedV2 = true; w.flags.appliedV201 = true; w.flags.deployState = "v2ok";
            k.deployments[0].ready = 3; k.deployments[0].image = "shipfast/api:2.0.1";
            k.pods = ["a", "b", "c"].map((n) => makePod(`api-201-${n}`, { deployment: "api", image: "shipfast/api:2.0.1", logs: ["listening :3000 (v2.0.1)"] }));
            return { code: 0, lines: [{ text: "deployment.apps/api configured", cls: "t-ok" }, { text: "→ 3/3 pods Running on shipfast/api:2.0.1 ✓", cls: "t-ok" }] };
          }
          return { code: 0, lines: [{ text: `deployment.apps/api configured (image tag ${tag || "unchanged"})`, cls: "t-dim" }] };
        },
        rolloutRestartUndo() { return { code: 0, lines: [{ text: "use kubectl apply with the fixed tag", cls: "t-dim" }] }; },
        httpRequest: (u, w) => w.flags.deployState === "stuck" ? { code: 503, body: "503 some pods unavailable" } : { code: 200, body: "ok" },
      },
    };
  },
},

/* ===== 102 — BUILD A CI/CD PIPELINE (ci) ===== */
{
  id: 102, stage: 1, kind: "task", title: "Stand up CI/CD from scratch", domain: "ci/cd",
  sev: "TASK", par: 540, campaign: true,
  brief: "Sprint task: there is no CI. Every deploy is a manual `git pull` on prod (terrifying). Write a GitHub Actions workflow that builds, tests, and is ready to deploy. Then get the first run green.",
  real: { label: "The #1 first-pipeline bug: forgetting actions/checkout, so the job runs with an empty workspace", url: "https://hn.algolia.com/api/v1/search?query=github%20actions%20checkout&tags=story" },
  variations: ["A workflow that passes locally but fails in CI due to an undeclared dependency or env var.", "Caching misconfigured so every run reinstalls from scratch and times out.", "A deploy step with credentials that work for you but aren't in repo secrets."],
  build() {
    const fs = baseFs("you", { srv: { app: dir({ "package.json": file('{ "name":"shipfast", "scripts": { "test":"jest" } }'), "server.js": file("// app"), ".github": dir({ workflows: dir({}) }) }) } });
    const h = makeHost("ops-1", { fs, services: {} });
    h.cwd = "/srv/app"; // start in the repo so git just works
    const world = makeWorld({
      hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } },
      git: makeRepo({ dir: "/srv/app", commits: [{ h: "a0001ff", msg: "initial app", author: "you <you@shipfa.st>", date: "today", diff: [] }] }),
      ci: { runs: [], lastLog: ["(no runs yet)"] },
    });
    const wfPath = "/srv/app/.github/workflows/ci.yml";
    const wf = () => getNode(h, wfPath)?.content || "";
    return {
      world,
      comps: (w) => [
        { name: "workflow", st: /jobs:/.test(wf()) ? "up" : "warn" },
        { name: "ci run", st: w.ci.runs[0]?.status === "success" ? "up" : w.ci.runs[0]?.status === "failed" ? "down" : "warn" },
        { name: "deploy path", st: w.ci.runs[0]?.status === "success" ? "up" : "warn" },
      ],
      siteUp: () => true,
      optimal: [
        ["nano /srv/app/.github/workflows/ci.yml", "author the pipeline: on push, a build job"],
        ["(include) runs-on, npm ci, npm test", "the standard build+test stages"],
        ["git add . && git commit -m 'ci: add pipeline' && git push", "push triggers the first run"],
        ["gh run view", "first run fails: no package.json → you forgot checkout"],
        ["nano … add `- uses: actions/checkout@v4` as step 1", "give the job the code"],
        ["git commit && git push", "green pipeline"],
      ],
      goals: [
        { text: "Author ci.yml: runs on push, a job with `npm ci` and `npm test`", coach: "nano /srv/app/.github/workflows/ci.yml — include `on: [push]`, `jobs:`, a step running `npm ci` and one running `npm test`.", check: () => { const c = wf(); return /on:/.test(c) && /jobs:/.test(c) && /npm ci/.test(c) && /npm test/.test(c); } },
        { text: "Commit & push to trigger the first run", coach: "git add . && git commit -m '...' && git push", check: (w) => w.flags.pushed },
      ],
      onPhase(i, game) {
        // goal 1 (push) handled by gitPush hook firing the failing run + injection
      },
      msgs: [
        { at: 1, from: "marco", text: "we deploy by ssh-ing into prod and running git pull. on a good day. please save us from ourselves" },
        { at: 2, from: "grace", text: "A pipeline is just a script someone else runs for you. Build, test, deploy — in that order. Get build+test green first; deploy comes after trust." },
      ],
      rootCause: { q: "Why did the first run fail?", options: [
        "GitHub was down",
        "The job had no code — without an explicit actions/checkout step, the runner's workspace is empty",
        "npm was the wrong version",
        "The tests were bad",
      ], correct: 1 },
      hooks: {
        ciSeen(game) { game.setFlag("ciViewed"); },
        gitPush(ctx, w, game) {
          w.flags.pushed = true;
          const c = wf();
          if (!w.flags._faulted) {
            w.flags._faulted = true;
            if (/actions\/checkout/.test(c)) {
              // they pre-empted the classic bug — still make them see one fix: missing run permissions? Keep simple: pass.
              w.ci.runs.unshift({ status: "success", title: "ci: add pipeline", workflow: "ci", branch: "main", age: "0m" });
              ctx.out("[ci] first run: ✓ passed (you remembered checkout — nicely done)", "t-ok");
            } else {
              w.ci.runs.unshift({ status: "failed", title: "ci: add pipeline", workflow: "ci", branch: "main", age: "0m" });
              w.ci.lastLog = ["▶ Run npm ci", "npm error code ENOENT", "npm error path /home/runner/work/app/package.json", "npm error enoent Could not read package.json: no such file", "Error: Process completed with exit code 254."];
              ctx.out("[ci] first run: ✗ failed — npm can't find package.json", "t-err");
              setTimeout(() => import("./ui.js").then((UI) => UI.chatMsg("grace", "Classic. The runner starts EMPTY — the repo isn't there until you check it out. Add `- uses: actions/checkout@v4` as the first step.")), 1500);
              game.injectGoals([
                { text: "Read the failing run and diagnose", coach: "`gh run view` — 'no such file package.json' means the code was never checked out.", check: (ww, g) => g.flag("ciViewed") },
                { text: "Add actions/checkout@v4 as the first step, push again → green", coach: "Add `      - uses: actions/checkout@v4` before the npm steps, commit, push.", check: (ww) => /actions\/checkout/.test(wf()) && ww.ci.runs[0]?.status === "success" },
              ]);
            }
          } else {
            // subsequent pushes: rerun
            if (/actions\/checkout/.test(c)) { w.ci.runs.unshift({ status: "success", title: "ci: add checkout", workflow: "ci", branch: "main", age: "0m" }); ctx.out("[ci] ✓ passed", "t-ok"); }
            else { w.ci.runs.unshift({ status: "failed", title: "ci", workflow: "ci", branch: "main", age: "0m" }); ctx.out("[ci] ✗ still failing (no checkout)", "t-err"); }
          }
        },
        ciRerun(w) {
          const c = wf();
          if (/actions\/checkout/.test(c)) { w.ci.runs.unshift({ status: "success", title: "rerun", workflow: "ci", branch: "main", age: "0m" }); return { code: 0, lines: [{ text: "✓ passed", cls: "t-ok" }] }; }
          return { code: 1, lines: [{ text: "✗ ENOENT package.json (no checkout)", cls: "t-err" }] };
        },
        httpRequest: () => ({ code: 200, body: "ok" }),
      },
    };
  },
},

/* ===== 103 — STAND UP MONITORING (monitoring) ===== */
{
  id: 103, stage: 2, kind: "task", title: "Set up alerting before you need it", domain: "monitoring",
  sev: "TASK", par: 480, campaign: false,
  brief: "Sprint task: you fly blind — no alerts. Write a Prometheus alerting rule for high HTTP error rate and load it. (You'll discover Prometheus is a strict YAML parser.)",
  real: { label: "Prometheus refusing to load on a malformed rule (bad indent / missing `for`) is a rite of passage", url: "https://hn.algolia.com/api/v1/search?query=prometheus%20rule%20syntax&tags=story" },
  variations: ["A rule that loads but never fires because the metric name has a typo.", "An alert with no `for:` duration that flaps on every transient blip.", "Recording-rule vs alerting-rule confusion in the same file."],
  build() {
    const fs = baseFs("you", { etc: { prometheus: dir({ "rules.yml": file("groups: []\n") }) } });
    const h = makeHost("ops-1", { fs, services: { prometheus: svc({ desc: "metrics & alerting" }) } });
    const world = makeWorld({ hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } } });
    const rules = () => getNode(h, "/etc/prometheus/rules.yml")?.content || "";
    const valid = () => { const c = rules(); return /alert:\s*\w/.test(c) && /expr:/.test(c) && /for:/.test(c) && /rate\(/.test(c); };
    return {
      world,
      comps: (w) => [
        { name: "prometheus", st: h.services.prometheus.active ? "up" : "down" },
        { name: "alert rule", st: valid() ? "up" : "warn" },
        { name: "coverage", st: w.flags.rulesLoaded ? "up" : "warn" },
      ],
      siteUp: () => true,
      optimal: [
        ["nano /etc/prometheus/rules.yml", "author a HighErrorRate alerting rule"],
        ["(rule) alert/expr rate(5xx)/for: 5m", "fire only on sustained errors, not blips"],
        ["sudo systemctl restart prometheus", "first try fails — strict YAML rejects it"],
        ["systemctl status prometheus / journalctl", "read the parse error"],
        ["nano … fix indent + add `for:`", "make the rule valid"],
        ["sudo systemctl restart prometheus", "rules loaded ✓"],
      ],
      goals: [
        { text: "Write a HighErrorRate alert (alert/expr/for, using rate())", coach: "nano /etc/prometheus/rules.yml — an alert needs `alert:`, `expr:` with `rate(...)`, and a `for:` duration.", check: () => /alert:\s*\w/.test(rules()) && /expr:/.test(rules()) && /rate\(/.test(rules()) },
        { text: "Load it (restart prometheus)", coach: "sudo systemctl restart prometheus", check: (w) => w.flags.firstRestart },
      ],
      onPhase(i, game) {},
      msgs: [
        { at: 1, from: "priya", text: "we found out about the LAST outage from a customer tweet. can we... not do that again? alerts please 🙏" },
        { at: 2, from: "grace", text: "Good alerts have a `for:` — fire on a sustained problem, not a one-second blip. Noise is how you learn to ignore alarms." },
      ],
      rootCause: { q: "Lesson of this task?", options: [
        "Monitoring is optional",
        "Alerts are config-as-code: a strict parser will reject malformed rules outright, and a rule without `for:` becomes noise — both must be right before you're 'covered'",
        "Prometheus is too strict to use",
        "Only alert on CPU",
      ], correct: 1 },
      hooks: {
        tryStartService(name, s, w, game) {
          if (name !== "prometheus") return true;
          w.flags.firstRestart = true;
          if (!valid()) {
            if (!w.flags._faulted) {
              w.flags._faulted = true;
              s.journal.push("prometheus[844]: error loading rules: yaml: line 5: did not find expected key (missing 'for:' or bad indent)");
              setTimeout(() => import("./ui.js").then((UI) => UI.chatMsg("grace", "It refused to load — read `journalctl -u prometheus`. Usually a bad indent or a missing `for:`. Fix the YAML and restart.")), 1400);
              game.injectGoals([
                { text: "Read why prometheus rejected the rule", coach: "journalctl -u prometheus (or systemctl status) shows the parse error.", check: (ww, g) => g.flag("promErr") },
                { text: "Fix the rule (valid YAML + `for:`) and reload", coach: "Add a `for: 5m` and fix indentation, then sudo systemctl restart prometheus.", check: (ww) => ww.flags.rulesLoaded },
              ]);
            }
            return "rules failed to load — prometheus started in degraded mode (no rules active)";
          }
          w.flags.rulesLoaded = true;
          return true;
        },
        onMutation(kind, d, w, game) { if ((kind === "svc-start" || kind === "edit") && /prometheus/.test(d || "")) { /* noop */ } },
        journalSeen(game) { game.setFlag("promErr"); },
        httpRequest: () => ({ code: 200, body: "ok" }),
      },
    };
  },
},

/* ===== 104 — AUTOMATE A CHORE (bash/cron) ===== */
{
  id: 104, stage: 1, kind: "task", title: "Automate the log cleanup you keep doing by hand", domain: "bash / cron",
  sev: "TASK", par: 420, campaign: false,
  brief: "Sprint task: you manually clear old logs every week. Stop being a cron job — write one. Author a cleanup script, make it executable, and schedule it. (It'll trip on an edge case first.)",
  real: { label: "Scripts that work until the directory doesn't exist — guard your assumptions", url: "https://github.com/danluu/post-mortems" },
  variations: ["A cleanup script with an unquoted variable that `rm -rf`s the wrong path when a var is empty.", "A cron job that runs as the wrong user and silently lacks permissions.", "A find -delete that also nukes files still being written."],
  build() {
    const fs = baseFs("you", { opt: { scripts: dir({}) } });
    const h = makeHost("ops-1", { fs, services: {}, crontabs: {} });
    const world = makeWorld({ hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } } });
    const scriptPath = "/opt/scripts/cleanup.sh";
    const script = () => getNode(h, scriptPath);
    return {
      world,
      comps: (w) => [
        { name: "cleanup.sh", st: script() ? (script().mode?.includes("x") ? "up" : "warn") : "warn" },
        { name: "ran ok", st: w.flags.ranOk ? "up" : "warn" },
        { name: "scheduled", st: /cleanup\.sh/.test(h.crontabs.root || "") ? "up" : "warn" },
      ],
      siteUp: () => true,
      optimal: [
        ["nano /opt/scripts/cleanup.sh", "write: find /var/log/old -mtime +7 -delete"],
        ["chmod +x /opt/scripts/cleanup.sh", "make it executable"],
        ["bash /opt/scripts/cleanup.sh", "first run fails: /var/log/old doesn't exist"],
        ["nano … add `mkdir -p /var/log/old` guard", "handle the missing dir"],
        ["bash /opt/scripts/cleanup.sh", "runs clean"],
        ["sudo crontab -e  → weekly entry", "schedule it"],
      ],
      goals: [
        { text: "Write cleanup.sh (delete files older than 7 days under /var/log/old)", coach: "nano /opt/scripts/cleanup.sh — e.g. `find /var/log/old -type f -mtime +7 -delete`.", check: () => { const s = script(); return s && /find .*\/var\/log\/old.*(delete|rm)/.test(s.content) && /mtime|7/.test(s.content); } },
        { text: "Make it executable and run it", coach: "chmod +x /opt/scripts/cleanup.sh && bash /opt/scripts/cleanup.sh", check: (w) => w.flags.firstRan },
      ],
      onPhase(i, game) {},
      msgs: [
        { at: 1, from: "grace", text: "Automation rule one: run it by hand first and watch it fail. A script you've never run is a future incident with a scheduler attached." },
      ],
      rootCause: { q: "What did the edge case teach?", options: [
        "Never automate",
        "Automation must handle the unhappy path — the dir that doesn't exist, the empty variable — because cron runs it unattended at 3am with nobody watching",
        "Cron is unreliable",
        "find is dangerous",
      ], correct: 1 },
      hooks: {
        scriptRan(content, w, game) {
          w.flags.firstRan = true;
          if (!/mkdir|test -d|\[ -d/.test(content) && !getNode(game.world.hosts["ops-1"], "/var/log/old")) {
            if (!w.flags._faulted) {
              w.flags._faulted = true;
              game.term("find: '/var/log/old': No such file or directory", "t-err");
              setTimeout(() => import("./ui.js").then((UI) => UI.chatMsg("grace", "There it is — the dir doesn't exist yet, so it errors. Guard it: `mkdir -p /var/log/old` at the top, or test for it. THEN it's safe to schedule.")), 1400);
              game.injectGoals([
                { text: "Harden the script for the missing directory", coach: "Add `mkdir -p /var/log/old` (or a `[ -d ... ]` guard) before the find.", check: () => /mkdir -p|test -d|\[ -d/.test(script()?.content || "") },
                { text: "Run it cleanly", coach: "bash /opt/scripts/cleanup.sh — no errors now.", check: (ww) => ww.flags.ranOk },
                { text: "Schedule it in cron (weekly)", coach: "sudo crontab -e → e.g. `0 4 * * 0 bash /opt/scripts/cleanup.sh`", check: () => /cleanup\.sh/.test(h.crontabs.root || "") },
              ]);
            }
          } else {
            w.flags.ranOk = true;
            if (!getNode(game.world.hosts["ops-1"], "/var/log/old")) game.run("mkdir -p /var/log/old");
          }
        },
        httpRequest: () => ({ code: 200, body: "ok" }),
      },
    };
  },
},

/* ===== 105 — TERRAFORM A NEW RESOURCE (terraform) ===== */
{
  id: 105, stage: 3, kind: "task", title: "Provision the new assets bucket (Terraform)", domain: "terraform",
  sev: "TASK", par: 480, campaign: true,
  brief: "Sprint task: the frontend team needs an S3 bucket for assets. Do it the right way — in code, not the console. Add the resource, plan, apply. (Plan will catch a real-world snag.)",
  real: { label: "First-apply snags: non-unique S3 names, missing provider/region, forgotten dependencies", url: "https://hn.algolia.com/api/v1/search?query=terraform%20s3%20bucket%20already%20exists&tags=story" },
  variations: ["A bucket name collision because S3 names are globally unique across all AWS accounts.", "An apply that half-succeeds and leaves state inconsistent after a credential timeout.", "A missing `depends_on` causing resources to create in the wrong order."],
  build() {
    const fs = baseFs("you", { srv: { infra: dir({ "main.tf": file('terraform {\n  required_providers {\n    aws = { source = "hashicorp/aws" }\n  }\n}\n\nprovider "aws" {\n  region = "us-east-1"\n}\n') }) } });
    const h = makeHost("ops-1", { fs, services: {} });
    const world = makeWorld({
      hosts: { "ops-1": h }, dns: { "shipfa.st": { A: "203.0.113.10" } },
      tf: { locked: false, lockId: "", resources: [] },
    });
    const tf = () => getNode(h, "/srv/infra/main.tf")?.content || "";
    const hasBucket = () => /resource\s+"aws_s3_bucket"/.test(tf());
    const uniqueName = () => { const m = tf().match(/bucket\s*=\s*"([^"]+)"/); return m && /shipfast|[a-z0-9-]{12,}/.test(m[1]) && !/assets"|my-bucket|test/.test(m[1]); };
    return {
      world,
      comps: (w) => [
        { name: "s3 resource", st: hasBucket() ? "up" : "warn" },
        { name: "plan", st: w.flags.planClean ? "up" : "warn" },
        { name: "applied", st: w.flags.applied ? "up" : "warn" },
      ],
      siteUp: () => true,
      optimal: [
        ['nano /srv/infra/main.tf  (add aws_s3_bucket "assets")', "declare the bucket in code"],
        ["terraform plan", "first plan errors: bucket name not globally unique"],
        ['edit bucket = "shipfast-assets-prod-8841"', "make the name globally unique"],
        ["terraform plan", "clean: 1 to add"],
        ["terraform apply", "create it for real"],
      ],
      goals: [
        { text: "Add an aws_s3_bucket resource and run plan", coach: 'nano /srv/infra/main.tf — add `resource "aws_s3_bucket" "assets" { bucket = "..." }`, then `terraform plan`.', check: (w) => w.flags.planned },
        // phase 2 injected by tfPlan when name not unique
      ],
      onPhase(i, game) {},
      msgs: [
        { at: 1, from: "lena", text: "frontend needs an assets bucket! you'll do it in terraform won't you 🥺 (priya said no more console clicking)" },
        { at: 2, from: "grace", text: "Read the plan like a code review. And remember S3 bucket names are globally unique — across every AWS account on earth. 'assets' was taken in 2009." },
      ],
      rootCause: { q: "Why did the first plan/apply fail?", options: [
        "Terraform bug",
        "S3 bucket names share one global namespace — a generic name like 'assets' collides with someone else's bucket; names must be globally unique",
        "Wrong region",
        "Missing credentials",
      ], correct: 1 },
      hooks: {
        tfPlan(w, game) {
          if (!hasBucket()) return { code: 1, lines: [{ text: "Error: no aws_s3_bucket resource found — add one first", cls: "t-err" }] };
          w.flags.planned = true;
          if (!uniqueName()) {
            if (!w.flags._faulted) {
              w.flags._faulted = true;
              setTimeout(() => import("./ui.js").then((UI) => UI.chatMsg("grace", "See the error? That bucket name is taken globally. Make it unique — prefix your org + env, e.g. shipfast-assets-prod-8841.")), 1400);
              game.injectGoals([
                { text: "Give the bucket a globally-unique name and plan clean", coach: 'Edit bucket = to something unique like "shipfast-assets-prod-8841", then `terraform plan` until it shows 1 to add.', check: (ww) => ww.flags.planClean },
                { text: "Apply the change", coach: "terraform apply", check: (ww) => ww.flags.applied },
              ]);
            }
            return { code: 1, lines: [
              { text: "aws_s3_bucket.assets: Planning...", cls: "t-dim" },
              { text: "Error: creating S3 Bucket: BucketAlreadyExists: the requested bucket name is not available (S3 names are global)", cls: "t-err" },
            ] };
          }
          w.flags.planClean = true;
          return { code: 0, lines: [{ text: "Plan: 1 to add, 0 to change, 0 to destroy.", cls: "t-ok" }] };
        },
        tfApply(w, game) {
          if (!hasBucket() || !uniqueName()) return { code: 1, lines: [{ text: "Error: fix the plan first (unique bucket name)", cls: "t-err" }] };
          w.flags.applied = true; w.tf.resources.push({ addr: "aws_s3_bucket.assets" });
          return { code: 0, lines: [{ text: "aws_s3_bucket.assets: Creating...", cls: "t-dim" }, { text: "Apply complete! Resources: 1 added, 0 changed, 0 destroyed.", cls: "t-ok" }] };
        },
        tfValidate: () => ({ code: 0, lines: [{ text: "Success! The configuration is valid.", cls: "t-ok" }] }),
        httpRequest: () => ({ code: 200, body: "ok" }),
      },
    };
  },
},
];

export const BUILD_BY_ID = Object.fromEntries(LEVELS_BUILD.map((l) => [l.id, l]));
