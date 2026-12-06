// Turns the data the daily job collected (_data/<date>/*.json) into one short text file Claude reads to write
// the weekly reports. Usage: node tools/digest.mjs <general|fmt|revix|innov> [days, default 7] → _data/digest-<set>.md
// For a set: every English field shows worldwide jobs + questions, then searches and bad App Store reviews per region
// (World / USA / Europe-UK); Arabic fields come last (they make the Arab-countries report).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SET = process.argv[2] || 'general';
const DAYS = Number(process.argv[3] || 7);
const base = path.join(ROOT, '_data');
const since = new Date(Date.now() - DAYS * 864e5).toISOString().slice(0, 10);
const days = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= since).sort() : [];
const one = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const read = (d, f) => { try { return JSON.parse(fs.readFileSync(path.join(base, d, f), 'utf8')); } catch { return null; } };
const out = [];
const write = () => {
  const file = path.join(base, 'digest-' + SET + '.md');
  fs.writeFileSync(file, out.join('\n'));
  console.log(file, out.length, 'lines,', Math.round(fs.statSync(file).size / 1024) + ' KB');
};

if (SET === 'innov') {
  const seen = { hn: new Map(), ph: new Map(), gh: new Map() };
  for (const d of days) {
    const j = read(d, '-innov.json');
    if (!j) continue;
    for (const k of Object.keys(seen)) for (const x of j.D[k] || []) {
      const old = seen[k].get(x.u);
      if (!old) seen[k].set(x.u, { ...x, days: 1 });
      else { old.days++; old.today = (old.today || 0) + (x.today || 0); old.pts = Math.max(old.pts || 0, x.pts || 0); }
    }
  }
  out.push(`# New products worldwide — ${days[0] || '?'} → ${days[days.length - 1] || '?'}`, '');
  out.push('## Show HN (points | comments)');
  [...seen.hn.values()].sort((a, b) => b.pts - a.pts).slice(0, 60).forEach((x) => out.push(`- ${one(x.t, 140)} | ${x.pts} | ${x.c} | ${x.u}`));
  out.push('', '## Product Hunt');
  [...seen.ph.values()].slice(0, 80).forEach((x) => out.push(`- ${one(x.t, 80)} — ${one(String(x.d).replace(/\s*Discussion\s*\|\s*Link\s*$/, ''), 180)} | ${x.u}`));
  out.push('', '## GitHub trending (stars gained | days on the list)');
  [...seen.gh.values()].sort((a, b) => b.today - a.today).slice(0, 50).forEach((x) => out.push(`- ${x.t} — ${one(x.d, 160)} | +${x.today} | ${x.days}d`));
  write();
  process.exit(0);
}

// key: q|hl → { q, hl, gl, R: { world|us|eu|arab: { suggest, reviews, freelance, questions } (deduped maps) } }
const by = new Map();
for (const d of days) {
  for (const f of fs.readdirSync(path.join(base, d)).filter((x) => x.endsWith('.json') && !x.startsWith('-'))) {
    const j = read(d, f);
    if (!j) continue;
    if ((j.set || 'general') !== SET) continue;
    const region = j.region || (j.hl === 'ar' ? 'arab' : 'world');
    const k = j.q + '|' + j.hl;
    const e = by.get(k) || { q: j.q, hl: j.hl, gl: j.hl === 'ar' ? j.gl : '', days: new Set(), R: {} };
    e.days.add(d);
    const R = (e.R[region] ||= { suggest: new Map(), freelance: new Map(), reviews: new Map(), questions: new Map() });
    for (const [src, list] of Object.entries(j.D || {})) for (const x of list || []) {
      const key = String(x.text || '').toLowerCase().slice(0, 90);
      if (key && R[src] && !R[src].has(key)) R[src].set(key, x);
    }
    by.set(k, e);
  }
}

