/* Shell: tokenizing, pipelines, redirection, sudo, $VAR expansion,
 * filter commands, and bash script execution. Commands live in registry. */
import { host, getNode, writeFile, resolvePath } from "./world.js";

export const registry = {};
export function cmd(names, fn, help) {
  for (const n of names.split(" ")) registry[n] = { fn, help };
}

export function tokenize(line) {
  const toks = [];
  let cur = "", q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null; else cur += c;
    } else if (c === '"' || c === "'") q = c;
    else if (c === " " || c === "\t") { if (cur) { toks.push(cur); cur = ""; } }
    else cur += c;
  }
  if (cur) toks.push(cur);
  return toks;
}

function expand(world, tok) {
  return tok.replace(/\$\{?(\w+)\}?/g, (_, v) => world.env[v] ?? "");
}

/* run one simple command -> {lines:[{text,cls}], code} */
function runSimple(game, world, argv, stdin) {
  const lines = [];
  const ctx = {
    game, world, host: host(world),
    stdin,
    sudo: world.sudo,
    out: (text, cls) => lines.push({ text: String(text), cls }),
    err: (text) => lines.push({ text: String(text), cls: "t-err" }),
  };
  let name = argv[0];
  if (name === "sudo") {
    world.sudo = true;
    const r = argv.length > 1 ? runSimple(game, world, argv.slice(1), stdin) : { lines: [], code: 0 };
    world.sudo = false;
    return r;
  }
  const entry = registry[name];
  if (!entry) {
    return { lines: [{ text: `bash: ${name}: command not found`, cls: "t-err" }], code: 127 };
  }
  let code = 0;
  try {
    code = entry.fn(ctx, argv.slice(1)) || 0;
  } catch (e) {
    lines.push({ text: `${name}: internal error: ${e.message}`, cls: "t-err" });
    code = 1;
  }
  return { lines, code };
}

/* full line: pipelines, && ; ||, redirection */
export function execLine(game, world, rawLine) {
  const results = [];
  // split by && / ; / || respecting nothing fancy
  const seqs = rawLine.split(/(\|\||&&|;)/);
  let lastCode = 0;
  for (let i = 0; i < seqs.length; i++) {
    const part = seqs[i].trim();
    if (part === "&&") { if (lastCode !== 0) break; continue; }
    if (part === "||") { if (lastCode === 0) break; continue; }
    if (part === ";" || !part) continue;

    // redirection
    let target = null, append = false, body = part;
    const redir = part.match(/(.*?)(>>|>)\s*(\S+)\s*$/);
    if (redir) { body = redir[1].trim(); append = redir[2] === ">>"; target = redir[3]; }

    const stages = body.split("|").map((s) => s.trim()).filter(Boolean);
    let stdin = null, res = { lines: [], code: 0 };
    for (const stage of stages) {
      const argv = tokenize(stage).map((t) => expand(world, t));
      if (!argv.length) continue;
      // var assignment: X=y
      if (argv.length === 1 && /^\w+=/.test(argv[0]) && stages.length === 1) {
        const [k, ...v] = argv[0].split("=");
        world.env[k] = v.join("=");
        res = { lines: [], code: 0 };
        continue;
      }
      res = runSimple(game, world, argv, stdin);
      stdin = res.lines.map((l) => l.text);
    }
    lastCode = res.code;
    if (target) {
      const h = host(world);
      const text = res.lines.map((l) => l.text).join("\n");
      const abs = resolvePath(h, target);
      const existing = getNode(h, abs);
      const prev = append && existing && existing.type === "f" ? existing.content + "\n" : "";
      if (!writeFile(h, abs, prev + text)) {
        results.push({ text: `bash: ${target}: No such file or directory`, cls: "t-err" });
        lastCode = 1;
      }
    } else {
      results.push(...res.lines);
    }
  }
  return { lines: results, code: lastCode };
}

/* execute a shell script file line by line */
export function execScript(game, world, content, out) {
  const lines = content.split("\n");
  let code = 0;
  for (let raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const r = execLine(game, world, line);
    for (const l of r.lines) out(l.text, l.cls);
    code = r.code;
  }
  return code;
}

/* stdin-aware filters used in pipelines */
function input(ctx, args, fileArgIdx = 0) {
  const fileArg = args.filter((a) => !a.startsWith("-"))[fileArgIdx];
  if (ctx.stdin && !fileArg) return ctx.stdin;
  if (fileArg) {
    const n = getNode(ctx.host, fileArg);
    if (!n || n.type !== "f") return null;
    return n.content.split("\n");
  }
  return ctx.stdin || [];
}

cmd("grep", (ctx, args) => {
  const flags = args.filter((a) => a.startsWith("-")).join("");
  const rest = args.filter((a) => !a.startsWith("-"));
  const pattern = rest[0];
  if (!pattern) { ctx.err("usage: grep [-iv] PATTERN [FILE]"); return 2; }
  let lines;
  if (rest[1]) {
    const n = getNode(ctx.host, rest[1]);
    if (!n) { ctx.err(`grep: ${rest[1]}: No such file or directory`); return 2; }
    lines = n.content.split("\n");
  } else lines = ctx.stdin || [];
  const re = new RegExp(pattern.replace(/[[\]\\^$.|?*+()]/g, (m) => "\\" + m), flags.includes("i") ? "i" : "");
  let matched = lines.filter((l) => re.test(l));
  if (flags.includes("v")) matched = lines.filter((l) => !re.test(l));
  if (flags.includes("c")) { ctx.out(matched.length); return matched.length ? 0 : 1; }
  matched.forEach((l) => ctx.out(l, re.test("") ? "" : undefined));
  return matched.length ? 0 : 1;
}, "grep [-i|-v|-c] PATTERN [FILE] — filter lines");

