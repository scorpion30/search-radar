// Runs every day on Ashraf's PC (Windows Task Scheduler, "Search Radar daily ideas").
// For a few fields: collects what people write (Google suggestions, paid freelance jobs, bad app reviews, forum questions),
// lets the local AI (Ollama) find the problems, scores each one as a project, and saves data/ideas/latest.json,
// which the page shows in its first tab "🏆 أقوى المشاريع". Then commits and pushes.
// Since 2026-12-02 it only COLLECTS by default (all fields, saved to _data/<date>/, not pushed): Claude writes the weekly
// report from that data (tools/digest.mjs -> data/report/latest.json). --ai also runs the local AI ideas like before.
// Since 2026-12-02 (2): 3 report sets (general / fmt / revix) x 4 regions + new products (innovations), see ideas-fields.json.
// Usage: node tools/daily-ideas.mjs [--set=general|fmt|revix|innov] [--ai] [--no-push]
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const RUN_AI = args.includes('--ai');
const COUNT = Number(args.find((a) => /^\d+$/.test(a)) || (RUN_AI ? 8 : 99));
const PUSH = !args.includes('--no-push');
const OUT = path.join(ROOT, 'data', 'ideas', 'latest.json');
const LOGDIR = path.join(ROOT, '_logs');
fs.mkdirSync(LOGDIR, { recursive: true });
const logFile = path.join(LOGDIR, 'daily-ideas.log');
const log = (...a) => { const line = new Date().toISOString().slice(0, 19) + ' ' + a.join(' '); console.log(line); fs.appendFileSync(logFile, line + '\n'); };

// ---------- our Apps Script code, run here (Google suggestions, Mostaql, forum search) ----------
const curl = (u, h) => {
  try {
    const a = ['-s', '-L', '--max-time', '20', '-w', '\n%{http_code}', u];
    Object.entries(h || {}).forEach(([k, v]) => a.unshift('-H', `${k}: ${v}`));
    const out = execFileSync('curl', a, { maxBuffer: 64 << 20 }).toString();
    const i = out.lastIndexOf('\n');
    return { code: Number(out.slice(i + 1)), body: out.slice(0, i) };
  } catch { return { code: 0, body: '' }; }
};
const resp = (r) => ({ getResponseCode: () => r.code, getContentText: () => r.body });
const gas = {
  UrlFetchApp: { fetchAll: (reqs) => reqs.map((q) => resp(curl(q.url, q.headers))), fetch: (u) => resp(curl(u)) },
  CacheService: { getScriptCache: () => ({ get: () => null, put: () => {}, getAll: () => ({}) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'PASS' ? 'local' : null) }) },
  ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  console,
};
vm.createContext(gas);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'backend', 'Code.gs'), 'utf8'), gas);
const call = (action, q, gl, hl) => { try { const r = JSON.parse(gas.handle_({ action, q, gl, hl, key: 'local' }).s); return r.ok ? r : { items: [] }; } catch { return { items: [] }; } };

