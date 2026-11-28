#!/usr/bin/env node
/*
 * Morning pipeline for the study pages. It loads each page in jsdom and reuses the page's own
 * theme picker, prompts, validators and shuffling, so a published day is exactly what the page expects.
 *
 *   node tools/daily.mjs plan   <step3|rad> [YYYY-MM-DD]   -> writes prompt files into the work folder
 *   node tools/daily.mjs check  <step3|rad> [date]          -> validates the reply files, writes review.txt
 *   node tools/daily.mjs review <step3|rad> [date]          -> applies the blind review; writes regenerate.txt if needed
 *   node tools/daily.mjs finish <step3|rad> [date]          -> builds <module>/days/<date>.json and updates the index
 *
 * Work folder: $DAILY_WORK (default /tmp/study-daily)/<module>/<date>/
 * Exit codes: 0 done with this step, 1 fix the named reply files and re-run, 2 a further reply is needed (named in the output).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [, , step, mod, dateArg] = process.argv;
const MODULES = ["step3", "rad"];
if (!["plan", "check", "review", "finish"].includes(step) || !MODULES.includes(mod)) {
  console.error("usage: node tools/daily.mjs <plan|check|review|finish> <step3|rad> [YYYY-MM-DD]");
  process.exit(64);
}
const tz = process.env.STUDY_TZ || readJSON(path.join(ROOT, "config.json"), {}).timeZone || "America/New_York";
const date = dateArg || new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { console.error("bad date " + date); process.exit(64); }

const WORK = path.join(process.env.DAILY_WORK || "/tmp/study-daily", mod, date);
const DAYS = path.join(ROOT, mod, "days");
fs.mkdirSync(WORK, { recursive: true });
fs.mkdirSync(DAYS, { recursive: true });

function readJSON(p, dflt) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return dflt; } }
function writeJSON(p, v) { fs.writeFileSync(p, JSON.stringify(v, null, 1) + "\n"); }
const W = f => path.join(WORK, f);
const plain = v => JSON.parse(JSON.stringify(v));

/* Load the page so its functions are available. */
const html = fs.readFileSync(path.join(ROOT, mod, "index.html"), "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: `https://study.local/${mod}/`, pretendToBeVisual: true });
const win = dom.window;
const page = expr => win.eval(expr);
const config = readJSON(path.join(ROOT, "config.json"), {});
const index = readJSON(path.join(DAYS, "index.json"), []);
const done = code => { try { win.close(); } catch {} process.exit(code); };

function seedHistory() {
  const S = page("S");
  S.progs.clear();
  for (const e of index) if (e.date < date) S.progs.set(e.date, { kind: "prog", date: e.date, themeId: e.themeId, themeName: e.themeName, level: e.level || "", objectives: e.objectives || [], answers: {} });
  if (mod === "rad") { const lvl = (config.rad && config.rad.level) || "ms4"; S.profile.level = "auto"; S.profile.stage = lvl; }
}
function avoidList(n) {
  return index.filter(e => e.date < date).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, n).flatMap(e => e.objectives || []);
}
function ctxFromState(st) {
  win.__st = st;
  const theme = page(`THEMES.find(t => t.id === window.__st.themeId)`);
  return { theme, anchor: st.anchor, weak: [], avoid: st.avoid, level: st.level };
}

/* ---------------- plan ---------------- */
function plan() {
  seedHistory();
  let st;
  if (mod === "step3") {
    const pick = page(`pickTheme(${JSON.stringify(date)})`);
    const anchor = pick.theme.topics[pick.useCount % pick.theme.topics.length];
    st = { module: mod, date, themeId: pick.theme.id, themeName: pick.theme.name, anchor, avoid: avoidList(6) };
  } else {
    const r = page(`(() => { const pick = pickTheme(${JSON.stringify(date)}), lvl = currentLevel();
      const anchor = (pick.intro && lvl === "ms4" && THEME_INTRO[pick.theme.id]) || pick.theme.topics[pick.useCount % pick.theme.topics.length];
      return { id: pick.theme.id, name: pick.theme.name, short: pick.theme.short, anchor, lvl }; })()`);
    st = { module: mod, date, themeId: r.id, themeName: r.name, themeShort: r.short, anchor: r.anchor, level: r.lvl, avoid: avoidList(8) };
  }
  writeJSON(W("state.json"), st);
  win.__ctx = ctxFromState(st);
  const files = [];
  const put = (name, text) => { fs.writeFileSync(W(name), text); files.push(name); };
  if (mod === "step3") {
    put("prompt-fip.txt", page(`PROMPTS.questions({ ...window.__ctx, exam: "FIP", n: 4 })`));
    put("prompt-acm.txt", page(`PROMPTS.questions({ ...window.__ctx, exam: "ACM", n: 6 })`));
    put("prompt-ccs.txt", page(`PROMPTS.ccs(window.__ctx)`));
    put("prompt-article.txt", page(`PROMPTS.article(window.__ctx)`));
  } else {
    put("prompt-questions.txt", page(`PROMPTS.questions({ ...window.__ctx, n: QN })`));
    put("prompt-article.txt", page(`PROMPTS.article(window.__ctx)`));
  }
  console.log(`PLAN ${mod} ${date}: theme "${st.themeName}", anchor "${st.anchor}"${st.level ? `, level ${st.level}` : ""}`);
  console.log(`Work folder: ${WORK}`);
  for (const f of files) console.log(`  answer ${f}  ->  ${f.replace("prompt-", "reply-").replace(".txt", ".json")}`);
  console.log("Each reply file must hold only the JSON the prompt asks for. Then run: check");
}

