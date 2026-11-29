/* Sources the browser asks directly (they allow it, and the visitor's own connection is not rate-limited like
 * Google's shared servers): Freelancer.com, App Store search + reviews, Stack Exchange, Hacker News. */
(() => {
  'use strict';
  const enc = encodeURIComponent;
  const getJSON = (u) => fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))));
  const unesc = (s) => String(s || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const words = (q) => String(q).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !['the', 'and', 'for', 'with', 'free', 'online', 'app'].includes(w));

  async function freelancer(q) {
    const j = await getJSON('https://www.freelancer.com/api/projects/0.1/projects/active/?limit=50&full_description=false&job_details=true&query=' + enc(q));
    const r = j.result || {};
    return {
      total: r.total_count || 0,
      items: (r.projects || []).map((x) => ({
        src: 'freelancer', t: x.title, u: 'https://www.freelancer.com/projects/' + x.seo_url,
        min: x.budget?.minimum, max: x.budget?.maximum, cur: x.currency?.code, bids: x.bid_stats?.bid_count, d: x.preview_description || '',
      })),
    };
  }

  // App Store: the apps for this field in one country, kept only when the name or description fits the field.
  async function reviews(q, gl) {
    const cc = (gl || 'US').toLowerCase();
    const res = (await getJSON(`https://itunes.apple.com/search?entity=software&limit=12&country=${cc}&term=${enc(q)}`)).results || [];
    const w = words(q);
    const fits = (a) => { const t = (a.trackName + ' ' + (a.description || '').slice(0, 600)).toLowerCase(); return w.filter((x) => t.includes(x)).length >= Math.min(2, w.length); };
    let apps = res.filter(fits).slice(0, 5);
    if (!apps.length) apps = res.slice(0, 2);
    apps = apps.map((a) => ({ id: a.trackId, name: a.trackName, rating: a.averageUserRating, count: a.userRatingCount, u: a.trackViewUrl, price: a.formattedPrice }));
    const items = [];
    await Promise.all(apps.flatMap((a) => [1, 2].map(async (pg) => {
      try {
        let ent = (await getJSON(`https://itunes.apple.com/${cc}/rss/customerreviews/page=${pg}/id=${a.id}/sortby=mostrecent/json`)).feed?.entry || [];
        if (!Array.isArray(ent)) ent = [ent];
        ent.forEach((e) => {
          const r = Number(e['im:rating']?.label);
          if (r && r <= 2) items.push({ app: a.name, r, t: e.title.label, c: String(e.content.label).slice(0, 600) });
        });
      } catch { /* no reviews page */ }
    })));
    return { apps, items };
  }

  const SE_SITES = ['superuser', 'softwarerecs', 'webapps', 'money', 'diy', 'travel', 'cooking', 'workplace', 'freelancing', 'pm', 'android', 'apple', 'law', 'parenting'];
  async function questions(q) {
    const items = [];
    const se = await Promise.all(SE_SITES.map((s) => getJSON(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&pagesize=10&site=${s}&q=${enc(q)}`).then((j) => ({ s, j })).catch(() => null)));
    se.forEach((x) => (x?.j.items || []).forEach((it) => items.push({ src: 'stackexchange:' + x.s, t: unesc(it.title), u: it.link, score: it.score, n: it.view_count })));
    try {
      (await getJSON('https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=20&query=' + enc(q))).hits
        .forEach((h) => items.push({ src: 'hackernews', t: h.title, u: 'https://news.ycombinator.com/item?id=' + h.objectID, score: h.points, n: h.num_comments }));
    } catch { /* skip */ }
    if (!items.length && se.every((x) => !x)) throw new Error('المنتديات مارديتش');
    return { items };
  }

  window.RadarDirect = { freelancer, reviews, questions };
})();
