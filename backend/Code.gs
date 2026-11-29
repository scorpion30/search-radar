/**
 * Search Radar API (Google Apps Script web app).
 * Collects what people search for, pay for, complain about and ask about, for one field and one country.
 * Sheet: "Search Radar Database" in Drive > My Business > Search Radar.
 *
 * Script properties (Project Settings > Script properties):
 *   PASS      password the page sends as ?key=   (required for everything except action=miss)
 *   BING_KEY  optional Bing Webmaster API key → real search counts (Bing)
 *
 * Deploy: Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
 * Later changes: Deploy > Manage deployments > edit > New version (keeps the URL).
 */
const SHEET_ID = '1mEby2hRqZX4wnw58B-6WybD1GTfafLoZbzOxMcHb9Tk';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36' };

function doGet(e) { return handle_(e.parameter || {}); }
function doPost(e) {
  let p = Object.assign({}, e.parameter || {});
  try { Object.assign(p, JSON.parse(e.postData.contents || '{}')); } catch (err) { /* plain text */ }
  return handle_(p);
}

function handle_(p) {
  try {
    const a = p.action || '';
    if (a === 'miss') return out_(logMiss_(p));
    const pass = PropertiesService.getScriptProperties().getProperty('PASS');
    if (!pass || p.key !== pass) return out_({ ok: false, error: 'wrong-password' });
    const q = String(p.q || '').trim().slice(0, 120);
    const gl = String(p.gl || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2); // '' = worldwide
    const hl = String(p.hl || 'en').toLowerCase().slice(0, 5);
    switch (a) {
      case 'ping': return out_({ ok: true, bing: !!PropertiesService.getScriptProperties().getProperty('BING_KEY') });
      case 'suggest': return out_({ ok: true, items: suggest_(q, gl, hl) });
      case 'trends': return out_({ ok: true, items: trends_(gl) });
      case 'freelance': return out_({ ok: true, ...freelance_(q, hl) });
      case 'reviews': return out_({ ok: true, ...reviews_(q, gl) });
      case 'questions': return out_({ ok: true, items: questions_(q, hl) });
      case 'youtube': return out_({ ok: true, items: youtube_(q, gl, hl) });
      case 'bing': return out_({ ok: true, items: bing_(q, gl, hl) });
      case 'misses': return out_({ ok: true, items: misses_() });
      case 'translate': return out_({ ok: true, items: translate_(p.q, p.to) });
      case 'log': return out_(logRun_(p));
      default: return out_({ ok: false, error: 'unknown-action' });
    }
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function sheet_(name, head) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(head); sh.setFrozenRows(1); sh.getRange(1, 1, 1, head.length).setFontWeight('bold'); }
  return sh;
}
function fetchAll_(urls, extra) {
  const reqs = urls.map((u) => Object.assign({ url: u, muteHttpExceptions: true, headers: UA }, extra || {}));
  return UrlFetchApp.fetchAll(reqs).map((r) => (r.getResponseCode() === 200 ? r.getContentText() : ''));
}
const enc_ = encodeURIComponent;

// ---------- 1. What people search: Google autocomplete, expanded ----------
// "q", "q a".."q z", plus problem phrases ("how to q", "q not working", "ازاي q"...). Cached 6 h.
function suggest_(q, gl, hl) {
  if (!q) return [];
  const ck = 'sg|' + gl + '|' + hl + '|' + q;
  const cache = CacheService.getScriptCache();
  const hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  const ar = hl.startsWith('ar');
  const letters = ar ? 'ا ب ت ث ج ح خ د ر ز س ش ص ط ع ف ق ك ل م ن ه و ي'.split(' ') : 'abcdefghijklmnopqrstuvwxyz'.split('');
  const pre = ar ? ['ازاي', 'كيف', 'طريقة', 'افضل', 'مشكلة', 'برنامج', 'تطبيق', 'سعر', 'ليه'] : ['how to', 'best', 'why', 'can i', 'is there', 'cheap', 'problem with', 'alternative to', 'app for'];
  const post = ar ? ['مجانا', 'بدون', 'مش شغال', 'لا يعمل', 'اونلاين', 'قريب مني'] : ['not working', 'free', 'near me', 'without', 'online', 'for beginners', 'cost', 'vs'];
  const seeds = [q].concat(letters.map((l) => q + ' ' + l), pre.map((x) => x + ' ' + q), post.map((x) => q + ' ' + x));
  const base = 'https://suggestqueries.google.com/complete/search?client=firefox&hl=' + enc_(hl) + (gl ? '&gl=' + enc_(gl.toLowerCase()) : '') + '&q=';
  const seen = {};
  const items = [];
  for (let i = 0; i < seeds.length; i += 20) {
    const part = seeds.slice(i, i + 20);
    fetchAll_(part.map((s) => base + enc_(s))).forEach((txt, k) => {
      let arr = [];
      try { arr = JSON.parse(txt)[1] || []; } catch (err) { arr = []; }
      arr.forEach((s, rank) => {
        const key = s.toLowerCase().trim();
        if (!key || seen[key]) return;
        seen[key] = 1;
        items.push({ t: s, seed: part[k], rank: rank });
      });
    });
  }
  try { cache.put(ck, JSON.stringify(items), 21600); } catch (err) { /* too big for cache */ }
  return items;
}

