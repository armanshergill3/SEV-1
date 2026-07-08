/* WebAudio blips — no asset files. Toggleable, persisted, default off. */
let ctx = null;
let enabled = false;
try { enabled = localStorage.getItem("sev1-sound") === "1"; } catch { /* default off */ }

function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; } }
  return ctx;
}

function tone(freq, dur, type = "sine", gain = 0.08, slideTo = null) {
  const a = ac();
  if (!a) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, a.currentTime);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + dur);
  g.gain.setValueAtTime(gain, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  o.connect(g); g.connect(a.destination);
  o.start(); o.stop(a.currentTime + dur);
}

export const SND = {
  chat() { if (enabled) tone(660, 0.07, "sine", 0.05); },
  key() { if (enabled) tone(220, 0.02, "square", 0.012); },
  page() { if (enabled) { tone(440, 0.12, "square", 0.07); setTimeout(() => tone(440, 0.12, "square", 0.07), 160); } },
  alert() { if (enabled) { tone(880, 0.18, "sawtooth", 0.08, 220); } },
  success() { if (enabled) { tone(523, 0.1, "sine", 0.06); setTimeout(() => tone(784, 0.16, "sine", 0.06), 110); } },
  fail() { if (enabled) tone(180, 0.25, "sawtooth", 0.07, 80); },
};

export function soundEnabled() { return enabled; }
export function toggleSound() {
  enabled = !enabled;
  try { localStorage.setItem("sev1-sound", enabled ? "1" : "0"); } catch { /* ignore */ }
  if (enabled) { ac()?.resume?.(); SND.success(); }
  return enabled;
}
