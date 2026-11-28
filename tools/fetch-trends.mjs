// Daily: Google Trends "Trending now" for every country in countries.js → data/trends/latest.json + history/<date>.json.
// Run by .github/workflows/trends.yml (node 20, no packages).
import fs from 'node:fs';
import vm from 'node:vm';

const box = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('../countries.js', import.meta.url), 'utf8'), box);
const GEOS = box.window.RADAR_COUNTRIES;
const dec = (s) => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`)); return m ? dec(m[1]) : ''; };

async function geo(g) {
  const r = await fetch('https://trends.google.com/trending/rss?geo=' + g, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) return null;
  const xml = await r.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => ({
    t: tag(it, 'title'),
    traffic: tag(it, 'ht:approx_traffic'),
    date: tag(it, 'pubDate'),
    news: [...it.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/g)].slice(0, 2).map(([, n]) => ({ t: tag(n, 'ht:news_item_title'), u: tag(n, 'ht:news_item_url') })),
  }));
}

const out = { updated: new Date().toISOString(), geos: {} };
for (let i = 0; i < GEOS.length; i += 8) {
  const part = GEOS.slice(i, i + 8);
  const res = await Promise.all(part.map((g) => geo(g).catch(() => null)));
  part.forEach((g, k) => { if (res[k] && res[k].length) out.geos[g] = res[k]; });
  await new Promise((r) => setTimeout(r, 800));
}
fs.mkdirSync('data/trends/history', { recursive: true });
fs.writeFileSync('data/trends/latest.json', JSON.stringify(out));
fs.writeFileSync(`data/trends/history/${out.updated.slice(0, 10)}.json`, JSON.stringify(out));
console.log('countries with data:', Object.keys(out.geos).length, '/', GEOS.length);
