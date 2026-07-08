/* SVG topology graph for the ops pane: nodes (status-colored) connected as a
 * request-flow chain, animated traffic, broken links in red, and a live
 * users-affected counter while the service is down. Falls back gracefully
 * from the level's `comps` array — no per-level authoring required. */

const COLOR = { up: "#34d399", warn: "#fbbf24", down: "#f87171", "": "#5d7290" };

export function renderTopology(container, comps, opts = {}) {
  const { usersAffected = 0, down = false } = opts;
  const W = container.clientWidth || 280;
  const n = comps.length;
  const rowH = 46;
  const H = Math.max(120, n * rowH + 30);
  const cx = Math.min(150, W / 2);

  const nodeSVG = comps.map((c, i) => {
    const y = 30 + i * rowH;
    const col = COLOR[c.st] || COLOR[""];
    const edge = i < n - 1 ? (() => {
      const nextDown = comps[i + 1].st === "down" || c.st === "down";
      const y2 = 30 + (i + 1) * rowH;
      return `<line x1="${cx}" y1="${y + 11}" x2="${cx}" y2="${y2 - 11}" stroke="${nextDown ? "#f87171" : "#2c405a"}" stroke-width="1.4" stroke-dasharray="3 4" ${nextDown ? "" : `class="flow"`}/>`;
    })() : "";
    return `${edge}
      <circle cx="${cx}" cy="${y}" r="7" fill="none" stroke="${col}" stroke-width="1.6" ${c.st === "down" ? 'class="pulse"' : ""}/>
      <circle cx="${cx}" cy="${y}" r="3" fill="${col}"/>
      <text x="${cx + 16}" y="${y + 4}" fill="${col}" font-size="11" font-family="monospace" letter-spacing="0.5">${escapeText(c.name)}</text>`;
  }).join("");

  container.innerHTML = `
    <svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">
      <style>
        .flow { animation: dash 1s linear infinite; }
        @keyframes dash { to { stroke-dashoffset: -14; } }
        .pulse { animation: tp 1.3s ease-out infinite; }
        @keyframes tp { 0%{r:7;opacity:1} 100%{r:16;opacity:0} }
      </style>
      ${nodeSVG}
    </svg>
    ${down ? `<div style="text-align:center;font-size:10px;letter-spacing:1px;color:#f87171;padding:4px 0 8px">▲ ${usersAffected.toLocaleString()} USERS AFFECTED</div>`
            : `<div style="text-align:center;font-size:10px;letter-spacing:1px;color:#34d399;padding:4px 0 8px">● all systems nominal</div>`}`;
}

function escapeText(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

/* public status page line — what customers/investors see */
export function statusLabel(down, escalated) {
  if (!down) return { text: "OPERATIONAL", color: "#34d399" };
  return escalated ? { text: "MAJOR OUTAGE", color: "#f87171" } : { text: "DEGRADED", color: "#fbbf24" };
}
