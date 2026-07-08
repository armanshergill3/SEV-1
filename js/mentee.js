/* Mentor → mentee flip. After Grace leaves (end of Series A), YOU guide Sam.
 * During stage 3-4 incidents Sam proposes a command; you approve, correct, or
 * refuse. Good supervision trains Sam (samSkill) and pays off in the finale. */
import { showModal, hideModal, chatMsg, chatSys, focusInput } from "./ui.js";

/* Proposals keyed by level id. `at` = seconds into the incident.
 * Each option: { label, good (bool), reply, bad (optional setback fn) } */
export const SAM_PROPOSALS = {
  17: { at: 30, sam: "There's a flood hitting /api/search. Should I just `sudo systemctl restart nginx` to clear it?",
    options: [
      { label: "✅ Do it — a restart will fix it", good: false, reply: "Sam restarts nginx. The flood resumes in seconds — restarting doesn't stop an attacker. You lost 20s. Coach him next time." },
      { label: "✏️ Correct: rate-limit the endpoint + block the /16 instead", good: true, reply: "Sam: 'ohhh, treat the cause not the symptom. On it — limit_req plus an iptables DROP.' He's learning." },
      { label: "🛑 Not yet — show me the access.log pattern first", good: true, reply: "Sam pulls the logs: 'same UA, same /16. Got it.' Good instinct to teach — diagnose before acting." },
    ] },
  18: { at: 28, sam: "The ASG is at 48 instances! Should I set desired-capacity to 6 right now to stop the bleeding?",
    options: [
      { label: "✅ Yes, scale it down to 6 immediately", good: false, reply: "Sam scales down — and the ASG climbs right back, because the pegged-CPU signal is still firing. He looks confused. Teach the order." },
      { label: "✏️ Correct: fix the hot-loop exporter FIRST, then scale", good: true, reply: "Sam: 'right — the autoscaler's just obeying a broken metric. Revert the exporter, THEN scale.' Nicely guided." },
      { label: "🛑 What's making the CPU spike? Find that first", good: true, reply: "Sam digs into the exporter commit: 'a 1ms hot loop, found it.' You taught him to chase the cause." },
    ] },
  19: { at: 35, sam: "Users are logged out. Should I `kubectl rollout restart deployment/api` to refresh everything?",
    options: [
      { label: "✅ Sure, restart the deployment", good: false, reply: "Sam restarts — pods reconnect to the broken primary and writes keep flowing, threatening the replica's copy. Dangerous. Stop him sooner next time." },
      { label: "✏️ Correct: scale api to 0 FIRST to stop writes", good: true, reply: "Sam: 'freeze writes before touching the data — protect the replica. Understood.' Exactly the lesson." },
      { label: "🛑 Don't touch anything yet — verify the replica's lag", good: true, reply: "Sam checks: 'replica's 4 min behind but has the table. So we can recover — carefully.' You taught him to look before leaping." },
    ] },
  21: { at: 55, sam: "It's chaos — deploy, cert, AND quota all at once. Should I just start fixing the cert since I know that one?",
    options: [
      { label: "✅ Yes, start with the cert", good: false, reply: "Sam fixes the cert — good, but the bad deploy is the bigger bleed and it kept burning while he worked the small fix. Teach triage by blast radius." },
      { label: "✏️ Correct: roll back the deploy first (biggest blast radius)", good: true, reply: "Sam: 'triage by impact — rollback first, it's the most users. Then cert, then quota. Got it.' He's thinking like a senior now." },
      { label: "🛑 Take the cert — I'll roll back the deploy. Parallelize.", good: true, reply: "Sam takes the cert while you handle the rollback. Two fixes at once. This is what a team is. He grins." },
    ] },
};

export function menteeTick(game) {
  if (!game.menteeActive) return;
  const p = SAM_PROPOSALS[game.def.id];
  if (!p || game.levelFlags._sam || game.elapsed < p.at) return;
  if (game.modalUp && game.modalUp()) return;
  game.levelFlags._sam = true;
  showProposal(game, p);
}