// ---------- the page's own code: direct sources + AI ----------
const page = { window: {}, fetch, AbortSignal, console, JSON, Map, Set, Math, String, Array, Number, Promise, Object, Date, URL, encodeURIComponent };
vm.createContext(page);
for (const f of ['direct.js', 'ai.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), page);
const { RadarDirect: DIRECT, RadarAI: AI } = page.window;

const settle = (p) => p.then((v) => v, () => null);
async function collect(q, gl, hl) {
  const [fl, flSrv, rv, qs] = await Promise.all([settle(DIRECT.freelancer(q)), Promise.resolve(call('freelance', q, gl, hl)), settle(DIRECT.reviews(q, gl || 'US')), settle(DIRECT.questions(q))]);
  const sg = call('suggest', q, gl, hl);
  const qsSrv = call('questions', q, gl, hl);
  const reviews = rv || call('reviews', q, gl, hl);
  const freelance = [...(fl ? fl.items : []), ...(flSrv.items || []).filter((x) => x.src === 'mostaql' || !fl)];
  const seen = new Set();
  const questions = [...(qs ? qs.items : []), ...(qsSrv.items || [])].filter((x) => !seen.has(x.u) && seen.add(x.u));
  return {
    suggest: (sg.items || []).map((x) => ({ text: x.t, u: 'https://www.google.com/search?q=' + encodeURIComponent(x.t) })),
    freelance: freelance.map((x) => ({ text: x.t + ' ' + (x.d || ''), u: x.u, b: x.max ? [x.min, x.max, x.cur].join(' ') : '', src: x.src || 'freelancer', bids: x.bids })),
    reviews: (reviews.items || []).map((x) => ({ text: x.t + '. ' + String(x.c).slice(0, 400), u: (reviews.apps || []).find((a) => a.name === x.app)?.u, app: x.app })),
    questions: questions.map((x) => ({ text: x.t, u: x.u })),
  };
}

const COUNTRY = { '': 'worldwide', SA: 'Saudi Arabia', AE: 'United Arab Emirates', EG: 'Egypt', US: 'United States', GB: 'United Kingdom' };
const keyOf = (f) => [f.q, f.gl, f.hl].join('|');

// Only Google searches + App Store reviews for one country (jobs and forum questions are the same everywhere).
async function collectLight(q, gl) {
  const sg = call('suggest', q, gl, 'en');
  const reviews = (await settle(DIRECT.reviews(q, gl))) || call('reviews', q, gl, 'en');
  return {
    suggest: (sg.items || []).map((x) => ({ text: x.t, u: 'https://www.google.com/search?q=' + encodeURIComponent(x.t) })),
    reviews: (reviews.items || []).map((x) => ({ text: x.t + '. ' + String(x.c).slice(0, 400), u: (reviews.apps || []).find((a) => a.name === x.app)?.u, app: x.app })),
  };
}

// New products worldwide: Show HN, Product Hunt, GitHub trending.
async function collectInnovations() {
  const A = 'Mozilla/5.0';
  const out = { hn: [], ph: [], gh: [] };
  try {
    const t = Math.floor(Date.now() / 1000) - 2 * 86400;
    JSON.parse(curl(`https://hn.algolia.com/api/v1/search?tags=show_hn&numericFilters=created_at_i>${t},points>5&hitsPerPage=80`).body).hits
      .forEach((h) => out.hn.push({ t: h.title, u: h.url || 'https://news.ycombinator.com/item?id=' + h.objectID, hn: 'https://news.ycombinator.com/item?id=' + h.objectID, pts: h.points, c: h.num_comments }));
  } catch { /* down */ }
  try {
    const x = curl('https://www.producthunt.com/feed', { 'User-Agent': A }).body;
    for (const m of x.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
      const e = m[1], g = (re) => (e.match(re) || [])[1] || '';
      const txt = g(/<content[^>]*>([\s\S]*?)<\/content>/).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      out.ph.push({ t: g(/<title>([\s\S]*?)<\/title>/).trim(), u: g(/<link[^>]*href="([^"]+)"/), d: txt.slice(0, 250), at: g(/<published>([^<]+)/) });
    }
  } catch { /* down */ }
  try {
    const x = curl('https://github.com/trending?since=daily', { 'User-Agent': A }).body;
    for (const art of x.split('<article class="Box-row">').slice(1)) {
      const repo = (art.match(/<h2 class="h3 lh-condensed">[\s\S]*?href="\/([^"]+)"/) || [])[1];
      if (!repo) continue;
      const d = ((art.match(/<p class="col-9[^"]*">([\s\S]*?)<\/p>/) || [])[1] || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
      const today = ((art.match(/([\d,]+) stars today/) || [])[1] || '').replace(/,/g, '');
      out.gh.push({ t: repo, u: 'https://github.com/' + repo, d, today: Number(today) || 0 });
    }
  } catch { /* down */ }
  return out;
}

async function collectOnly() {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'ideas-fields.json'), 'utf8'));
  const only = (args.find((a) => a.startsWith('--set=')) || '').slice(6);
  const day = new Date().toISOString().slice(0, 10);
  const base = path.join(ROOT, '_data'), dir = path.join(base, day);
  fs.mkdirSync(dir, { recursive: true });
  const fileName = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '-');
  const save = (name, meta, D) => {
    const n = Object.fromEntries(Object.entries(D).map(([k, v]) => [k, v.length]));
    fs.writeFileSync(path.join(dir, fileName(name) + '.json'), JSON.stringify({ ...meta, at: new Date().toISOString(), n, D }));
    return JSON.stringify(n);
  };
  const done = (name) => fs.existsSync(path.join(dir, fileName(name) + '.json')); // a re-run the same day continues
  if (!only || only === 'innov') {
    if (!done('_innov')) { const D = await collectInnovations(); log('innovations', save('_innov', { set: 'innov' }, D)); }
  }
  for (const [set, s] of Object.entries(cfg.sets)) {
    if (only && only !== set) continue;
    log('collect', day, set, s.en.length + s.ar.length, 'fields');
    const jobs = [
      ...s.en.map((q) => ({ q, gl: '', hl: 'en', region: 'world' })),
      ...s.ar.map((f) => ({ q: f.q, gl: f.gl, hl: 'ar', region: 'arab' })),
      ...['us', 'eu'].flatMap((r) => s.en.map((q) => ({ q, gl: cfg.regions[r].gl, hl: 'en', region: r, light: true }))),
    ];
    for (const f of jobs) {
      const name = [set, f.region, f.q, f.gl || 'world', f.hl].join('_');
      if (done(name)) continue;
      const t0 = Date.now();
      try {
        const D = f.light ? await collectLight(f.q, f.gl) : await collect(f.q, f.gl, f.hl);
        log('collected', set, f.region, f.q, f.gl || 'world', save(name, { set, region: f.region, q: f.q, gl: f.gl, hl: f.hl }, D), Math.round((Date.now() - t0) / 1000) + 's');
      } catch (e) { log('fail', set, f.q, String(e.message || e)); }
    }
  }
  // keep the last 30 days
  const old = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  for (const d of fs.readdirSync(base)) if (d < old) fs.rmSync(path.join(base, d), { recursive: true, force: true });
}

async function main() {
  if (!RUN_AI) return collectOnly();
  // Ollama starts with Windows; give it a little time after the PC wakes up.
  let model = null;
  for (let i = 0; i < 12 && !model; i++) {
    try { model = await AI.pickModel(); } catch { await new Promise((r) => setTimeout(r, 10000)); }
  }
  if (!model) { log('Ollama is not running, stopped.'); return; }

  const G = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'ideas-fields.json'), 'utf8')).sets.general;
  const fields = [...G.en.map((q) => ({ q, gl: '', hl: 'en' })), ...G.ar.map((f) => ({ ...f, hl: 'ar' }))];
  let state = { fields: {} };
  try { state = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* first run */ }
  const keep = new Set(fields.map(keyOf));
  Object.keys(state.fields).forEach((k) => { if (!keep.has(k)) delete state.fields[k]; });
  const todo = fields.slice().sort((a, b) => String(state.fields[keyOf(a)]?.at || '').localeCompare(String(state.fields[keyOf(b)]?.at || ''))).slice(0, COUNT);
  log('start', model, 'fields:', todo.map((f) => f.q).join(', '));

  for (const f of todo) {
    const t0 = Date.now();
    try {
      const D = await collect(f.q, f.gl, f.hl);
      const n = Object.fromEntries(Object.entries(D).map(([k, v]) => [k, v.length]));
      const P = await AI.problems({ field: f.q, country: COUNTRY[f.gl] || f.gl, D, model });
      if (process.env.DEBUG) fs.writeFileSync(path.join(LOGDIR, 'debug-' + f.hl + '.json'), JSON.stringify({ D, raw: P.raw }, null, 1));
      state.fields[keyOf(f)] = {
        q: f.q, gl: f.gl, hl: f.hl, at: new Date().toISOString(), model: P.model, read: P.read, total: P.total, n,
        problems: P.problems.map((p) => {
          const o = AI.opp(p, null);
          return {
            title: p.title, need: p.need, who: p.who, often: p.often, pay: p.pay, payWhy: p.payWhy, kw: p.kw, words: p.words, c: p.c,
            opp: { total: o.total, demand: o.demand, pain: o.pain, pay: o.pay, use: o.use, real: o.real },
            ex: p.ex.slice(0, 4).map((x) => ({ k: x.k, text: x.text.slice(0, 220), u: x.u || '' })),
          };
        }),
      };
      const best = state.fields[keyOf(f)].problems.reduce((m, p) => Math.max(m, p.opp.total), 0);
      log('ok', f.q, f.gl || 'world', JSON.stringify(n), 'problems', P.problems.length, 'best', best, Math.round((Date.now() - t0) / 1000) + 's');
    } catch (e) {
      log('fail', f.q, String(e.message || e));
    }
  }
  state.at = new Date().toISOString();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(state));
  log('saved', OUT);

  if (!PUSH) return;
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, stdio: 'pipe' }).toString();
  try {
    git('add', 'data/ideas');
    try { git('diff', '--cached', '--quiet'); log('nothing new to push'); return; } catch { /* there are changes */ }
    git('commit', '-m', 'Ideas ' + state.at.slice(0, 10));
    git('pull', '--rebase', '-q');
    git('push', '-q');
    log('pushed');
  } catch (e) { log('git failed:', String(e.stderr || e.message).slice(0, 300)); }
}

main().catch((e) => log('crash', String(e.stack || e)));
