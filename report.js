/* The main page: 5 tabs.
 *  🏆 general / 🧰 fmt / 🏗 revix — Claude's weekly reports, one per region: data/report/<set>/<region>.json
 *  🔥 trend — today's Google trends (data/trends/latest.json, the daily bot), grouped by region
 *  💡 innov — new products worldwide this week, written by Claude: data/report/innov.json
 * The data comes from the PC (tools/daily-ideas.mjs, every day). Everything else sits behind "🧰 أدوات متقدمة". */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EFFORT = { 'سهل': 'e-easy', 'متوسط': 'e-mid', 'صعب': 'e-hard' };
  const dateAr = (d) => { try { return new Date(d).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' }); } catch { return d; } };

  const TABS = {
    general: { h: '🏆 أحسن المشاريع', when: 'كل سبت',
      intro: 'مشاريع في أي مجال من كل نواحي الحياة (شغل، بيت، فلوس، صحة، أطفال، عربيات، سفر، دراسة…)، مرتبة حسب الدليل إن الناس محتاجاها وهتدفع فيها.' },
    fmt: { h: '🧰 مشاريع لموقعنا (FMT)', when: 'كل حد',
      intro: 'أدوات ممكن تتضاف لموقعنا: PDF، Excel، Word، صور، حاسبات، قوالب، تحويلات… الناس بتدوّر عليها ومش لاقية حاجة كويسة أو مجانية.' },
    revix: { h: '🏗 مشاريع لـ ReviX', when: 'كل اتنين',
      intro: 'مشاكل مهندسين Revit و BIM و AutoCAD اللي ممكن تتحل بأداة جوه ReviX أو add-in جديد.' },
    trend: { h: '🔥 الرايج النهارده', intro: 'أكتر حاجات الناس بتبحث عنها في جوجل دلوقتي. بيتحدث كل يوم لوحده.' },
    innov: { h: '💡 ابتكارات جديدة حوالين العالم', when: 'كل تلات',
      intro: 'منتجات وأفكار جديدة ظهرت الأسبوع ده (Product Hunt، Show HN، GitHub)، وإزاي ممكن نستفيد منها.' },
  };
  const REGIONS = {
    world: { n: '🌍 العالم', about: 'كل البيانات: بحث جوجل العالمي، مشاريع فريلانس، أسئلة، شكاوى تطبيقات، والمجالات العربي كمان.',
      geos: null },
    us: { n: 'أمريكا', about: 'بحث جوجل في أمريكا + شكاوى App Store أمريكا + مشاريع الفريلانس والأسئلة.', geos: ['US'] },
    eu: { n: 'أوروبا وبريطانيا', about: 'بحث جوجل في بريطانيا + شكاوى App Store بريطانيا + مشاريع الفريلانس والأسئلة.',
      geos: ['GB', 'IE', 'DE', 'FR', 'IT', 'ES', 'PT', 'NL', 'BE', 'AT', 'CH', 'SE', 'NO', 'DK', 'FI', 'PL', 'CZ', 'GR', 'RO', 'HU'] },
    arab: { n: 'الدول العربية', about: 'بحث بالعربي في السعودية والإمارات ومصر + مستقل + شكاوى التطبيقات العربي.',
      geos: ['AE', 'SA', 'EG', 'KW', 'QA', 'BH', 'OM', 'JO', 'LB', 'IQ', 'MA', 'DZ', 'TN', 'LY', 'YE', 'PS', 'SY'] },
  };
  let tab = 'general', region = 'world';
  const cache = {};
  const getJSON = (u) => (cache[u] ||= fetch(u + '?t=' + Date.now()).then((r) => (r.ok ? r.json() : null)).catch(() => null));

  function setMode(adv) {
    document.body.classList.toggle('adv', adv);
    try { localStorage.setItem('radar-adv', adv ? '1' : ''); } catch { /* private mode */ }
    window.scrollTo(0, 0);
  }

  const li = (arr) => (arr || []).map((t) => '<li>' + esc(t) + '</li>').join('');
  const links = (ls) => (ls?.length ? '<p class="rep-links">' + ls.map((l) => '<a href="' + esc(l.u) + '" target="_blank" rel="noopener" dir="auto">' + esc(l.t) + '</a>').join(' · ') + '</p>' : '');

  function card(x, i) {
    return '<article class="rep-idea">' +
      '<div class="idea-top"><span class="num">' + (i + 1) + '</span>' +
      (x.field ? '<span class="field-tag">' + esc(x.field) + '</span>' : '') +
      (x.effort ? '<span class="effort ' + (EFFORT[x.effort] || '') + '">' + esc(x.effort) + '</span>' : '') +
      (x.fmt ? '<span class="fmt-tag">🧰 ' + esc(x.fmt) + '</span>' : '') + '</div>' +
      '<h3>' + esc(x.title) + '</h3>' +
      '<p class="rep-problem">' + esc(x.problem) + '</p>' +
      '<dl class="rep-facts">' +
      (x.who ? '<dt>👥 مين هيدفع</dt><dd>' + esc(x.who) + '</dd>' : '') +
      (x.money ? '<dt>💰 هنكسب إزاي</dt><dd>' + esc(x.money) + '</dd>' : '') +
      (x.mvp ? '<dt>🚀 أول نسخة (أسبوع)</dt><dd>' + esc(x.mvp) + '</dd>' : '') +
      '</dl>' +
      (x.evidence?.length ? '<details class="more" open><summary>📊 الدليل من كلام الناس</summary><ul class="rep-ev">' + li(x.evidence) + '</ul></details>' : '') +
      links(x.links) + '</article>';
  }

  function innovCard(x, i) {
    return '<article class="rep-idea innov">' +
      '<div class="idea-top"><span class="num">' + (i + 1) + '</span>' + (x.src ? '<span class="field-tag">' + esc(x.src) + '</span>' : '') +
      (x.field ? '<span class="field-tag">' + esc(x.field) + '</span>' : '') + '</div>' +
      '<h3>' + (x.u ? '<a href="' + esc(x.u) + '" target="_blank" rel="noopener" dir="auto">' + esc(x.title) + '</a>' : esc(x.title)) + '</h3>' +
      '<p class="rep-problem">' + esc(x.what) + '</p>' +
      '<dl class="rep-facts">' +
      (x.why ? '<dt>⭐ ليه مهم</dt><dd>' + esc(x.why) + '</dd>' : '') +
      (x.idea ? '<dt>💡 نستفيد إزاي</dt><dd>' + esc(x.idea) + '</dd>' : '') +
      '</dl>' + links(x.links) + '</article>';
  }

  const empty = (msg) => '<div class="panel"><p class="muted">' + msg + '</p></div>';

  async function showReport(box) {
    let r = await getJSON('data/report/' + tab + '/' + region + '.json');
    if (!r && tab === 'general' && region === 'world') r = await getJSON('data/report/latest.json');
    if (!r) { box.innerHTML = empty('لسه مافيش تقرير لـ ' + REGIONS[region].n + ' هنا. أول تقرير هيطلع ' + (TABS[tab].when || '') + '.'); return; }
    $('repWhen').textContent = 'تقرير ' + dateAr(r.to || r.at) + (r.from && r.from !== r.to ? ' (من ' + dateAr(r.from) + ')' : '') + (r.based ? ' · ' + r.based : '');
    box.innerHTML =
      (r.summary ? '<div class="rep-sum">' + esc(r.summary) + '</div>' : '') +
      '<h2 class="rep-h">🏆 أحسن ' + (r.ideas || []).length + ' مشاريع</h2>' +
      '<div class="rep-ideas">' + (r.ideas || []).map(card).join('') + '</div>' +
      (r.fmt?.length ? '<div class="panel rep-list"><h2>🧰 على الهامش: أفكار ممكن تتضاف لموقعنا (FMT)</h2><ol>' + li(r.fmt) + '</ol></div>' : '') +
      (r.watch?.length ? '<div class="panel rep-list"><h2>👀 حاجات بنراقبها</h2><ul>' + li(r.watch) + '</ul></div>' : '') +
      (r.next ? '<p class="muted small">التقرير الجاي: ' + esc(r.next) + '</p>' : '');
  }

  async function showInnov(box) {
    const r = await getJSON('data/report/innov.json');
    if (!r) { box.innerHTML = empty('لسه مافيش تقرير ابتكارات. أول واحد هيطلع يوم التلات.'); return; }
    $('repWhen').textContent = 'تقرير ' + dateAr(r.to || r.at) + (r.based ? ' · ' + r.based : '');
    box.innerHTML = (r.summary ? '<div class="rep-sum">' + esc(r.summary) + '</div>' : '') +
      '<div class="rep-ideas">' + (r.items || []).map(innovCard).join('') + '</div>' +
      (r.watch?.length ? '<div class="panel rep-list"><h2>👀 اتجاهات بنراقبها</h2><ul>' + li(r.watch) + '</ul></div>' : '') +
      (r.next ? '<p class="muted small">التقرير الجاي: ' + esc(r.next) + '</p>' : '');
  }

  const trafficN = (t) => { const m = String(t || '').match(/([\d.]+)\s*([KkMm]?)/); if (!m) return 0; return Number(m[1]) * (/k/i.test(m[2]) ? 1e3 : /m/i.test(m[2]) ? 1e6 : 1); };
  const fmtN = (n) => (n >= 1e6 ? Math.round(n / 1e5) / 10 + 'M+' : n >= 1e3 ? Math.round(n / 1e3) + 'K+' : n + '+');
  async function showTrend(box) {
    const j = await getJSON('data/trends/latest.json');
    if (!j?.geos) { box.innerHTML = empty('مافيش بيانات رايج النهارده.'); return; }
    $('repWhen').textContent = j.updated ? 'آخر تحديث: ' + new Date(j.updated).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const geos = REGIONS[region].geos || Object.keys(j.geos);
    const by = new Map();
    for (const g of geos) for (const it of j.geos[g] || []) {
      const k = String(it.t).toLowerCase().trim();
      const e = by.get(k) || { t: it.t, n: 0, geos: [], news: it.news || [] };
      e.n += trafficN(it.traffic); e.geos.push(g); by.set(k, e);
    }
    const name = (g) => { try { return new Intl.DisplayNames(['ar'], { type: 'region' }).of(g); } catch { return g; } };
    const items = [...by.values()].sort((a, b) => b.n - a.n || b.geos.length - a.geos.length).slice(0, 60);
    if (!items.length) { box.innerHTML = empty('مافيش بيانات للمنطقة دي النهارده.'); return; }
    box.innerHTML = '<ol class="panel rep-trend">' + items.map((it) =>
      '<li><a class="t" href="https://www.google.com/search?q=' + encodeURIComponent(it.t) + '" target="_blank" rel="noopener" dir="auto">' + esc(it.t) + '</a>' +
      '<span class="traffic" dir="ltr">' + fmtN(it.n) + '</span>' +
      (geos.length > 1 ? '<span class="where">' + (it.geos.length > 1 ? '<b>' + it.geos.length + ' دول:</b> ' : '') + esc(it.geos.slice(0, 5).map(name).join('، ')) + (it.geos.length > 5 ? '…' : '') + '</span>' : '') +
      (it.news || []).slice(0, 1).map((n) => '<a class="news" href="' + esc(n.u) + '" target="_blank" rel="noopener" dir="auto">' + esc(n.t) + '</a>').join('') +
      '</li>').join('') + '</ol>';
  }

  async function render() {
    try { localStorage.setItem('radar-view', tab + '/' + region); } catch { /* private mode */ }
    history.replaceState(null, '', '#' + tab + (tab === 'innov' ? '' : '/' + region));
    document.querySelectorAll('#repTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    document.querySelectorAll('#repRegions button').forEach((b) => b.classList.toggle('on', b.dataset.r === region));
    $('repRegions').hidden = tab === 'innov';
    const T = TABS[tab];
    $('repTitle').textContent = T.h;
    $('repIntro').textContent = T.intro + (tab === 'innov' || tab === 'trend' ? '' : ' — ' + REGIONS[region].about) + (T.when ? ' (بيتحدث ' + T.when + ')' : '');
    $('repWhen').textContent = '';
    const box = $('repBody');
    box.innerHTML = '<p class="muted">بيحمّل…</p>';
    if (tab === 'trend') return showTrend(box);
    if (tab === 'innov') return showInnov(box);
    return showReport(box);
  }

  function wire() {
    if (!$('repBody')) return;
    let adv = false;
    try { adv = localStorage.getItem('radar-adv') === '1'; } catch { /* default simple */ }
    document.body.classList.toggle('adv', adv);
    $('advOn').addEventListener('click', () => setMode(true));
    $('advOff').addEventListener('click', () => setMode(false));
    let saved = location.hash.slice(1);
    if (!saved) try { saved = localStorage.getItem('radar-view') || ''; } catch { /* none */ }
    const [t, r] = saved.split('/');
    if (TABS[t]) tab = t;
    if (REGIONS[r]) region = r;
    $('repTabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) { tab = b.dataset.tab; render(); } });
    $('repRegions').addEventListener('click', (e) => { const b = e.target.closest('button[data-r]'); if (b) { region = b.dataset.r; render(); } });
    render();
  }
  window.RadarReport = { isAdv: () => document.body.classList.contains('adv') };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
