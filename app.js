/* Search Radar page. Talks to the Apps Script API (backend/Code.gs); trending lists come from data/trends/latest.json
 * (refreshed daily by GitHub Actions) with the API as a fallback. */
(() => {
  'use strict';
  const DEFAULT_API = 'https://script.google.com/macros/s/AKfycbyCnBkRcDDEacfhfqEE1KKnFHkFFXRaTmgkp_YiOiTrU2fKCtFFm4Ml6KKCEZUtu4vf/exec';
  const $ = (id) => document.getElementById(id);
  const LS = {
    get: (k, d) => { try { const v = localStorage.getItem('radar-' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem('radar-' + k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const cfg = () => ({ api: LS.get('api', DEFAULT_API), pass: LS.get('pass', ''), model: LS.get('model', '') });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtN = (n) => Number(n || 0).toLocaleString('en-US');
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 3500); }

  async function api(action, params = {}) {
    const { api: url, pass } = cfg();
    if (!url || url.includes('PASTE')) throw new Error('حط رابط الـ API في الإعدادات ⚙');
    const qs = new URLSearchParams({ action, key: pass, ...params });
    const r = await fetch(url + '?' + qs.toString());
    const j = await r.json();
    if (!j.ok) throw new Error(j.error === 'wrong-password' ? 'الباسورد غلط، افتح الإعدادات ⚙' : (j.error || 'error'));
    return j;
  }

  // ---------- countries: all of them, several, or one ----------
  const names = new Intl.DisplayNames(['ar'], { type: 'region' });
  const nm = (c) => { try { return names.of(c); } catch { return c; } };
  const sorted = [...RADAR_COUNTRIES].sort((a, b) => nm(a).replace(/^ال/, '').localeCompare(nm(b).replace(/^ال/, ''), 'ar'));
  const TOP = ['AE', 'SA', 'EG', 'US', 'GB'];
  const MAX_EACH = 8; // more countries than this → one worldwide search instead of one per country
  // picked = 'ALL' or an array of country codes
  let picked = LS.get('gls', null) || [LS.get('gl', 'AE')];
  const isAll = () => picked === 'ALL';
  const pickedList = () => (isAll() ? RADAR_COUNTRIES : picked);
  const label = (p) => (p === 'ALL' ? '🌍 كل الدول' : p.length === 1 ? nm(p[0]) : p.length <= 3 ? p.map(nm).join('، ') : `${p.length} دول`);
  const glKey = (p) => (p === 'ALL' ? 'ALL' : p.join(','));
  const fromKey = (k) => (k === 'ALL' ? 'ALL' : String(k || 'AE').split(','));

  const pop = $('countryPop');
  function renderPicker() {
    const f = norm($('countrySearch').value.trim());
    const show = (c) => !f || norm(nm(c)).includes(f) || c.toLowerCase() === f;
    const box = (c) => `<label class="cbox"><input type="checkbox" value="${c}"${isAll() || picked.includes(c) ? ' checked' : ''}> ${esc(nm(c))}</label>`;
    $('countryList').innerHTML = (f ? '' : `<p class="grp">الأكثر استخداماً</p>${TOP.map(box).join('')}<p class="grp">كل الدول</p>`) + sorted.filter(show).map(box).join('');
    $('countryBtn').textContent = label(picked);
    $('countryAll').classList.toggle('on', isAll());
  }
  function setPicked(p, keepLang) {
    picked = Array.isArray(p) && p.length === RADAR_COUNTRIES.length ? 'ALL' : p;
    if (Array.isArray(picked) && !picked.length) picked = ['AE'];
    LS.set('gls', picked);
    if (!keepLang) { $('lang').value = !isAll() && picked.every((c) => RADAR_AR.has(c)) ? 'ar' : 'en'; LS.set('hl', $('lang').value); }
    renderPicker();
    loadTrends();
  }
  $('countryBtn').addEventListener('click', (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; if (!pop.hidden) { renderPicker(); $('countrySearch').focus(); } });
  document.addEventListener('click', (e) => { if (!pop.hidden && !pop.contains(e.target) && e.target !== $('countryBtn')) pop.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') pop.hidden = true; });
  $('countrySearch').addEventListener('input', renderPicker);
  $('countryAll').addEventListener('click', () => setPicked(isAll() ? ['AE'] : 'ALL'));
  $('countryArab').addEventListener('click', () => setPicked([...RADAR_AR]));
  $('countryClear').addEventListener('click', () => { picked = []; LS.set('gls', ['AE']); renderPicker(); });
  $('countryList').addEventListener('change', (e) => {
    const c = e.target.value;
    if (!c) return;
    let list = isAll() ? [...RADAR_COUNTRIES] : [...picked];
    list = e.target.checked ? [...new Set(list.concat(c))] : list.filter((x) => x !== c);
    setPicked(list);
  });
  $('lang').value = LS.get('hl', !isAll() && picked.every((c) => RADAR_AR.has(c)) ? 'ar' : 'en');
  $('lang').addEventListener('change', () => LS.set('hl', $('lang').value));

  // ---------- tabs ----------
  function showTab(t) {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('.tab').forEach((s) => { s.hidden = s.id !== 'tab-' + t; });
    if (t === 'site' && !$('missBody').children.length) loadMisses();
    if (t === 'history') renderHistory();
  }
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  // ---------- trending now (one country, several, or all combined) ----------
  let trendFile = null;
  const trafficN = (s) => { const m = String(s || '').replace(/,/g, '').match(/([\d.]+)\s*([KM]?)/i); return m ? Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1) : 0; };
  const fmtTraffic = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M+' : n >= 1e3 ? Math.round(n / 1e3) + 'K+' : n ? n + '+' : '');
  async function loadTrends() {
    const list = pickedList();
    $('trendTitle').textContent = 'الرايج دلوقتي في ' + label(picked);
    $('trendList').innerHTML = '<li class="muted">بيحمّل…</li>';
    try {
      if (!trendFile) trendFile = await fetch('data/trends/latest.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null));
    } catch { trendFile = null; }
    const geos = { ...(trendFile?.geos || {}) };
    let updated = trendFile?.updated || '';
    // A single country missing from the daily file: ask the API live.
    if (list.length === 1 && !geos[list[0]]) {
      try { geos[list[0]] = (await api('trends', { gl: list[0] })).items; updated = new Date().toISOString(); } catch (e) { $('trendList').innerHTML = `<li class="muted">${esc(e.message)}</li>`; return; }
    }
    $('trendUpdated').textContent = updated ? 'آخر تحديث: ' + new Date(updated).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    // Merge the same topic across countries: how many countries, total searches.
    const by = new Map();
    for (const g of list) {
      for (const it of geos[g] || []) {
        const k = norm(it.t);
        const e = by.get(k) || { t: it.t, n: 0, geos: [], news: it.news || [] };
        e.n += trafficN(it.traffic);
        e.geos.push(g);
        by.set(k, e);
      }
    }
    const bySearch = $('trendSort').value !== 'geos';
    $('trendHelp').innerHTML = bySearch
      ? '<b>الأكتر بحثًا</b> = الموضوع اللي اتعمل عليه بحث أكتر (الرقم الأخضر)، حتى لو في دولة واحدة بس.'
      : '<b>الموجود في دول أكتر</b> = الموضوع اللي رايج في عدد دول أكبر في نفس الوقت (مكتوب جنبه "X دول")، حتى لو البحث عليه أقل. ده بيوريك الاهتمام المنتشر، مش اهتمام بلد واحدة.';
    const items = [...by.values()].sort((a, b) => (bySearch ? b.n - a.n || b.geos.length - a.geos.length : b.geos.length - a.geos.length || b.n - a.n)).slice(0, 150);
    if (!items.length) { $('trendList').innerHTML = '<li class="muted">مافيش بيانات للدول دي النهارده.</li>'; return; }
    const many = list.length > 1;
    $('trendList').innerHTML = items.map((it) => `<li><button type="button" class="trend" data-q="${esc(it.t)}"><b>${esc(it.t)}${isForeign(it.t) ? `<small class="ar" data-src="${esc(it.t)}">${esc(TR[it.t] || '')}</small>` : ''}</b><span class="traffic" dir="ltr">${fmtTraffic(it.n)}</span></button>
      ${many ? `<span class="where">${it.geos.length > 1 ? `<b>${it.geos.length} دول:</b> ` : ''}${esc(it.geos.slice(0, 6).map(nm).join('، '))}${it.geos.length > 6 ? '…' : ''}</span>` : ''}
      ${(it.news || []).slice(0, 1).map((n) => `<a class="news" href="${esc(n.u)}" target="_blank" rel="noopener">${esc(n.t)}</a>`).join('')}</li>`).join('');
    translateShown();
  }
  try { $('trendSort').value = LS.get('tsort', 'n') || 'n'; } catch { /* default */ }
  $('trendSort').addEventListener('change', () => { LS.set('tsort', $('trendSort').value); loadTrends(); });
  // Foreign words get their Arabic meaning under them (free Google translation through our Apps Script, kept in this browser).
  const isForeign = (t) => !/[\u0600-\u06FF]/.test(t) && /\p{L}/u.test(t);
  const TR = LS.get('tr', {}) || {};
  async function translateShown() {
    const els = [...document.querySelectorAll('#trendList .ar')];
    const need = [...new Set(els.filter((e) => !TR[e.dataset.src]).map((e) => e.dataset.src))];
    const fill = () => els.forEach((e) => { e.textContent = TR[e.dataset.src] || ''; });
    fill();
    const parts = [];
    for (let i = 0; i < need.length; i += 15) parts.push(need.slice(i, i + 15));
    await Promise.all(parts.map(async (part) => {
      try {
        const r = await api('translate', { q: JSON.stringify(part), to: 'ar' });
        part.forEach((t, k) => { if (r.items[k] && r.items[k] !== t) TR[t] = r.items[k]; });
        fill();
      } catch { /* this batch stays without Arabic */ }
    }));
    const keys = Object.keys(TR);
    if (keys.length > 3000) keys.slice(0, keys.length - 3000).forEach((k) => delete TR[k]);
    LS.set('tr', TR);
    els.forEach((e) => { e.textContent = TR[e.dataset.src] || ''; });
  }
  $('trendList').addEventListener('click', (e) => { const b = e.target.closest('.trend'); if (b) { $('field').value = b.dataset.q; run(); } });

  // ---------- text analysis: group everything into themes ----------
  // Common words that say nothing about the problem (English and Arabic, already normalised like norm()).
  const STOP = new Set("the a an and or of to in on for with is are was were be been being it its this that these those i you he she we they me him her us them my your his our their mine yours can could will would shall should may might must do does did done doing have has had having get gets got getting go goes went going make makes made how what why when where which who whom whose not no yes from at by as about above after again against all also am any because before below between both but down during each few further here there into more most much many off once only other out over own same so some such than then too under until up very just like really even still well back now one two first new way use used using need needs want wants know think see look time thing things lot lots if else ever every never always often maybe pretty quite actually already though although however while since without within through im ive id dont doesnt didnt cant couldnt wont wouldnt isnt arent wasnt werent havent hasnt hadnt shouldnt thats theres whats youre theyre lets don doesn didn isn aren wasn weren haven hasn hadn won wouldn couldn shouldn ll ve re best free online app apps near vs please thanks thank help good great bad nice love hate ok okay star stars review update updated version في من علي عن الي او و ما ماذا كيف ازاي هل لا لم لن مش مو انا انت انتي هو هي هم احنا نحن ده دي دا دول اللي الذي التي الذين مع كل بس عشان علشان لو يا ايه اي عند عندي عندك كان كانت يكون تكون تم فيه فيها بيه ليه لي له لها لهم ممكن حد حاجه شي شيء جدا اكثر افضل طريقه برنامج تطبيق مجانا مجاني هذا هذه ذلك تلك هناك هنا ثم لكن بعد قبل حتي اذا لما كده كدا برضو بردو طيب يعني والله الله شكرا ارجو يمكن قد لقد جميع بعض غير مافي مفيش انه انها عليه عليها منه منها اني انو ال وال بال لل التطبيق البرنامج مطلوب طريقه بدون عايز عاوز محتاج let looking option someone anyone something anything".split(' '));
  const norm = (s) => String(s || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
  const tokens = (s, fieldWords) => norm(s).replace(/['’]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/)
    .map((w) => (/^[a-z]{4,}s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w))
    .filter((w) => (/^[a-z]+$/.test(w) ? w.length > 2 : w.length > 1) && !STOP.has(w) && !fieldWords.has(w) && !/^\d+$/.test(w));

  function themes(D, field) {
    const fieldWords = new Set(tokens(field, new Set()));
    const SRC = { s: D.suggest, f: D.freelance, r: D.reviews, q: D.questions };
    const count = {}; // phrase -> {s,f,r,q, ex:[]}
    for (const [k, list] of Object.entries(SRC)) {
      for (const it of list) {
        const w = tokens(it.text, fieldWords);
        const seen = new Set();
        for (let i = 0; i < w.length; i++) {
          seen.add(w[i]);
          if (i + 1 < w.length) seen.add(w[i] + ' ' + w[i + 1]);
        }
        for (const p of seen) {
          const c = count[p] || (count[p] = { s: 0, f: 0, r: 0, q: 0, ex: [] });
          c[k]++;
          if (c.ex.length < 4) c.ex.push({ k, t: it.text.slice(0, 160), u: it.u });
        }
      }
    }
    let rows = Object.entries(count).map(([p, c]) => ({ p, ...c, total: c.s + c.f + c.r + c.q, score: Math.round(c.s * 1 + c.f * 3 + c.r * 2 + c.q * 1.5) }))
      .filter((r) => r.total >= 2);
    // A two-word phrase beats its single words when it explains most of them.
    const bi = rows.filter((r) => r.p.includes(' ')).sort((a, b) => b.score - a.score);
    const keepBi = bi.filter((r) => r.total >= 3).slice(0, 25);
    const covered = new Set();
    keepBi.forEach((r) => r.p.split(' ').forEach((w) => covered.add(w)));
    const uni = rows.filter((r) => !r.p.includes(' ') && !covered.has(r.p));
    rows = keepBi.concat(uni).sort((a, b) => b.score - a.score).slice(0, 40);
    return rows;
  }

  // ---------- run a field search ----------
  let LAST = null;
  // Sources that change by country run once per picked country (or once worldwide); the others run once.
  const PER_COUNTRY = new Set(['suggest', 'reviews', 'youtube']);
  // Freelancer, forums and App Store answer the browser directly (the visitor's own connection is not blocked like
  // Google's shared servers). Mostaql, Google and YouTube still go through our Apps Script.
  const D_ = () => window.RadarDirect;
  async function source(k, q, g, hl) {
    if (k === 'freelance') {
      const [a, b] = await Promise.allSettled([D_().freelancer(q), api('freelance', { q, gl: g, hl })]);
      const fl = a.status === 'fulfilled' ? a.value : null, srv = b.status === 'fulfilled' ? b.value : null;
      if (!fl && !srv) throw new Error(b.reason?.message || a.reason?.message || 'الفريلانس ماردّش');
      const most = (srv?.items || []).filter((x) => x.src === 'mostaql');
      const items = [...(fl ? fl.items : (srv.items || []).filter((x) => x.src !== 'mostaql')), ...most];
      return { items, totals: { freelancer: fl ? fl.total : srv?.totals?.freelancer || 0, mostaql: srv?.totals?.mostaql || most.length } };
    }
    if (k === 'questions') {
      const [a, b] = await Promise.allSettled([D_().questions(q), api('questions', { q, gl: g, hl })]);
      const items = [], seen = new Set();
      [a, b].forEach((x) => x.status === 'fulfilled' && (x.value.items || []).forEach((it) => { if (!seen.has(it.u)) { seen.add(it.u); items.push(it); } }));
      if (!items.length && a.status === 'rejected' && b.status === 'rejected') throw new Error(a.reason?.message || 'المنتديات ماردّتش');
      return { items };
    }
    if (k === 'reviews') { try { return await D_().reviews(q, g); } catch { return api('reviews', { q, gl: g, hl }); } }
    return api(k, { q, gl: g, hl });
  }

  async function run() {
    const q = $('field').value.trim();
    if (!q) { $('field').focus(); return; }
    const hl = $('lang').value;
    const each = !isAll() && picked.length <= MAX_EACH ? picked : null; // null = worldwide
    const want = new Set([...document.querySelectorAll('#sources input:checked')].map((i) => i.value));
    showTab('field');
    pop.hidden = true;
    $('fieldEmpty').hidden = true;
    $('fieldOut').hidden = false;
    $('aiOut').hidden = true;
    $('probList').innerHTML = '';
    $('probStatus').hidden = true;
    $('themeBody').innerHTML = '';
    $('lists').innerHTML = '';
    $('byCountry').hidden = true;
    $('scopeNote').textContent = each ? (each.length > 1 ? `بحث في ${each.length} دول: ${each.map(nm).join('، ')}` : '') :
      (isAll() ? 'بحث على مستوى العالم (كل الدول مع بعض).' : `اخترت ${picked.length} دولة، فالبحث اتعمل على مستوى العالم مرة واحدة. اختار ${MAX_EACH} دول أو أقل عشان تشوف كل دولة لوحدها.`);
    try { await api('ping'); } catch (e) {
      $('fieldOut').hidden = true;
      $('fieldEmpty').hidden = false;
      $('fieldEmpty').innerHTML = esc(e.message);
      if (/الباسورد|password/i.test(e.message)) openSettings(true);
      return;
    }
    const steps = [['suggest', 'البحث في جوجل'], ['freelance', 'الفريلانس'], ['reviews', 'تقييمات التطبيقات'], ['questions', 'المنتديات'], ['youtube', 'تعليقات يوتيوب']].filter(([k]) => want.has(k));
    $('cards').innerHTML = steps.map(([k, n]) => `<div class="card loading" id="card-${k}"><small>${n}</small><b>…</b></div>`).join('');
    $('runBtn').disabled = true;
    const R = {};
    const per = {}; // per-country counts: { AE: { suggest: n, reviews: n, youtube: n } }
    await Promise.all(steps.map(async ([k]) => {
      try {
        if (PER_COUNTRY.has(k) && each) {
          const parts = await Promise.all(each.map((g) => source(k, q, g, hl).then((r) => ({ g, r })).catch((e) => ({ g, r: { items: [], error: e.message } }))));
          const seen = new Set();
          R[k] = { items: [], apps: [] };
          for (const { g, r } of parts) {
            (per[g] = per[g] || {})[k] = (r.items || []).length;
            for (const it of r.items || []) {
              const key = k === 'suggest' ? norm(it.t) : JSON.stringify([it.t, it.c || '', it.u || '']);
              if (seen.has(key)) continue;
              seen.add(key);
              R[k].items.push({ ...it, gl: g });
            }
            if (r.apps) R[k].apps.push(...r.apps.map((a) => ({ ...a, gl: g })));
            if (r.error && parts.every((p) => p.r.error)) R[k].error = r.error;
          }
        } else {
          R[k] = await source(k, q, each ? each[0] : '', hl);
        }
      } catch (e) { R[k] = { error: e.message }; }
      paintCard(k, R[k]);
    }));
    let bing = [];
    try {
      const p = await api('ping');
      if (p.bing) bing = (await Promise.all((each || ['US']).map((g) => api('bing', { q, gl: g, hl }).then((r) => r.items.map((x) => ({ ...x, gl: g }))).catch(() => [])))).flat();
    } catch { /* optional */ }
    $('runBtn').disabled = false;

    const groups = $('groupsText').value.split(/\n{1,}/).map((s) => s.trim()).filter((s) => s.length > 8);
    const D = {
      suggest: (R.suggest?.items || []).map((x) => ({ text: x.t, u: 'https://www.google.com/search?q=' + encodeURIComponent(x.t) })),
      freelance: (R.freelance?.items || []).map((x) => ({ text: x.t + ' ' + (x.d || ''), u: x.u })),
      reviews: (R.reviews?.items || []).map((x) => ({ text: x.t + '. ' + String(x.c).slice(0, 220), u: (R.reviews.apps || []).find((a) => a.name === x.app)?.u })),
      questions: [...(R.questions?.items || []).map((x) => ({ text: x.t, u: x.u })), ...(R.youtube?.items || []).map((x) => ({ text: x.t, u: x.u })), ...groups.map((t) => ({ text: t }))],
    };
    const T = themes(D, q);
    const gl = each ? glKey(each) : 'ALL';
    LAST = { q, gl, hl, R, D, T, P: null, bing, per, at: new Date().toISOString() };
    renderThemes(T);
    renderByCountry(per, each);
    renderLists(R, bing, groups);
    saveHistory();
    runProblems();
    api('log', { q, gl, hl, s: D.suggest.length, f: D.freelance.length, r: D.reviews.length, qs: D.questions.length, top: T.slice(0, 10).map((t) => t.p).join(' | ') }).catch(() => {});
  }
  // Same field, country by country: where do people search and complain the most?
  function renderByCountry(per, each) {
    if (!each || each.length < 2) return;
    const rows = each.map((g) => ({ g, ...(per[g] || {}) })).map((r) => ({ ...r, total: (r.suggest || 0) + (r.reviews || 0) * 2 + (r.youtube || 0) }))
      .sort((a, b) => b.total - a.total);
    const max = rows[0].total || 1;
    $('byCountryBody').innerHTML = rows.map((r) => `<tr><td><b>${esc(nm(r.g))}</b></td><td>${r.suggest ?? '-'}</td><td class="bad">${r.reviews ?? '-'}</td><td>${r.youtube ?? '-'}</td>
      <td><span class="bar"><i style="width:${Math.round(r.total / max * 100)}%"></i></span></td></tr>`).join('');
    $('byCountry').hidden = false;
  }
  function paintCard(k, r) {
    const el = $('card-' + k);
    if (!el) return;
    el.classList.remove('loading');
    if (r.error) { el.classList.add('bad'); el.querySelector('b').textContent = '!'; el.title = r.error; return; }
    const n = k === 'freelance' ? (r.totals?.freelancer || 0) + (r.totals?.mostaql || 0) : (r.items || []).length;
    el.querySelector('b').textContent = fmtN(n);
    const sub = { suggest: 'جملة بيكتبوها', freelance: 'مشروع مدفوع', reviews: 'تقييم سيء', questions: 'سؤال', youtube: 'سؤال أو شكوى' }[k];
    el.insertAdjacentHTML('beforeend', `<span>${sub}</span>`);
  }
  $('runBtn').addEventListener('click', run);
  $('field').addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });

  function renderThemes(T) {
    const by = $('probSort').value;
    T = T.filter((t) => !$('paidOnly').checked || t.f > 0).sort((a, b) => (b[by] || 0) - (a[by] || 0) || b.score - a.score);
    if (!T.length) { $('themeBody').innerHTML = '<tr><td colspan="6" class="muted">مافيش مواضيع متكررة كفاية. جرّب كلمة أوسع أو لغة تانية.</td></tr>'; return; }
    const max = T[0].score || 1;
    $('themeBody').innerHTML = T.map((t, i) => `<tr data-i="${i}"><td><button type="button" class="link th">${esc(t.p)}</button></td>
      <td>${t.s || ''}</td><td class="pay">${t.f || ''}</td><td class="bad">${t.r || ''}</td><td>${t.q || ''}</td>
      <td><span class="bar"><i style="width:${Math.round(t.score / max * 100)}%"></i></span><b>${t.score}</b></td></tr>
      <tr class="ex" hidden><td colspan="6">${t.ex.map((x) => `<div><span class="tag t-${x.k}">${{ s: 'بحث', f: 'فريلانس', r: 'شكوى', q: 'سؤال' }[x.k]}</span> ${x.u ? `<a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a>` : esc(x.t)}</div>`).join('')}</td></tr>`).join('');
  }
  $('themeBody').addEventListener('click', (e) => {
    const b = e.target.closest('.th');
    if (!b) return;
    const ex = b.closest('tr').nextElementSibling;
    ex.hidden = !ex.hidden;
  });

  function block(title, html, open) { return `<details class="panel list"${open ? ' open' : ''}><summary>${title}</summary>${html}</details>`; }
  function renderLists(R, bing, groups) {
    const out = [];
    if (bing.length) out.push(block(`📊 عدد البحث الحقيقي (Bing، آخر 3 شهور) — ${bing.length}`, `<table class="themes"><thead><tr><th>الكلمة</th><th>مرات الظهور</th></tr></thead><tbody>${bing.sort((a, b) => b.n - a.n).map((k) => `<tr><td>${esc(k.t)}</td><td>${fmtN(k.n)}</td></tr>`).join('')}</tbody></table>`, true));
    if (R.suggest?.items) out.push(block(`🔎 بيكتبوا إيه في جوجل — ${R.suggest.items.length}`, `<div class="chips">${R.suggest.items.map((x) => `<a class="chip" href="https://www.google.com/search?q=${encodeURIComponent(x.t)}" target="_blank" rel="noopener">${esc(x.t)}</a>`).join('')}</div>`));
    if (R.freelance?.items) {
      const t = R.freelance.totals || {};
      out.push(block(`💰 مشاريع بيدفعوا فيها — Freelancer ${fmtN(t.freelancer)} · مستقل ${fmtN(t.mostaql)}`, `<ul class="items">${R.freelance.items.map((x) => `<li><span class="tag">${x.src === 'mostaql' ? 'مستقل' : 'Freelancer'}</span> <a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a>${x.max ? ` <span class="muted" dir="ltr">${fmtN(x.min)}–${fmtN(x.max)} ${esc(x.cur)}${x.bids ? ' · ' + x.bids + ' bids' : ''}</span>` : ''}</li>`).join('')}</ul>`));
    }
    if (R.reviews?.items) out.push(block(`😠 شكاوى من التطبيقات — ${R.reviews.items.length}`, `<p class="muted small">التطبيقات: ${(R.reviews.apps || []).map((a) => `<a href="${esc(a.u)}" target="_blank" rel="noopener">${esc(a.name)}</a> (${a.rating ? a.rating.toFixed(1) : '-'}★, ${fmtN(a.count)}${a.gl ? ', ' + esc(nm(a.gl)) : ''})`).join(' · ')}</p><ul class="items">${R.reviews.items.map((x) => `<li><span class="tag bad">${x.r}★</span> <b>${esc(x.app)}</b>: ${esc(x.t)} — <span class="muted">${esc(x.c)}</span></li>`).join('')}</ul>`));
    if (R.questions?.items) out.push(block(`❓ أسئلة في المنتديات — ${R.questions.items.length}`, `<ul class="items">${R.questions.items.map((x) => `<li><span class="tag">${esc(x.src.split(':').pop())}</span> <a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a> <span class="muted">${x.n ? fmtN(x.n) + ' مشاهدة/تعليق' : ''}</span></li>`).join('')}</ul>`));
    if (R.youtube?.items) out.push(block(`▶ تعليقات يوتيوب (أسئلة وشكاوى) — ${R.youtube.items.length}`, `<ul class="items">${R.youtube.items.map((x) => `<li><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a> <span class="muted">— ${esc(x.video)}${x.likes ? ' · 👍 ' + x.likes : ''}</span></li>`).join('')}</ul>`));
    if (groups.length) out.push(block(`💬 من الجروبات — ${groups.length}`, `<ul class="items">${groups.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`));
    const errs = Object.entries(R).filter(([, v]) => v.error).map(([k, v]) => `${k}: ${esc(v.error)}`);
    if (errs.length) out.push(`<p class="muted small">مصادر ماردّتش: ${errs.join(' · ')}</p>`);
    $('lists').innerHTML = out.join('');
  }

  // ---------- the problem list (your AI on this computer) ----------
  const KIND = { s: 'بحث', f: 'مشروع مدفوع', r: 'شكوى', q: 'سؤال' };
  function countsLine(c) {
    const parts = [];
    if (c.f) parts.push('<b class="pay">' + c.f + ' ' + (c.f === 1 ? 'مشروع مدفوع' : 'مشاريع مدفوعة') + '</b>');
    if (c.r) parts.push('<b class="bad">' + c.r + ' ' + (c.r === 1 ? 'شكوى' : 'شكاوى') + '</b>');
    if (c.q) parts.push('<b>' + c.q + ' ' + (c.q === 1 ? 'سؤال' : 'أسئلة') + '</b>');
    if (c.s) parts.push('<b>' + c.s + ' بحث</b>');
    return parts.join(' + ');
  }
  const exLi = (x) => '<li><span class="tag t-' + x.k + '">' + KIND[x.k] + '</span> ' + (x.u ? '<a href="' + esc(x.u) + '" target="_blank" rel="noopener">' + esc(x.text.slice(0, 220)) + '</a>' : esc(x.text.slice(0, 220))) + '</li>';
  function kpLine(p) {
    const v = window.RadarKP && window.RadarKP.volumeFor(p.words.concat(p.kw || []));
    if (!v) return '';
    if (!v.n) return '<p class="kpv muted small">🔢 مالقيتش الكلمات دي في ملف Keyword Planner.</p>';
    return '<p class="kpv">🔢 حوالي <b dir="ltr">' + v.text + '</b> بحث في الشهر على جوجل <span class="muted small">(' + v.n + ' كلمة: ' + esc(v.top.join('، ')) + ')</span></p>';
  }
  document.addEventListener('radar-kp', () => { if (LAST && LAST.P) renderProblems(LAST.P); });

  // Is this a real project? Five signs, 100 points:
  // demand (Google searches) 30 · pain (complaints, questions) 20 · pay (paid jobs, ad prices, AI) 30 · how often 15 · easy competition 5.
  const OFTEN = { daily: ['يوميًا', 15], weekly: ['كل أسبوع', 10], monthly: ['كل شهر', 5], rare: ['نادرًا', 0] };
  const PAY = { yes: 'أيوه', maybe: 'ممكن', no: 'غالبًا لأ (عايزينها ببلاش)' };
  function opp(p) {
    const v = window.RadarKP && window.RadarKP.volumeFor(p.words.concat(p.kw || []));
    const kp = v && v.n ? v : null;
    const mid = kp ? Math.sqrt(Math.max(1, kp.lo) * Math.max(1, kp.hi)) : 0;
    const demand = kp ? Math.max(0, Math.min(30, Math.round((Math.log10(mid) - 1) * 6))) : Math.min(15, Math.round(p.c.s * 1.5));
    const pain = Math.min(20, p.c.r * 2 + p.c.q);
    const bid = kp && kp.bid != null ? kp.bid : 0;
    const pay = Math.min(15, p.c.f * 5) + Math.min(10, Math.round(bid * 3)) + ({ yes: 5, maybe: 2 }[p.pay] || 0);
    const use = (OFTEN[p.often] || [0, 0])[1];
    const comp = kp ? Math.round(kp.low * 5) : 0;
    const total = demand + pain + pay + use + comp;
    const real = total >= 55 && (p.c.f > 0 || bid >= 1 || p.pay === 'yes') && (p.often === 'daily' || p.often === 'weekly');
    return { total, demand, pain, pay, use, comp, kp, bid, real };
  }
  function oppBox(p) {
    const o = opp(p);
    const often = OFTEN[p.often];
    return '<div class="opp' + (o.real ? ' real' : '') + '">' +
      '<div class="opp-head"><b>🚀 فرصة مشروع: <span dir="ltr">' + o.total + '/100</span></b>' + (o.real ? ' <span class="real-tag">✅ مشروع حقيقي يستاهل</span>' : '') + '</div>' +
      '<div class="meter"><i style="width:' + o.total + '%"></i></div>' +
      '<div class="chips">' +
      '<span title="عدد البحث على جوجل">🔎 طلب <b>' + o.demand + '</b>/30</span>' +
      '<span title="شكاوى وأسئلة">😣 ألم <b>' + o.pain + '</b>/20</span>' +
      '<span title="مشاريع مدفوعة + سعر الإعلان + رأي الذكاء الاصطناعي">💰 دفع <b>' + o.pay + '</b>/30</span>' +
      '<span title="الشخص بيقابل المشكلة كل قد إيه">🔁 استخدام <b>' + o.use + '</b>/15</span>' +
      '<span title="منافسة قليلة في إعلانات جوجل">🥊 منافسة سهلة <b>' + o.comp + '</b>/5</span></div>' +
      (p.who ? '<p>👥 <b>مين:</b> ' + esc(p.who) + '</p>' : '') +
      (often ? '<p>🔁 <b>بيقابلها:</b> ' + often[0] + '</p>' : '') +
      (p.pay ? '<p>💰 <b>هيدفعوا؟</b> ' + (PAY[p.pay] || '') + (p.payWhy ? ' — ' + esc(p.payWhy) : '') + (o.bid ? ' · المعلنين بيدفعوا لحد <b dir="ltr">$' + o.bid + '</b> في الضغطة' : '') + '</p>' : '') +
      (o.kp ? '' : '<p class="muted small">الطلب محسوب من اقتراحات جوجل بس. دوس «🔢 هات أرقام جوجل» فوق عشان الرقم يبقى أدق.</p>') +
      '</div>';
  }
  function renderProblems(P) {
    if (!P.problems.length) { $('probList').innerHTML = '<p class="muted">الذكاء الاصطناعي مالقاش مشاكل واضحة في الكلام ده. جرّب "حلّل تاني"، أو مجال أوسع، أو لغة تانية.</p>'; return; }
    const by = $('probSort').value;
    const val = (p) => (by === 'opp' ? opp(p).total : by === 'score' ? p.score : p.c[by]);
    const paid = $('paidOnly').checked;
    const list = P.problems.filter((p) => !paid || p.c.f > 0).sort((a, b) => val(b) - val(a) || b.score - a.score);
    if (!list.length) { $('probList').innerHTML = '<p class="muted">مافيش مشكلة هنا عليها مشاريع مدفوعة. شيل علامة 💰 عشان تشوف الباقي، أو شوف قايمة «مشاريع بيدفعوا فيها» تحت.</p>'; return; }
    $('probList').innerHTML = list.map((p, i) => '<article class="prob v-' + p.v + '">' +
      '<div class="prob-top"><span class="num">' + (i + 1) + '</span><span class="badge b-' + p.v + '">' + p.vText + '</span></div>' +
      '<h3>' + esc(p.title) + ': <span class="counts">' + countsLine(p.c) + '</span></h3>' +
      (p.need ? '<p class="need">💡 الحل اللي محتاجينه: ' + esc(p.need) + '</p>' : '') +
      kpLine(p) +
      oppBox(p) +
      '<ul class="items ex3">' + p.ex.slice(0, 3).map(exLi).join('') + '</ul>' +
      (p.ex.length > 3 ? '<details class="more"><summary>كل الأمثلة (' + p.ex.length + ')</summary><ul class="items">' + p.ex.slice(3).map(exLi).join('') + '</ul></details>' : '') +
      '<p class="muted small">الكلمات اللي اتعدّت: <span dir="auto">' + esc(p.words.join('، ')) + '</span></p>' +
      '</article>').join('');
  }
  async function runProblems() {
    if (!LAST) return;
    const st = $('probStatus');
    st.hidden = false; st.className = 'prob-status';
    st.textContent = 'بنجهّز الكلام للذكاء الاصطناعي…';
    $('probList').innerHTML = '';
    $('probAgain').disabled = true;
    const t0 = Date.now();
    try {
      if (!window.RadarAI) throw new Error('no-ai');
      const P = await window.RadarAI.problems({ field: LAST.q, country: label(fromKey(LAST.gl)), D: LAST.D, model: cfg().model, onStatus: (t) => { st.textContent = t + ' (ممكن ياخد دقيقة أو اتنين)'; } });
      LAST.P = P;
      st.textContent = 'خلص في ' + Math.round((Date.now() - t0) / 1000) + ' ثانية · قرا ' + P.read + ' جملة وعدّ في ' + P.total + ' (' + P.model + ')';
      st.classList.add('done');
      renderProblems(P);
    } catch (e) {
      const m = String(e.message || e);
      st.classList.add('bad');
      st.innerHTML = m === 'few-items' ? 'الكلام اللي اتجمع قليل أوي عشان يتحلل. جرّب مجال أوسع أو لغة تانية.'
        : /no-model/.test(m) ? 'Ollama شغال بس مفيهوش موديل. نزّل واحد: <code dir="ltr">ollama pull qwen3:30b-a3b</code>'
        : /fetch|network|Failed|abort|timeout|no-ai/i.test(m) ? 'المشاكل بتطلع من الذكاء الاصطناعي اللي على جهازك (Ollama)، ومقدرتش أوصل له. افتح الصفحة من الكمبيوتر وخلي Ollama شغال (ومتظبط فيه <code dir="ltr">OLLAMA_ORIGINS=https://scorpion30.github.io</code>)، وبعدين دوس "حلّل تاني". لحد كده شوف «كلمات متكررة» تحت.'
        : 'التحليل وقف: ' + esc(m) + ' — دوس "حلّل تاني".';
      $('themesBox').open = true;
    } finally { $('probAgain').disabled = false; }
  }
  $('probAgain').addEventListener('click', runProblems);
  $('kpSeeds').addEventListener('click', async () => {
    const box = $('seedOut');
    box.hidden = false;
    if (!LAST || !LAST.P?.problems.length) { box.textContent = 'استنى لما قايمة المشاكل تخلص الأول.'; return; }
    const field = LAST.q.trim(), seeds = [field];
    const ps = LAST.P.problems.slice().sort((a, b) => b.score - a.score);
    // Keyword Planner takes up to 10: the searches the AI wrote for each problem, best problems first.
    for (let round = 0; round < 3 && seeds.length < 10; round++) {
      for (const p of ps) {
        const k = (p.kw || [])[round] || (round === 0 && p.words.find((w) => w.includes(' ')));
        if (k && seeds.length < 10 && !seeds.includes(k)) seeds.push(k);
      }
    }
    const text = seeds.join(', ');
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch { /* show it to copy by hand */ }
    window.open('https://ads.google.com/aw/keywordplanner/home', '_blank', 'noopener');
    box.innerHTML = '<b>' + (copied ? '✅ اتنسخت الكلمات دي:' : 'انسخ الكلمات دي:') + '</b> <code dir="auto">' + esc(text) + '</code>' +
      '<ol class="steps small"><li>في Keyword Planner اللي اتفتح: <b>Discover new keywords</b> ← الصق (Ctrl+V) ← اختار الدولة ← <b>Get results</b>.</li>' +
      '<li><b>Download keyword ideas</b> ← <b>.csv</b>.</li>' +
      '<li>ارجع هنا ودوس <button type="button" class="ghost" id="seedFile">📄 حط الملف</button> وكل مشكلة هتاخد رقم بحث حقيقي وفرصة أدق.</li></ol>';
    $('seedFile').addEventListener('click', () => $('kpFile').click());
  });
  try { $('probSort').value = LS.get('sort', 'opp') || 'opp'; } catch { /* keep default */ }
  try { $('paidOnly').checked = !!LS.get('paid', false); } catch { /* default */ }
  $('paidOnly').addEventListener('change', () => {
    LS.set('paid', $('paidOnly').checked);
    if (!LAST) return;
    if (LAST.P) renderProblems(LAST.P);
    renderThemes(LAST.T);
    const fl = [...document.querySelectorAll('#lists details')].find((d) => d.querySelector('summary').textContent.includes('بيدفعوا'));
    if (fl && $('paidOnly').checked) { fl.open = true; }
  });
  $('probSort').addEventListener('change', () => {
    LS.set('sort', $('probSort').value);
    if (!LAST) return;
    if (LAST.P) renderProblems(LAST.P);
    renderThemes(LAST.T);
  });

  // ---------- export ----------
  $('csvBtn').addEventListener('click', () => {
    if (!LAST) return;
    const rows = [];
    if (LAST.P?.problems.length) {
      rows.push(['Problem', 'Solution needed', 'Opportunity /100', 'Who', 'How often', 'Would pay', 'Paid jobs', 'Complaints', 'Questions', 'Searches', 'Demand', 'Examples']);
      LAST.P.problems.forEach((p) => rows.push([p.title, p.need, opp(p).total, p.who || '', p.often || '', p.pay || '', p.c.f, p.c.r, p.c.q, p.c.s, p.vText, p.ex.slice(0, 5).map((x) => x.text).join(' || ')]));
      rows.push([]);
    }
    rows.push(['Topic', 'Searches', 'Paid jobs', 'Complaints', 'Questions', 'Score', 'Examples']);
    LAST.T.forEach((t) => rows.push([t.p, t.s, t.f, t.r, t.q, t.score, t.ex.map((x) => x.t).join(' || ')]));
    rows.push([], ['Source', 'Text', 'Link']);
    for (const [k, list] of Object.entries(LAST.D)) list.forEach((x) => rows.push([k, x.text, x.u || '']));
    const csv = '﻿' + rows.map((r) => r.map((c) => '"' + String(c ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `search-radar-${LAST.q}-${LAST.gl}-${LAST.at.slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  // ---------- local AI (Ollama on this computer) ----------
  $('aiBtn').addEventListener('click', async () => {
    if (!LAST) return;
    const box = $('aiOut');
    box.hidden = false;
    if (!LAST.P?.problems.length) { box.textContent = 'استنى لما قايمة المشاكل تخلص الأول (أو دوس "حلّل تاني").'; return; }
    box.textContent = 'الذكاء الاصطناعي بيفكّر في مشاريع… (بيشتغل على جهازك)';
    const NL = String.fromCharCode(10);
    const lines = LAST.P.problems.slice().sort((a, b) => opp(b).total - opp(a).total).map((p, i) => { const o = opp(p); return (i + 1) + '. ' + p.title + ' — who: ' + (p.who || '?') + ', meets it: ' + (p.often || '?') + ', would pay: ' + (p.pay || '?') + ', opportunity score ' + o.total + '/100' + (o.kp ? ', Google searches/month ' + o.kp.text + (o.bid ? ', ad price up to $' + o.bid : '') : '') + ', paid jobs ' + p.c.f + ', complaints ' + p.c.r + ', questions ' + p.c.q + ', searches ' + p.c.s + '. e.g. ' + p.ex.slice(0, 2).map((x) => x.text.slice(0, 120)).join(' / '); }).join(NL);
    const prompt = 'You help a person find small online businesses to build. Field: "' + LAST.q + '", country: ' + label(fromKey(LAST.gl)) + '.' + NL + 'These are the problems people have, with real counts (paid freelance jobs are the strongest sign, then complaints about existing apps):' + NL + lines + NL + NL + 'Answer in Egyptian Arabic. Pick the 3 best problems to solve. Prefer problems people meet daily or weekly AND would pay for. For each: the problem in one line, why the numbers say it is worth it, a product idea (website, tool, app or service) that people would open every day, how to make money from it (subscription, one-time price, ads, or a service) with a rough price, the smallest first version to build in a week, and how hard it is (سهل/متوسط/صعب). Be short and concrete.';
    try {
      const m = await window.RadarAI.pickModel(cfg().model);
      const r = await fetch(window.RadarAI.OLLAMA + '/api/chat', { method: 'POST', body: JSON.stringify({ model: m, stream: false, think: true, options: { num_ctx: 16384, num_predict: 6000 }, messages: [{ role: 'user', content: prompt }] }) });
      const j = await r.json();
      box.innerHTML = esc(((j.message && j.message.content) || j.error || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(NL).join('<br>');
    } catch {
      box.innerHTML = 'مقدرتش أوصل لـ Ollama. لازم تكون فاتح الصفحة من جهازك وOllama شغال، ومتظبط فيه <code dir="ltr">OLLAMA_ORIGINS=https://scorpion30.github.io</code>.';
    }
  });

  // ---------- groups paste ----------
  $('groupsText').value = LS.get('groups', '');
  const gCount = () => { const n = $('groupsText').value.split(/\n{1,}/).filter((s) => s.trim().length > 8).length; $('groupsCount').textContent = n ? n + ' بوست' : ''; };
  gCount();
  $('groupsText').addEventListener('input', () => { LS.set('groups', $('groupsText').value); gCount(); });
  $('groupsUse').addEventListener('click', () => { if ($('field').value.trim()) run(); else { showTab('field'); $('field').focus(); toast('اكتب المجال فوق الأول'); } });

  // ---------- our site misses ----------
  async function loadMisses() {
    $('missBody').innerHTML = '<tr><td colspan="4" class="muted">بيحمّل…</td></tr>';
    try {
      const { items } = await api('misses');
      $('missBody').innerHTML = items.length ? items.map((m) => `<tr><td>${esc(m.t)}</td><td>${m.n}</td><td>${esc(m.lang)}</td><td>${new Date(m.last).toLocaleDateString('ar-EG')}</td></tr>`).join('')
        : '<tr><td colspan="4" class="muted">لسه مافيش. أول ما حد يدوّر في الموقع ومايلاقيش، هيظهر هنا.</td></tr>';
    } catch (e) { $('missBody').innerHTML = `<tr><td colspan="4" class="muted">${esc(e.message)}</td></tr>`; }
  }
  $('missLoad').addEventListener('click', loadMisses);

  // ---------- history (this device) ----------
  function saveHistory() {
    const h = LS.get('hist', []);
    h.unshift({ q: LAST.q, gl: LAST.gl, hl: LAST.hl, at: LAST.at, top: LAST.T.slice(0, 5).map((t) => t.p) });
    LS.set('hist', h.slice(0, 50));
  }
  function renderHistory() {
    const h = LS.get('hist', []);
    $('histList').innerHTML = h.length ? h.map((x, i) => `<li><button type="button" class="link" data-i="${i}"><b>${esc(x.q)}</b> · ${esc(label(fromKey(x.gl)))}</button> <span class="muted small">${new Date(x.at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })} — ${esc(x.top.join('، '))}</span></li>`).join('')
      : '<li class="muted">لسه مافيش أبحاث.</li>';
  }
  $('histList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const x = LS.get('hist', [])[b.dataset.i];
    setPicked(fromKey(x.gl), true); $('lang').value = x.hl; $('field').value = x.q; run();
  });

  // ---------- settings ----------
  const dlg = $('settings');
  function openSettings(bad) { $('passBad').hidden = !bad; const c = cfg(); $('setPass').value = c.pass; $('setApi').value = c.api.includes('PASTE') ? '' : c.api; $('setModel').value = c.model; dlg.showModal(); }
  $('settingsBtn').addEventListener('click', () => openSettings(false));
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'save') return;
    LS.set('pass', $('setPass').value.replace(/[\s"'“”]/g, ''));
    if ($('setApi').value.trim()) LS.set('api', $('setApi').value.trim());
    LS.set('model', $('setModel').value.trim());
    toast('اتحفظ');
    trendFile = null; loadTrends();
  });

  renderPicker();
  loadTrends();
  if (!cfg().pass) setTimeout(() => openSettings(false), 400);
})();
