/* The main page: Claude's weekly report (data/report/latest.json), written from the data the PC collects every day.
 * Everything else (field search, trends, Keyword Planner…) sits behind "🧰 أدوات متقدمة". */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EFFORT = { 'سهل': 'e-easy', 'متوسط': 'e-mid', 'صعب': 'e-hard' };
  const dateAr = (d) => { try { return new Date(d).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' }); } catch { return d; } };

  function setMode(adv) {
    document.body.classList.toggle('adv', adv);
    try { localStorage.setItem('radar-adv', adv ? '1' : ''); } catch { /* private mode */ }
    window.scrollTo(0, 0);
  }

  function card(x, i) {
    const li = (arr) => (arr || []).map((t) => '<li>' + esc(t) + '</li>').join('');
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
      (x.links?.length ? '<p class="rep-links">' + x.links.map((l) => '<a href="' + esc(l.u) + '" target="_blank" rel="noopener" dir="auto">' + esc(l.t) + '</a>').join(' · ') + '</p>' : '') +
      '</article>';
  }

  async function load() {
    const box = $('repBody');
    try {
      const r = await fetch('data/report/latest.json?t=' + Date.now()).then((x) => x.json());
      $('repWhen').textContent = 'تقرير ' + dateAr(r.to || r.at) + (r.from ? ' (من ' + dateAr(r.from) + ')' : '') + (r.based ? ' · ' + r.based : '');
      box.innerHTML =
        (r.summary ? '<div class="rep-sum">' + esc(r.summary) + '</div>' : '') +
        '<h2 class="rep-h">🏆 أحسن ' + (r.ideas || []).length + ' مشاريع الأسبوع ده</h2>' +
        '<div class="rep-ideas">' + (r.ideas || []).map(card).join('') + '</div>' +
        (r.fmt?.length ? '<div class="panel rep-list"><h2>🧰 على الهامش: أفكار ممكن تتضاف لموقعنا (FMT)</h2><ol>' + r.fmt.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ol></div>' : '') +
        (r.watch?.length ? '<div class="panel rep-list"><h2>👀 حاجات بنراقبها</h2><ul>' + r.watch.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>' : '') +
        (r.next ? '<p class="muted small">التقرير الجاي: ' + esc(r.next) + '</p>' : '');
    } catch {
      box.innerHTML = '<p class="muted">لسه مافيش تقرير.</p>';
    }
  }

  function wire() {
    if (!$('repBody')) return;
    let adv = false;
    try { adv = localStorage.getItem('radar-adv') === '1'; } catch { /* default simple */ }
    document.body.classList.toggle('adv', adv);
    $('advOn').addEventListener('click', () => setMode(true));
    $('advOff').addEventListener('click', () => setMode(false));
    load();
  }
  window.RadarReport = { isAdv: () => document.body.classList.contains('adv') };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