// ---------- 2. Trending now in a country: Google Trends RSS (approx. search counts) ----------
function trends_(gl) {
  gl = gl || 'US';
  const txt = fetchAll_(['https://trends.google.com/trending/rss?geo=' + enc_(gl)])[0];
  if (!txt) return [];
  const doc = XmlService.parse(txt);
  const ht = XmlService.getNamespace('ht', 'https://trends.google.com/trending/rss');
  return doc.getRootElement().getChild('channel').getChildren('item').map((it) => {
    const news = it.getChildren('news_item', ht).slice(0, 2).map((n) => ({ t: n.getChildText('news_item_title', ht), u: n.getChildText('news_item_url', ht) }));
    return { t: it.getChildText('title'), traffic: it.getChildText('approx_traffic', ht) || '', date: it.getChildText('pubDate'), news: news };
  });
}

// ---------- 3. Where people pay: Freelancer.com API + Mostaql (Arabic) ----------
function freelance_(q, hl) {
  if (!q) return { items: [], totals: {} };
  const [fl, mq] = fetchAll_([
    'https://www.freelancer.com/api/projects/0.1/projects/active/?limit=40&full_description=false&job_details=true&query=' + enc_(q),
    'https://mostaql.com/projects?keyword=' + enc_(q),
  ]);
  const items = [];
  const totals = { freelancer: 0, mostaql: 0 };
  try {
    const r = JSON.parse(fl).result;
    totals.freelancer = r.total_count || 0;
    r.projects.forEach((x) => items.push({
      src: 'freelancer', t: x.title, u: 'https://www.freelancer.com/projects/' + x.seo_url,
      min: x.budget && x.budget.minimum, max: x.budget && x.budget.maximum, cur: x.currency && x.currency.code,
      bids: x.bid_stats && x.bid_stats.bid_count, d: x.preview_description || '',
    }));
  } catch (err) { /* source down */ }
  if (mq) {
    const re = /<h2 class="mrg--bt-reset">\s*<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g;
    let m;
    while ((m = re.exec(mq))) { items.push({ src: 'mostaql', t: m[2].trim(), u: m[1] }); totals.mostaql++; }
  }
  return { items: items, totals: totals };
}

// ---------- 4. What annoys people: 1–2 star App Store reviews, per country ----------
function reviews_(q, gl) {
  if (!q) return { apps: [], items: [] };
  const cc = (gl || 'US').toLowerCase(); // worldwide → the US store, the biggest
  let apps = [];
  try {
    apps = JSON.parse(fetchAll_(['https://itunes.apple.com/search?entity=software&limit=6&country=' + cc + '&term=' + enc_(q)])[0]).results
      .map((a) => ({ id: a.trackId, name: a.trackName, rating: a.averageUserRating, count: a.userRatingCount, u: a.trackViewUrl, price: a.formattedPrice }));
  } catch (err) { apps = []; }
  const urls = [];
  apps.forEach((a) => { [1, 2].forEach((pg) => urls.push('https://itunes.apple.com/' + cc + '/rss/customerreviews/page=' + pg + '/id=' + a.id + '/sortby=mostrecent/json')); });
  const items = [];
  fetchAll_(urls).forEach((txt, i) => {
    const app = apps[Math.floor(i / 2)];
    let ent = [];
    try { ent = JSON.parse(txt).feed.entry || []; } catch (err) { ent = []; }
    if (!Array.isArray(ent)) ent = [ent];
    ent.forEach((e) => {
      const r = Number(e['im:rating'] && e['im:rating'].label);
      if (r && r <= 2) items.push({ app: app.name, r: r, t: e.title.label, c: e.content.label.slice(0, 600) });
    });
  });
  return { apps: apps, items: items };
}

