/* Google Keyword Planner numbers: the user downloads "Keyword ideas" as CSV from Google Ads and drops the file here.
 * The page keeps it in this browser, shows real monthly searches, marks which keywords already have a page on
 * filemanagertoolkit.com, and gives the problem list its search volume. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'radar-kp';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || { files: [], rows: [] }; } catch { return { files: [], rows: [] }; } };
  const save = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* too big or blocked */ } };
  let KP = load();

  const norm = (s) => ' ' + String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ً-ْ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';

  // "100K – 1M", "1000 - 10000", "1,300" → { lo, hi }
  function vol(s) {
    const n = (t) => { const m = String(t).trim().replace(/,/g, '').match(/^([\d.]+)\s*([km]?)/i); if (!m) return NaN; return Math.round(parseFloat(m[1]) * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1)); };
    const parts = String(s || '').split(/\s*[–—-]\s*/).map(n).filter((x) => !isNaN(x));
    if (!parts.length) return null;
    return { lo: parts[0], hi: parts[parts.length - 1] };
  }
  const short = (n) => (n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? +(n / 1e3).toFixed(1) + 'K' : String(n));
  const volText = (r) => (r.lo === r.hi ? short(r.lo) : short(r.lo) + ' – ' + short(r.hi));
  const pct = (s) => { const m = String(s || '').replace(/,/g, '').match(/-?[\d.]+/); return m ? parseFloat(m[0]) : null; };

  function splitLine(line, sep) {
    if (sep === '\t') return line.split('\t').map((c) => c.replace(/^"|"$/g, '').trim());
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === sep) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  async function readFile(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const utf16 = (buf[0] === 0xff && buf[1] === 0xfe) || (buf.length > 3 && buf[1] === 0 && buf[3] === 0);
    const text = new TextDecoder(utf16 ? 'utf-16le' : 'utf-8').decode(buf).replace(/^﻿/, '');
    const lines = text.split(/\r?\n/);
    const hi = lines.findIndex((l) => /^"?keyword"?[\t,]/i.test(l.trim()));
    if (hi < 0) throw new Error('ده مش ملف Keyword Planner (مالقيتش عمود Keyword).');
    const sep = lines[hi].includes('\t') ? '\t' : ',';
    const head = splitLine(lines[hi], sep).map((h) => h.toLowerCase());
    const col = (re) => head.findIndex((h) => re.test(h));
    const c = { k: col(/^keyword$/), v: col(/avg\.? monthly searches/), m3: col(/three month change/), yoy: col(/yoy change/), comp: col(/^competition$/), bl: col(/top of page bid \(low/), bh: col(/top of page bid \(high/) };
    if (c.k < 0 || c.v < 0) throw new Error('الملف ناقص عمود Avg. monthly searches.');
    const rows = [];
    for (const l of lines.slice(hi + 1)) {
      if (!l.trim()) continue;
      const f = splitLine(l, sep);
      const v = vol(f[c.v]);
      if (!f[c.k] || !v) continue;
      rows.push({ k: f[c.k], lo: v.lo, hi: v.hi, m3: pct(f[c.m3]), yoy: pct(f[c.yoy]), comp: f[c.comp] || '', bl: pct(f[c.bl]), bh: pct(f[c.bh]) });
    }
    if (!rows.length) throw new Error('الملف مافيهوش كلمات بأرقام.');
    return rows;
  }

  // ---------- our site's pages (filemanagertoolkit.com sitemap) ----------
  // Other words people use for the same tool (matched as whole words; text is padded with spaces by norm()).
  const ALIAS = [
    ['jpg|jpeg|png|image|images|photo|photos|picture|pictures|صوره|صور', 'image'], ['combine|join|دمج|جمع', 'merge'],
    ['separate|divide|تقسيم|فصل', 'split'], ['reduce|shrink|smaller|ضغط|تصغير', 'compress'],
    ['lock|encrypt|حمايه', 'protect'], ['remove password|decrypt', 'unlock'],
    ['image to text|scan to text|scanned', 'ocr'], ['وورد|ورد|doc|docx', 'word'], ['بي دي اف|بدف', 'pdf'],
    ['اكسل|اكسيل|xls|xlsx', 'excel'], ['كيو ار|باركود', 'qr'], ['ضريبه|القيمه المضافه', 'vat'],
    ['هجري', 'hijri'], ['فاتوره', 'invoice'], ['كلمه سر|باسورد', 'password'], ['remove background|خلفيه', 'remove bg'],
  ].map(([a, to]) => [new RegExp('(?<= )(' + a + ')(?= )', 'g'), to]);
  const DROP = new Set(['html', 'guides', 'to', 'from', 'the', 'a', 'in', 'of', 'and', 'with', 'without', 'today', 'converter', 'calculator', 'generator', 'code']);
  let PAGES = null;
  async function pages() {
    if (PAGES) return PAGES;
    try {
      const xml = await fetch('https://filemanagertoolkit.com/sitemap.xml').then((r) => r.text());
      PAGES = [...xml.matchAll(/<loc>https:\/\/filemanagertoolkit\.com\/([^<]*)<\/loc>/g)].map((m) => m[1])
        .filter((u) => u && !/^[a-z]{2}\//.test(u) && u.endsWith('.html'))
        .map((u) => ({ u: 'https://filemanagertoolkit.com/' + u, w: u.replace(/\.html$/, '').replace(/^guides\//, '').split(/[-/]/).filter((w) => !DROP.has(w)), order: /-to-/.test(u) }))
        .filter((p) => p.w.length);
    } catch { PAGES = []; }
    return PAGES;
  }
  function pageFor(k, list) {
    let t = norm(k);
    ALIAS.forEach(([re, to]) => { t = t.replace(re, to); });
    let best = null;
    // "pdf to word" is not "word to pdf": for X-to-Y pages the order must match.
    const inOrder = (p) => !p.order || t.indexOf(' ' + p.w[0] + ' ') < t.lastIndexOf(' ' + p.w[p.w.length - 1] + ' ');
    for (const p of list) if (p.w.every((w) => t.includes(' ' + w + ' ')) && inOrder(p) && (!best || p.w.length > best.w.length)) best = p;
    return best;
  }

  // ---------- render ----------
  async function render() {
    const info = $('kpInfo'), body = $('kpBody');
    if (!KP.rows.length) { info.textContent = 'لسه مافيش ملف. نزّل الملف من Keyword Planner وحطه هنا.'; body.innerHTML = ''; $('kpTable').hidden = true; return; }
    const list = await pages();
    KP.rows.forEach((r) => { const p = pageFor(r.k, list); r.page = p ? p.u : ''; });
    const q = norm($('kpFind').value).trim(), gap = $('kpGap').checked, low = $('kpLow').checked, by = $('kpSort').value;
    let rows = KP.rows.filter((r) => (!q || norm(r.k).includes(' ' + q)) && (!gap || !r.page) && (!low || /low|منخفض/i.test(r.comp)));
    const S = { v: (r) => r.hi * 10 + r.lo / 1e7, yoy: (r) => r.yoy ?? -1e9, m3: (r) => r.m3 ?? -1e9, bid: (r) => r.bh ?? -1 };
    rows.sort((a, b) => S[by](b) - S[by](a));
    const covered = KP.rows.filter((r) => r.page).length;
    info.innerHTML = '<b>' + KP.rows.length.toLocaleString('en-US') + '</b> كلمة من ' + KP.files.map((f) => esc(f)).join('، ') +
      ' · موقعنا عنده صفحة لـ <b>' + covered + '</b> منهم · <b class="bad">' + (KP.rows.length - covered) + '</b> مالهاش صفحة' + (list.length ? '' : ' (مقدرتش أقرا صفحات الموقع)');
    const arrow = (n) => (n == null ? '' : n > 0 ? '<span class="up">▲ ' + n + '%</span>' : n < 0 ? '<span class="down">▼ ' + Math.abs(n) + '%</span>' : '0%');
    body.innerHTML = rows.slice(0, 400).map((r) => '<tr><td dir="auto"><a href="https://www.google.com/search?q=' + encodeURIComponent(r.k) + '" target="_blank" rel="noopener">' + esc(r.k) + '</a></td>' +
      '<td class="pay" dir="ltr">' + volText(r) + '</td><td>' + arrow(r.m3) + '</td><td>' + arrow(r.yoy) + '</td><td>' + esc(r.comp) + '</td>' +
      '<td dir="ltr">' + (r.bh != null ? '$' + r.bh : '') + '</td>' +
      '<td>' + (r.page ? '<a href="' + esc(r.page) + '" target="_blank" rel="noopener">✅ ' + esc(r.page.split('/').pop().replace('.html', '')) + '</a>' : '<span class="bad">❌ مفيش</span>') + '</td></tr>').join('') +
      (rows.length > 400 ? '<tr><td colspan="7" class="muted">وكمان ' + (rows.length - 400) + ' كلمة… استخدم البحث أو الفلاتر.</td></tr>' : '');
    $('kpTable').hidden = false;
  }

  // Search volume for a problem: every keyword that has one of its words.
  function volumeFor(words) {
    if (!KP.rows.length || !words || !words.length) return null;
    const ws = words.map((w) => norm(w).trim()).filter(Boolean);
    const hit = KP.rows.filter((r) => { const t = norm(r.k); return ws.some((w) => w.split(' ').every((v) => t.includes(' ' + v))); });
    if (!hit.length) return { n: 0 };
    const lo = hit.reduce((s, r) => s + r.lo, 0), hi = hit.reduce((s, r) => s + r.hi, 0);
    const bids = hit.map((r) => r.bh).filter((b) => b != null);
    const low = hit.reduce((s, r) => s + (/low|منخفض/i.test(r.comp) ? 1 : /medium|متوسط/i.test(r.comp) ? 0.5 : 0), 0) / hit.length;
    const yoys = hit.map((r) => r.yoy).filter((y) => y != null);
    return { n: hit.length, lo, hi, text: volText({ lo, hi }), bid: bids.length ? Math.max(...bids) : null, low,
      yoy: yoys.length ? Math.round(yoys.reduce((s, y) => s + y, 0) / yoys.length) : null, top: hit.sort((a, b) => b.hi - a.hi).slice(0, 3).map((r) => r.k + ' (' + volText(r) + ')') };
  }

  function wire() {
    if (!$('kpFile')) return;
    $('kpFile').addEventListener('change', async (e) => {
      const files = [...e.target.files];
      if (!files.length) return;
      const add = $('kpAdd').checked && KP.rows.length;
      const by = new Map(add ? KP.rows.map((r) => [r.k.toLowerCase(), r]) : []);
      const names = add ? KP.files.slice() : [];
      for (const f of files) {
        try {
          (await readFile(f)).forEach((r) => { const o = by.get(r.k.toLowerCase()); if (!o || r.hi > o.hi) by.set(r.k.toLowerCase(), r); });
          names.push(f.name.replace(/\.csv$/i, ''));
        } catch (err) { $('kpInfo').innerHTML = '<span class="bad">' + esc(f.name) + ': ' + esc(err.message) + '</span>'; return; }
      }
      KP = { files: names, rows: [...by.values()], at: new Date().toISOString() };
      save(KP);
      e.target.value = '';
      render();
      document.dispatchEvent(new CustomEvent('radar-kp'));
    });
    ['kpFind', 'kpGap', 'kpLow', 'kpSort'].forEach((id) => $(id).addEventListener(id === 'kpFind' ? 'input' : 'change', render));
    $('kpClear').addEventListener('click', () => { KP = { files: [], rows: [] }; save(KP); render(); document.dispatchEvent(new CustomEvent('radar-kp')); });
    render();
  }

  window.RadarKP = { volumeFor, render, has: () => KP.rows.length > 0 };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
