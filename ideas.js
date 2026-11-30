/* First tab "🏆 أقوى المشاريع": the projects the daily job (tools/daily-ideas.mjs, on Ashraf's PC) found,
 * already scored and sorted. Nothing to type: open the page and read. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const OFTEN = { daily: 'يوميًا', weekly: 'كل أسبوع', monthly: 'كل شهر', rare: 'نادرًا' };
  const PAY = { yes: 'أيوه', maybe: 'ممكن', no: 'غالبًا لأ' };
  const KIND = { s: 'بحث', f: 'مشروع مدفوع', r: 'شكوى', q: 'سؤال' };
  const PLACE = { '': '🌍 العالم', SA: '🇸🇦 السعودية', AE: '🇦🇪 الإمارات', EG: '🇪🇬 مصر', US: '🇺🇸 أمريكا', GB: '🇬🇧 بريطانيا' };
  let ALL = [];

  function ago(iso) {
    const d = Math.round((Date.now() - new Date(iso)) / 864e5);
    return d <= 0 ? 'النهارده' : d === 1 ? 'امبارح' : 'من ' + d + ' أيام';
  }
  function counts(c) {
    const p = [];
    if (c.f) p.push('<b class="pay">' + c.f + ' مشروع مدفوع</b>');
    if (c.r) p.push('<b class="bad">' + c.r + ' شكوى</b>');
    if (c.q) p.push('<b>' + c.q + ' سؤال</b>');
    if (c.s) p.push('<b>' + c.s + ' بحث</b>');
    return p.join(' · ');
  }

  function render() {
    const onlyReal = $('ideaReal').checked, fld = $('ideaField').value;
    let list = ALL.filter((x) => !fld || x.key === fld);
    const note = $('ideaNote');
    note.textContent = '';
    if (onlyReal) {
      const strong = list.filter((x) => x.opp.real || x.opp.total >= 40);
      list = strong.length ? strong : list.slice(0, 5);
      if (!strong.length) note.textContent = 'مافيش فرصة قوية هنا، فدي أعلى 5 لقيناها.';
    }
    list = list.slice(0, 40);
    $('ideaList').innerHTML = list.length ? list.map((x, i) => '<article class="idea' + (x.opp.real ? ' real' : '') + '">' +
      '<div class="idea-top"><span class="num">' + (i + 1) + '</span><span class="score" dir="ltr">' + x.opp.total + '<small>/100</small></span>' +
      (x.opp.real ? '<span class="real-tag">✅ مشروع حقيقي</span>' : '') +
      '<span class="where">' + esc(x.q) + ' · ' + (PLACE[x.gl] || esc(x.gl)) + '</span></div>' +
      '<h3>💡 ' + esc(x.need || x.title) + '</h3>' +
      '<p class="prob-line">المشكلة: ' + esc(x.title) + '</p>' +
      '<ul class="facts">' +
      (x.who ? '<li>👥 <b>مين:</b> ' + esc(x.who) + '</li>' : '') +
      (x.often ? '<li>🔁 <b>بيحتاجها:</b> ' + (OFTEN[x.often] || esc(x.often)) + '</li>' : '') +
      (x.pay ? '<li>💰 <b>هيدفعوا؟</b> ' + (PAY[x.pay] || '') + (x.payWhy ? ' — ' + esc(x.payWhy) : '') + '</li>' : '') +
      '<li>📊 <b>الدليل:</b> ' + counts(x.c) + '</li></ul>' +
      '<div class="meter"><i style="width:' + x.opp.total + '%"></i></div>' +
      '<div class="chips"><span>🔎 طلب <b>' + x.opp.demand + '</b>/30</span><span>😣 ألم <b>' + x.opp.pain + '</b>/20</span><span>💰 دفع <b>' + x.opp.pay + '</b>/30</span><span>🔁 استخدام <b>' + x.opp.use + '</b>/15</span></div>' +
      '<details class="more"><summary>أمثلة من كلام الناس (' + x.ex.length + ')</summary><ul class="items">' +
      x.ex.map((e) => '<li><span class="tag t-' + e.k + '">' + KIND[e.k] + '</span> ' + (e.u ? '<a href="' + esc(e.u) + '" target="_blank" rel="noopener" dir="auto">' + esc(e.text) + '</a>' : esc(e.text)) + '</li>').join('') +
      '</ul></details>' +
      '</article>').join('') : '<p class="muted">لسه مافيش نتايج. الجهاز بيحدّثها كل يوم الصبح.</p>';
  }

  async function load() {
    try {
      const j = await fetch('data/ideas/latest.json?t=' + Date.now()).then((r) => r.json());
      const fields = Object.entries(j.fields || {});
      ALL = fields.flatMap(([key, f]) => f.problems.map((p) => ({ ...p, key, q: f.q, gl: f.gl, at: f.at }))).sort((a, b) => b.opp.total - a.opp.total);
      $('ideaUpdated').textContent = 'آخر تحديث ' + ago(j.at) + ' · ' + fields.length + ' مجال · ' + ALL.length + ' مشكلة';
      $('ideaField').innerHTML = '<option value="">كل المجالات</option>' + fields.sort((a, b) => a[1].q.localeCompare(b[1].q)).map(([k, f]) => '<option value="' + esc(k) + '">' + esc(f.q) + ' · ' + (PLACE[f.gl] || esc(f.gl)) + '</option>').join('');
      render();
    } catch {
      $('ideaList').innerHTML = '<p class="muted">لسه مافيش نتايج. الجهاز بيحدّثها كل يوم الصبح.</p>';
    }
  }

  function wire() {
    if (!$('ideaList')) return;
    $('ideaReal').addEventListener('change', render);
    $('ideaField').addEventListener('change', render);
    load();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