// ---------- 5. Questions people ask: Stack Exchange sites, Hacker News, Reddit (if reachable) ----------
function questions_(q, hl) {
  if (!q) return [];
  const sites = ['superuser', 'softwarerecs', 'webapps', 'money', 'diy', 'travel', 'cooking', 'workplace', 'freelancing', 'pm', 'android', 'apple'];
  const urls = sites.map((s) => 'https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=votes&pagesize=10&site=' + s + '&q=' + enc_(q));
  urls.push('https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=20&query=' + enc_(q));
  urls.push('https://www.reddit.com/search.json?limit=25&sort=relevance&t=year&q=' + enc_(q));
  const res = fetchAll_(urls);
  const items = [];
  res.slice(0, sites.length).forEach((txt, i) => {
    try {
      JSON.parse(txt).items.forEach((x) => items.push({ src: 'stackexchange:' + sites[i], t: unescape_(x.title), u: x.link, score: x.score, n: x.view_count }));
    } catch (err) { /* skip */ }
  });
  try { JSON.parse(res[sites.length]).hits.forEach((h) => items.push({ src: 'hackernews', t: h.title, u: 'https://news.ycombinator.com/item?id=' + h.objectID, score: h.points, n: h.num_comments })); } catch (err) { /* skip */ }
  try { JSON.parse(res[sites.length + 1]).data.children.forEach((c) => items.push({ src: 'reddit:' + c.data.subreddit, t: c.data.title, u: 'https://www.reddit.com' + c.data.permalink, score: c.data.score, n: c.data.num_comments })); } catch (err) { /* Reddit often blocks servers */ }
  return items;
}
function unescape_(s) { return String(s || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'); }

// ---------- 6. YouTube comments under "how to" videos: questions and complaints ----------
// Uses the YouTube Data API advanced service (Services > YouTube Data API v3). Quota: search = 100 units.
function youtube_(q, gl, hl) {
  if (!q) return [];
  const ar = hl.startsWith('ar');
  const term = (ar ? 'طريقة ' : 'how to ') + q;
  const opt = { q: term, type: 'video', maxResults: 6, relevanceLanguage: hl.slice(0, 2), order: 'relevance' };
  if (gl) opt.regionCode = gl;
  const vids = YouTube.Search.list('snippet', opt).items || [];
  const pat = ar ? /[؟?]|ازاي|كيف|مش شغال|لا يعمل|مشكلة|ما ظبط|مش راضي|عندي|ممكن/ : /\?|how (do|can)|doesn'?t work|not working|problem|issue|can'?t|won'?t|help|is there/i;
  const items = [];
  vids.forEach((v) => {
    let th = [];
    try { th = YouTube.CommentThreads.list('snippet', { videoId: v.id.videoId, maxResults: 60, order: 'relevance', textFormat: 'plainText' }).items || []; } catch (err) { th = []; }
    th.forEach((c) => {
      const s = c.snippet.topLevelComment.snippet;
      if (pat.test(s.textDisplay)) items.push({ video: v.snippet.title, u: 'https://www.youtube.com/watch?v=' + v.id.videoId + '&lc=' + c.id, t: s.textDisplay.slice(0, 400), likes: s.likeCount });
    });
  });
  return items;
}

// ---------- 7. Real search counts from Bing (optional key) ----------
function bing_(q, gl, hl) {
  const key = PropertiesService.getScriptProperties().getProperty('BING_KEY');
  if (!key || !q) return [];
  gl = gl || 'US';
  const end = new Date();
  const start = new Date(end.getTime() - 90 * 864e5);
  const f = (d) => Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
  const lang = hl.startsWith('ar') ? 'ar-' + gl : 'en-' + gl;
  const u = 'https://ssl.bing.com/webmaster/api.svc/json/GetRelatedKeywords?apikey=' + enc_(key) + '&q=' + enc_(q) + '&country=' + gl.toLowerCase() + '&language=' + enc_(lang) + '&startDate=' + f(start) + '&endDate=' + f(end);
  const txt = fetchAll_([u])[0];
  try { return (JSON.parse(txt).d || []).map((k) => ({ t: k.Query, n: k.Impressions, broad: k.BroadImpressions })); } catch (err) { return []; }
}

// ---------- 8. Our own site: searches on filemanagertoolkit.com that found no tool ----------
function logMiss_(p) {
  const q = String(p.q || '').trim().slice(0, 100);
  if (q.length < 2) return { ok: false };
  sheet_('SiteMisses', ['Time', 'Search', 'Language', 'Page', 'Site']).appendRow([new Date(), q, String(p.lang || '').slice(0, 5), String(p.page || '').slice(0, 120), String(p.site || 'fmt').slice(0, 20)]);
  return { ok: true };
}
function misses_() {
  const sh = sheet_('SiteMisses', ['Time', 'Search', 'Language', 'Page', 'Site']);
  const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues() : [];
  const by = {};
  rows.forEach((r) => {
    const k = String(r[1]).toLowerCase().trim();
    if (!by[k]) by[k] = { t: r[1], n: 0, last: r[0], lang: r[2] };
    by[k].n++;
    if (r[0] > by[k].last) by[k].last = r[0];
  });
  return Object.keys(by).map((k) => by[k]).sort((a, b) => b.n - a.n).slice(0, 300);
}

// ---------- research log: one row per search the page runs ----------
function logRun_(p) {
  sheet_('Runs', ['Time', 'Field', 'Country', 'Language', 'Searches', 'Paid jobs', 'Complaints', 'Questions', 'Top problems']).appendRow([
    new Date(), String(p.q || ''), String(p.gl || ''), String(p.hl || ''), Number(p.s) || 0, Number(p.f) || 0, Number(p.r) || 0, Number(p.qs) || 0, String(p.top || '').slice(0, 2000),
  ]);
  return { ok: true };
}

// Run once from the editor: creates the tabs, makes the page password (tab "Password") and asks for permissions.
function setup() {
  sheet_('Runs', ['Time', 'Field', 'Country', 'Language', 'Searches', 'Paid jobs', 'Complaints', 'Questions', 'Top problems']);
  sheet_('SiteMisses', ['Time', 'Search', 'Language', 'Page', 'Site']);
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('PASS')) {
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
    let s = '';
    for (let i = 0; i < 14; i++) s += abc[Math.floor(Math.random() * abc.length)];
    props.setProperty('PASS', s);
  }
  const pw = sheet_('Password', ['Page password (paste it once in the Search Radar page settings ⚙)']);
  pw.getRange(2, 1).setValue(props.getProperty('PASS'));
  const def = SpreadsheetApp.openById(SHEET_ID).getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0) SpreadsheetApp.openById(SHEET_ID).deleteSheet(def);
  UrlFetchApp.fetch('https://trends.google.com/trending/rss?geo=AE', { muteHttpExceptions: true });
  YouTube.Search.list('id', { q: 'test', maxResults: 1 });
  Logger.log('ok');
}