/* ---------------- check ---------------- */
function parts() {
  return mod === "step3"
    ? [{ key: "fip", kind: "q", exam: "FIP", n: 4 }, { key: "acm", kind: "q", exam: "ACM", n: 6 }, { key: "ccs", kind: "ccs" }, { key: "article", kind: "article" }]
    : [{ key: "questions", kind: "q", n: page("QN") }, { key: "article", kind: "article" }];
}
function validateQs(raw, n, exam) {
  const arr = Array.isArray(raw) ? raw : raw && raw.questions;
  if (!Array.isArray(arr)) return { ok: false, errors: ['reply must be {"questions":[...]}'] };
  win.__arr = arr;
  const res = arr.map((q, i) => plain(page(`validateQuestion(window.__arr[${i}], ${i}${exam ? `, ${JSON.stringify(exam)}` : ""})`)));
  const good = res.filter(r => r.value).map(r => r.value).slice(0, n);
  const errs = res.flatMap(r => r.errs || []);
  return good.length >= n ? { ok: true, value: good } : { ok: false, errors: [`only ${good.length} of ${n} questions are valid`, ...errs] };
}
function check() {
  const st = readJSON(W("state.json"));
  if (!st) { console.error("No plan for this date. Run: plan"); done(1); }
  let bad = 0; const out = {};
  for (const p of parts()) {
    const f = `reply-${p.key}.json`, raw = readJSON(W(f), undefined);
    if (raw === undefined) { console.log(`MISSING ${f} (or not valid JSON)`); bad++; continue; }
    let v;
    if (p.kind === "q") v = validateQs(raw, p.n, p.exam);
    else { win.__raw = raw; v = plain(page(p.kind === "ccs" ? "validateCase(window.__raw)" : "validateArticle(window.__raw)")); }
    if (!v.ok) { console.log(`FIX ${f}:\n  - ${v.errors.slice(0, 12).join("\n  - ")}`); bad++; continue; }
    out[p.key] = v.value;
    console.log(`OK  ${f}`);
  }
  if (bad) { console.log("\nRewrite the files above to fix every problem listed, then run check again."); done(1); }
  const raws = mod === "step3" ? [...out.fip, ...out.acm] : out.questions;
  win.__qs = raws;
  const qs = plain(page(`window.__qs.map((q, i) => shuffleQuestion({ ...q, id: "q" + (i + 1)${mod === "rad" ? `, domain: ${JSON.stringify(st.themeShort)}` : ""} }))`));
  writeJSON(W("assembled.json"), { questions: qs, ccs: out.ccs || null, article: out.article });
  win.__qs = qs;
  const items = page(`window.__qs.map(q => ({ id: q.id, stem: q.stem,${mod === "rad" ? " figure: q.figure || undefined," : ""} leadIn: q.leadIn, choices: q.choices.map((c, i) => LETTERS[i] + ". " + c.text) }))`);
  win.__items = items;
  fs.writeFileSync(W("prompt-review.txt"), page("PROMPTS.review(window.__items)"));
  console.log(`\nAll parts valid. Blind review needed: give ${W("prompt-review.txt")} to a reviewer that has NOT seen the answer key`);
  console.log(`(a fresh subagent), save its JSON reply as ${W("reply-review.json")}, then run: review`);
  done(2);
}