cmd("head", (ctx, args) => {
  const nArg = args.indexOf("-n");
  const n = nArg >= 0 ? parseInt(args[nArg + 1]) : 10;
  const lines = input(ctx, args.filter((a, i) => !(a === "-n" || (nArg >= 0 && i === nArg + 1))));
  if (!lines) { ctx.err("head: no input"); return 1; }
  lines.slice(0, n).forEach((l) => ctx.out(l));
}, "head [-n N] [FILE]");

cmd("tail", (ctx, args) => {
  const nArg = args.indexOf("-n");
  const n = nArg >= 0 ? parseInt(args[nArg + 1]) : 10;
  const clean = args.filter((a, i) => !(a === "-n" || (nArg >= 0 && i === nArg + 1) || a === "-f"));
  const lines = input(ctx, clean);
  if (!lines) { ctx.err(`tail: cannot open '${clean[0]}' for reading`); return 1; }
  lines.slice(-n).forEach((l) => ctx.out(l));
  if (args.includes("-f")) ctx.out("(following… press any key — simulated)", "t-dim");
}, "tail [-n N] [-f] [FILE]");

cmd("wc", (ctx, args) => {
  const lines = input(ctx, args);
  if (!lines) { ctx.err("wc: no input"); return 1; }
  const text = lines.join("\n");
  if (args.includes("-l")) ctx.out(lines.length);
  else ctx.out(`${lines.length} ${text.split(/\s+/).filter(Boolean).length} ${text.length}`);
}, "wc [-l] [FILE]");

cmd("sort", (ctx, args) => {
  let lines = [...(input(ctx, args) || [])].sort();
  if (args.includes("-r")) lines.reverse();
  if (args.includes("-n")) lines = [...(input(ctx, args) || [])].sort((a, b) => parseFloat(a) - parseFloat(b));
  if (args.includes("-h")) {
    const v = (s) => { const m = s.match(/^([\d.]+)([KMG]?)/); return m ? parseFloat(m[1]) * { "": 1, K: 1e3, M: 1e6, G: 1e9 }[m[2]] : 0; };
    lines = [...(input(ctx, args) || [])].sort((a, b) => v(a) - v(b));
    if (args.includes("-r")) lines.reverse();
  }
  lines.forEach((l) => ctx.out(l));
}, "sort [-n|-h|-r]");

cmd("uniq", (ctx, args) => {
  const lines = input(ctx, args) || [];
  const out = [];
  for (const l of lines) if (out[out.length - 1] !== l) out.push(l);
  out.forEach((l) => ctx.out(l));
}, "uniq");

cmd("cut", (ctx, args) => {
  const dIdx = args.indexOf("-d"), fIdx = args.indexOf("-f");
  const d = dIdx >= 0 ? args[dIdx + 1] : "\t";
  const f = fIdx >= 0 ? parseInt(args[fIdx + 1]) : 1;
  (input(ctx, []) || []).forEach((l) => ctx.out(l.split(d)[f - 1] ?? ""));
}, "cut -d CHAR -f N");

cmd("awk", (ctx, args) => {
  const prog = args.find((a) => a.includes("print"));
  const m = prog && prog.match(/print \$(\d+)/);
  (input(ctx, []) || []).forEach((l) => {
    const fields = l.trim().split(/\s+/);
    ctx.out(m ? fields[parseInt(m[1]) - 1] ?? "" : l);
  });
}, "awk '{print $N}'");

cmd("sed", (ctx, args) => {
  const expr = args.find((a) => /^s(.).+\1/.test(a));
  const fileArg = args.find((a) => !a.startsWith("-") && a !== expr);
  if (!expr) { ctx.err("sed: expression must look like s/old/new/[g] (any delimiter)"); return 1; }
  const delim = expr[1];
  const [, from, to, flags] = expr.split(delim);
  const inPlace = args.includes("-i");
  const lines = fileArg ? (getNode(ctx.host, fileArg)?.content.split("\n")) : ctx.stdin;
  if (!lines) { ctx.err(`sed: can't read ${fileArg || "stdin"}: No such file or directory`); return 1; }
  let re;
  try { re = new RegExp(from.replace(/[[\]\\^$.|?*+()]/g, (m) => "\\" + m), flags === "g" ? "g" : ""); }
  catch { ctx.err("sed: bad expression"); return 2; }
  const result = lines.map((l) => l.replace(re, to));
  if (inPlace && fileArg) {
    writeFile(ctx.host, fileArg, result.join("\n"));
    ctx.game.onMutation("sed", fileArg);
    return 0;
  }
  result.forEach((l) => ctx.out(l));
}, "sed [-i] 's/old/new/g' [FILE] — any delimiter (s#a#b#)");

cmd("xargs", (ctx, args) => {
  const sub = args.length ? args : ["echo"];
  const items = (ctx.stdin || []).flatMap((l) => l.trim().split(/\s+/)).filter(Boolean);
  const r = runSimple(ctx.game, ctx.world, [...sub, ...items], null);
  r.lines.forEach((l) => ctx.out(l.text, l.cls));
  return r.code;
}, "xargs CMD");

cmd("less more", (ctx, args) => {
  const lines = input(ctx, args);
  if (!lines) { ctx.err(`less: ${args[0]}: No such file`); return 1; }
  lines.forEach((l) => ctx.out(l));
}, "less FILE — (prints fully here)");

cmd("tee", (ctx, args) => {
  const f = args.filter((a) => !a.startsWith("-"))[0];
  const lines = ctx.stdin || [];
  lines.forEach((l) => ctx.out(l));
  if (f) writeFile(ctx.host, f, lines.join("\n"));
}, "tee FILE");
