// Turns the data the daily job collected (_data/<date>/*.json) into one short text file Claude reads to write
// the weekly report (data/report/latest.json). Usage: node tools/digest.mjs [days, default 7] → _data/digest.md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DAYS = Number(process.argv[2] || 7);
const base = path.join(ROOT, '_data');
const since = new Date(Date.now() - DAYS * 864e5).toISOString().slice(0, 10);
const days = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= since).sort() : [];

const by = new Map(); // field key → { meta, items per source (deduped), days }
for (const d of days) {
  for (const f of fs.readdirSync(path.join(base, d)).filter((x) => x.endsWith('.json'))) {
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(base, d, f), 'utf8')); } catch { continue; }
    const k = [j.q, j.gl, j.hl].join('|');
    const e = by.get(k) || { q: j.q, gl: j.gl || 'world', hl: j.hl, days: new Set(), D: { suggest: new Map(), freelance: new Map(), reviews: new Map(), questions: new Map() } };
    e.days.add(d);
    for (const [src, list] of Object.entries(j.D || {})) for (const x of list || []) {
      const key = String(x.text || '').toLowerCase().slice(0, 90);
      if (key && !e.D[src].has(key)) e.D[src].set(key, x);
    }
    by.set(k, e);
  }
}

const one = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const PROBLEM = /not working|without|free|alternative|how to|how do|can i|problem|error|fix|convert|template|automat|track|manage|best|cheap|software|app|tool|مشكل|ازاي|إزاي|كيف|طريق|بدون|مجان|برنامج|تطبيق|نموذج|افضل|أفضل|تحويل|حساب/i;
const out = [`# Search Radar digest — ${days[0] || '?'} → ${days[days.length - 1] || '?'} (${days.length} days, ${by.size} fields)`, ''];
for (const e of [...by.values()].sort((a, b) => a.q.localeCompare(b.q))) {
  const D = Object.fromEntries(Object.entries(e.D).map(([k, m]) => [k, [...m.values()]]));
  out.push(`## ${e.q} · ${e.gl} · ${e.hl} — searches ${D.suggest.length}, paid jobs ${D.freelance.length}, bad reviews ${D.reviews.length}, questions ${D.questions.length}`);
  out.push('### Paid jobs (title | budget | bids)');
  D.freelance.slice(0, 18).forEach((x) => out.push(`- ${one(x.text, 140)} | ${x.b || '?'} | ${x.bids ?? '?'}`));
  out.push('### Bad app reviews (app: text)');
  D.reviews.slice(0, 12).forEach((x) => out.push(`- ${x.app || '?'}: ${one(x.text, 200)}`));
  out.push('### Questions');
  D.questions.slice(0, 14).forEach((x) => out.push(`- ${one(x.text, 140)}`));
  out.push('### Google searches with a problem or a tool in them');
  out.push(D.suggest.map((x) => x.text).filter((t) => PROBLEM.test(t)).slice(0, 40).map((t) => one(t, 70)).join(' · '));
  out.push('');
}
const file = path.join(base, 'digest.md');
fs.mkdirSync(base, { recursive: true });
fs.writeFileSync(file, out.join('\n'));
console.log(file, out.length, 'lines,', Math.round(fs.statSync(file).size / 1024) + ' KB');
