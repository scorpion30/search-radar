// Runs ai.js against saved source data with the local Ollama. Usage: node tools/ai-test.mjs <dir-with-suggest/freelance/reviews/questions.json> "<field>" [model]
import fs from 'node:fs';
import vm from 'node:vm';

const [dir, field = 'pdf to word', model] = process.argv.slice(2);
const read = (n) => { try { return JSON.parse(fs.readFileSync(`${dir}/${n}.json`, 'utf8')); } catch { return {}; } };
const R = { suggest: read('suggest'), freelance: read('freelance'), reviews: read('reviews'), questions: read('questions') };
const D = {
  suggest: (R.suggest.items || []).map((x) => ({ text: x.t })),
  freelance: (R.freelance.items || []).map((x) => ({ text: x.t + ' ' + (x.d || ''), u: x.u })),
  reviews: (R.reviews.items || []).map((x) => ({ text: x.t + '. ' + String(x.c).slice(0, 220) })),
  questions: (R.questions.items || []).map((x) => ({ text: x.t, u: x.u })),
};
const ctx = { window: {}, fetch, AbortSignal, console: { ...console, debug: console.log }, JSON, Map, Set, Math, String, Array, Number };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../ai.js', import.meta.url), 'utf8'), ctx);
const t0 = Date.now();
const res = await ctx.window.RadarAI.problems({ field, country: 'worldwide', D, model, onStatus: console.log });
console.log(`model ${res.model}, read ${res.read} of ${res.total}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
for (const p of res.problems) {
  console.log(`\n[${p.vText}] ${p.title}\n   الحل: ${p.need}\n   بحث ${p.c.s} · مدفوع ${p.c.f} · شكاوى ${p.c.r} · أسئلة ${p.c.q} (score ${p.score})`);
  console.log("   kw: " + (p.kw || []).join(" / "));
  console.log("   who: " + p.who + " · often: " + p.often + " · pay: " + p.pay + " — " + p.payWhy);
  console.log("   words: " + p.words.join(", "));
  p.ex.slice(0, 3).forEach((x) => console.log('   - ' + x.k + ': ' + x.text.slice(0, 110)));
}