// Editor check: runs each source once and logs how many items came back.
function selfTest() {
  Logger.log('youtube ' + youtube_('invoice', 'AE', 'en').length);
  Logger.log('suggest ' + suggest_('invoice', 'AE', 'en').length);
  Logger.log('trends ' + trends_('AE').length);
  Logger.log('freelance ' + freelance_('excel', 'en').items.length);
  Logger.log('reviews ' + reviews_('invoice', 'AE').items.length);
  Logger.log('questions ' + questions_('invoice', 'en').length);
}

// Arabic (or another language) for a list of short texts. q = JSON array, up to 60 texts. Cached 6 hours.
function translate_(q, to) {
  to = String(to || 'ar').replace(/[^a-z-]/gi, '').slice(0, 5) || 'ar';
  var list = [];
  try { list = JSON.parse(q || '[]'); } catch (e) { return []; }
  list = list.slice(0, 60).map(function (t) { return String(t || '').slice(0, 300); });
  var cache = CacheService.getScriptCache();
  var keys = list.map(function (t) { return 'tr:' + to + ':' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, t, Utilities.Charset.UTF_8)); });
  var got = cache.getAll(keys);
  return list.map(function (t, i) {
    if (got[keys[i]] != null) return got[keys[i]];
    var r = '';
    try { r = LanguageApp.translate(t, '', to); } catch (e) { r = ''; }
    if (r) cache.put(keys[i], r, 21600);
    return r;
  });
}