/* ---------------- review ---------------- */
function review() {
  const a = readJSON(W("assembled.json")), raw = readJSON(W("reply-review.json"), undefined);
  if (!a) { console.error("Run check first."); done(1); }
  if (raw === undefined) { console.log("MISSING reply-review.json"); done(1); }
  win.__qs = a.questions; win.__raw = raw;
  const v = plain(page("validateReview(window.__raw, window.__qs)"));
  if (!v.ok) { console.log(`FIX reply-review.json:\n  - ${v.errors.join("\n  - ")}`); done(1); }
  win.__rv = v.value;
  const flagged = plain(page("window.__qs.map(q => ({ q, reasons: reviewReasons(q, window.__rv[q.id]) })).filter(x => x.reasons.length)"));
  writeJSON(W("flagged.json"), flagged);
  if (!flagged.length) { console.log("Review passed with no flags."); return finish(); }
  const st = readJSON(W("state.json"));
  win.__fl = flagged; win.__ctx = ctxFromState(st);
  const originals = mod === "step3"
    ? page(`window.__fl.map(f => ({ exam: f.q.exam, system: f.q.system, discipline: f.q.discipline, task: f.q.task, topic: f.q.topic, stem: f.q.stem, leadIn: f.q.leadIn, choices: f.q.choices.map(c => c.text), keyedAnswer: f.q.choices[f.q.answerIndex].text, reviewerConcern: f.reasons.join("; ") }))`)
    : page(`window.__fl.map(f => ({ skill: f.q.skill, topic: f.q.topic, stem: f.q.stem, figure: f.q.figure || null, leadIn: f.q.leadIn, choices: f.q.choices.map(c => c.text), keyedAnswer: f.q.choices[f.q.answerIndex].text, reviewerConcern: f.reasons.join("; ") }))`);
  win.__orig = originals;
  fs.writeFileSync(W("prompt-regenerate.txt"), page(`PROMPTS.regenerate({ originals: window.__orig, theme: window.__ctx.theme${mod === "rad" ? ", level: window.__ctx.level" : ""} })`));
  console.log(`${flagged.length} question(s) flagged: ${flagged.map(f => `${f.q.id} (${f.reasons.join("; ")})`).join(" | ")}`);
  console.log(`Answer ${W("prompt-regenerate.txt")} into ${W("reply-regenerate.json")}, then run: finish`);
  done(2);
}

/* ---------------- finish ---------------- */
function finish() {
  const st = readJSON(W("state.json")), a = readJSON(W("assembled.json")), flagged = readJSON(W("flagged.json"), []);
  if (!st || !a) { console.error("Run plan and check first."); done(1); }
  const qs = a.questions.map(q => ({ ...q }));
  const summary = { checked: fs.existsSync(W("reply-review.json")), replaced: 0, flaggedKept: 0 };
  if (flagged.length) {
    const raw = readJSON(W("reply-regenerate.json"), undefined);
    const arr = raw === undefined ? [] : Array.isArray(raw) ? raw : (raw && raw.questions) || [];
    flagged.forEach((f, i) => {
      const idx = qs.findIndex(q => q.id === f.q.id);
      win.__q = arr[i];
      const r = arr[i] ? plain(page(`validateQuestion(window.__q, ${i}${mod === "step3" ? `, ${JSON.stringify(f.q.exam)}` : ""})`)) : {};
      if (r.value) {
        win.__r = { ...r.value, id: f.q.id, ...(mod === "rad" ? { domain: st.themeShort } : {}) };
        qs[idx] = plain(page("shuffleQuestion(window.__r)")); summary.replaced++;
      } else { qs[idx] = { ...f.q, reviewNote: "Reviewer concern: " + f.reasons.join("; ") + "." }; summary.flaggedKept++; }
    });
  }
  const base = { kind: "day", date, theme: { id: st.themeId, name: st.themeName }, anchor: st.anchor, source: "daily", createdAt: Date.now(), questions: qs, article: a.article, errors: {}, review: summary };
  let day;
  if (mod === "step3") day = { ...base, ccs: a.ccs };
  else day = { ...base, theme: { ...base.theme, short: st.themeShort }, level: st.level, lab: plain(page(`newLab(${JSON.stringify(st.themeId)}, ${JSON.stringify(date)})`)) };
  writeJSON(path.join(DAYS, `${date}.json`), day);
  const entry = { date, themeId: st.themeId, themeName: st.themeName, anchor: st.anchor, ...(st.level ? { level: st.level } : {}), objectives: qs.map(q => q.objective) };
  const next = index.filter(e => e.date !== date).concat(entry).sort((x, y) => (x.date < y.date ? -1 : 1));
  writeJSON(path.join(DAYS, "index.json"), next);
  console.log(`PUBLISHED ${mod}/days/${date}.json (${qs.length} questions; ${summary.replaced} replaced, ${summary.flaggedKept} kept with a note)`);
  done(0);
}

({ plan, check, review, finish })[step]();
if (step === "plan") done(0);