const PROBLEM = /not working|without|free|alternative|how to|how do|can i|problem|error|fix|convert|template|automat|track|manage|best|cheap|software|app|tool|plugin|add.?in|script|export|import|batch|mistake|slow|مشكل|ازاي|إزاي|كيف|طريق|بدون|مجان|برنامج|تطبيق|نموذج|افضل|أفضل|تحويل|حساب|شرح|تحميل/i;
const L = (m) => [...(m || new Map()).values()];
// ---------- cleaning (2026-12-06) ----------
// The job sites return the same general list for many searches → drop jobs that show up in 3+ fields.
// App Store search often brings games ("Restaurant Game" for restaurant management) → drop them.
// Show reviews from several apps (not only the first app), with a count of bad reviews per app.
// Keep only real forum questions (Ask/Show HN or a question mark), and drop Arabic searches that drift to another meaning.
const GAME = /game|\bsim\b|simulator|frenzy|madness|cooking legend|pizza ready|scary teacher|dr\. cares|monster high|sally's|serenity's spa|perfect beauty salon|study room/i;
const DRIFT = { 'مخزون': /حديد|مبيض|بويض|سكر|الدم|الجسم|للشعر/ };
const jobKey = (x) => String(x.text || '').toLowerCase().slice(0, 60);
const jobFields = new Map();
for (const e of by.values()) for (const R of Object.values(e.R)) for (const x of R.freelance.values()) {
  const k = e.hl + '|' + jobKey(x);
  (jobFields.get(k) || jobFields.set(k, new Set()).get(k)).add(e.q);
}
const dropped = { jobs: 0, reviews: 0 };
const realJobs = (list, hl) => {
  const keep = list.filter((x) => (jobFields.get(hl + '|' + jobKey(x))?.size || 0) < 3).sort((a, b) => (b.bids || 0) - (a.bids || 0));
  dropped.jobs += list.length - keep.length;
  return keep;
};
const realReviews = (list) => {
  const byApp = new Map();
  for (const x of list) if (!GAME.test(x.app || '')) (byApp.get(x.app) || byApp.set(x.app, []).get(x.app)).push(x);
  const lists = [...byApp.values()].sort((a, b) => b.length - a.length), mixed = [];
  for (let i = 0; lists.some((l) => l[i]); i++) for (const l of lists) if (l[i]) mixed.push(l[i]);
  dropped.reviews += list.length - mixed.length;
  return { list: mixed, count: lists.map((l) => `${l[0].app || '?'} ${l.length}`).join(', ') };
};
const realQuestion = (t) => /^(ask|show|tell|launch) hn|\?/i.test(t);
const NAME = { world: 'World (Google worldwide, US App Store)', us: 'USA (Google US, US App Store)', eu: 'Europe/UK (Google UK, UK App Store)' };
const en = [...by.values()].filter((e) => e.hl === 'en').sort((a, b) => a.q.localeCompare(b.q));
const ar = [...by.values()].filter((e) => e.hl === 'ar').sort((a, b) => a.q.localeCompare(b.q));
const allDays = [...new Set([...by.values()].flatMap((e) => [...e.days]))].sort();
out.push(`# Search Radar digest — set "${SET}" — ${allDays[0] || '?'} → ${allDays[allDays.length - 1] || '?'} (${allDays.length} days, ${en.length} English + ${ar.length} Arabic fields)`, '');
out.push('# PART 1 — English fields (for the World, USA and Europe/UK reports)', '');
for (const e of en) {
  const W = e.R.world || {};
  const jobs = realJobs(L(W.freelance), 'en'), qs = L(W.questions).filter((x) => realQuestion(x.text));
  out.push(`## ${e.q} — paid jobs ${jobs.length}, questions ${qs.length}`);
  out.push('### Paid jobs, worldwide, most bids first (title | budget | bids)');
  jobs.slice(0, 15).forEach((x) => out.push(`- ${one(x.text, 140)} | ${x.b || '?'} | ${x.bids ?? '?'}`));
  out.push('### Questions, worldwide');
  qs.slice(0, 10).forEach((x) => out.push(`- ${one(x.text, 140)}`));
  const shown = new Set(); // a search or review already listed for an earlier region is not repeated
  for (const r of ['world', 'us', 'eu']) {
    const R = e.R[r];
    if (!R) continue;
    const s = L(R.suggest), { list: rv, count } = realReviews(L(R.reviews));
    out.push(`### ${NAME[r]} — searches ${s.length}, bad reviews ${rv.length}${count ? ' (' + count + ')' : ''}`);
    rv.filter((x) => !shown.has(x.text)).slice(0, r === 'world' ? 12 : 8).forEach((x) => { shown.add(x.text); out.push(`- review ${x.app || '?'}: ${one(x.text, 200)}`); });
    const ss = s.map((x) => x.text).filter((t) => PROBLEM.test(t) && !shown.has(t));
    ss.forEach((t) => shown.add(t));
    if (ss.length) out.push('- searches: ' + ss.slice(0, r === 'world' ? 40 : 25).map((t) => one(t, 70)).join(' · '));
  }
  out.push('');
}
out.push('# PART 2 — Arabic fields (for the Arab-countries report)', '');
for (const e of ar) {
  const R = e.R.arab || {};
  const D = Object.fromEntries(['suggest', 'freelance', 'reviews', 'questions'].map((k) => [k, L(R[k])]));
  const rr = realReviews(D.reviews);
  D.freelance = realJobs(D.freelance, 'ar');
  D.reviews = rr.list;
  if (DRIFT[e.q]) D.suggest = D.suggest.filter((x) => !DRIFT[e.q].test(x.text));
  out.push(`## ${e.q} · ${e.gl} — searches ${D.suggest.length}, paid jobs ${D.freelance.length}, bad reviews ${D.reviews.length}${rr.count ? ' (' + rr.count + ')' : ''}, questions ${D.questions.length}`);
  out.push('### Paid jobs (title | budget | bids)');
  D.freelance.slice(0, 15).forEach((x) => out.push(`- ${one(x.text, 140)} | ${x.b || '?'} | ${x.bids ?? '?'}`));
  out.push('### Bad app reviews (app: text)');
  D.reviews.slice(0, 12).forEach((x) => out.push(`- ${x.app || '?'}: ${one(x.text, 200)}`));
  out.push('### Questions');
  D.questions.slice(0, 10).forEach((x) => out.push(`- ${one(x.text, 140)}`));
  out.push('### Google searches with a problem or a tool in them');
  out.push(D.suggest.map((x) => x.text).filter((t) => PROBLEM.test(t)).slice(0, 40).map((t) => one(t, 70)).join(' · '));
  out.push('');
}
out.splice(1, 0, `Cleaned: removed ${dropped.jobs} paid jobs that repeat in 3+ fields and ${dropped.reviews} reviews of games.`, '');
fs.mkdirSync(base, { recursive: true });
write();