function showProposal(game, p) {
  game.paused = true; // freeze the clock while you mentor — like a real pairing pause
  const box = showModal(`
    <div class="call-banner" style="border-color:#34d39966;background:rgba(52,211,153,.06)">
      <div class="call-avatar" style="background:#34d39922;color:#34d399;border:1px solid #34d399">S</div>
      <div><div class="c-name">Sam</div><div class="c-sub" style="color:#34d399;animation:none">YOUR JUNIOR — ASKING FOR GUIDANCE</div></div>
    </div>
    <p class="quote" style="border-color:#34d399;color:#bdf0dd">“${p.sam}”</p>
    <p style="font-size:11px;color:var(--dim)">You're the senior now. Guide well — good calls train Sam; bad supervision has consequences.</p>
    <div class="choices"></div>`);
  const wrap = box.querySelector(".choices");
  p.options.forEach((o) => {
    const b = document.createElement("button");
    b.textContent = o.label;
    b.onclick = () => {
      hideModal();
      game.paused = false;
      if (o.good) {
        game.xp += 25;
        game.trust = Math.min(100, game.trust + 3);
        game.samSkill = (game.samSkill || 0) + 1;
        game.save();
        chatSys(`🟢 you mentored Sam well (+25 XP, Sam is learning) — ${o.reply}`);
      } else {
        game.trust = Math.max(0, game.trust - 4);
        game.downSec += 15;
        chatSys(`🔴 supervision slip — ${o.reply}`);
        setTimeout(() => chatMsg("sam", "sorry! I'll ask more before I act next time 😅"), 1200);
      }
      focusInput();
    };
    wrap.appendChild(b);
  });
}

/* finale payoff: a well-trained Sam takes initiative */
export function menteeFinalePayoff(game) {
  if (game.def.id !== 21) return;
  if ((game.samSkill || 0) >= 2) {
    setTimeout(() => chatMsg("sam", "I've got the cert renewal — I've seen you do it since the garage days. You focus on the rollback. We've got this. 💪"), 4000);
    setTimeout(() => chatSys("🟢 Sam handles a sub-task on his own — the engineer you trained is now an engineer. (Third Way: you made yourself replaceable, the right way.)"), 6000);
  } else {
    setTimeout(() => chatMsg("sam", "tell me exactly what to do — I don't want to break anything tonight 😰"), 4000);
  }
}

/* Grace's departure scene — shown when crossing Series A → Series B. */
export function showGraceDeparture(onDone) {
  const box = showModal(`
    <h2>GRACE IS LEAVING</h2>
    <div class="m-sub">END OF SERIES A — A GOODBYE</div>
    <div class="call-banner" style="border-color:#2dd4bf66;background:rgba(45,212,191,.06)">
      <div class="call-avatar" style="background:#2dd4bf22;color:#2dd4bf;border:1px solid #2dd4bf">G</div>
      <div><div class="c-name">Grace</div><div class="c-sub" style="color:#2dd4bf;animation:none">SENIOR SRE — MOVING ON</div></div>
    </div>
    <p>Grace pings you privately.</p>
    <p class="quote" style="border-color:#2dd4bf;color:#9fe7dc">“A bigger ship came calling and I'm taking the helm — I leave Friday. But listen: you don't need me anymore. You stopped reaching for hints levels ago. You write runbooks now. You teach the room.</p>
    <p class="quote" style="border-color:#2dd4bf;color:#9fe7dc">The board's giving you a junior — Sam. Be the Grace I was for you. That's the whole job, in the end: turn your scars into someone else's runbook. Third Way. Go.”</p>
    <p style="text-align:center;color:var(--dim);font-size:11px">From now on, Grace's voice goes quiet. Sam will start asking YOU.</p>
    <div class="choices"><button id="grace-bye">“Thank you for everything, Grace.”</button></div>`);
  box.querySelector("#grace-bye").onclick = () => { hideModal(); onDone(); };
}
