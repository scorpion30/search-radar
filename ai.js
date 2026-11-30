/* Your own AI (Ollama on this computer) reads what people wrote and writes the problems as clear sentences,
 * with the words people use for each one. The page then counts every item that has those words, so the numbers
 * are real counts from all the data, not guesses. */
(() => {
  'use strict';
  const OLLAMA = 'http://localhost:11434';
  const PREFER = ['qwen3:30b-a3b', 'qwen3:32b', 'qwen3:14b', 'qwen3:8b'];

  async function models() {
    const r = await fetch(OLLAMA + '/api/tags', { signal: AbortSignal.timeout(4000) });
    return ((await r.json()).models || []).map((m) => m.name);
  }
  async function pickModel(wanted) {
    const list = await models();
    if (wanted && list.includes(wanted)) return wanted;
    return PREFER.find((m) => list.includes(m)) || list.find((m) => !/vl|embed/i.test(m)) || null;
  }

  // The lesson the AI gets every time: what the data is, what a good problem sentence looks like, what to ignore.
  const SYSTEM = `You are a market researcher. You read short things real people wrote online about one field, and you turn them into a list of PROBLEMS people want solved, so a small business can pick one to solve.

The items have ids. The letter tells the source:
- s = something people typed into Google search (shows what they look for)
- f = a paid freelance job (people pay money to get this done)
- r = a 1–2 star app review (a complaint about an existing product)
- q = a question from a forum, a YouTube comment or a Facebook group

How to work:
1. Read ALL items. Split them by the exact situation, not by the general topic. Different situations are different problems:
   another device or platform, another language, scanned vs normal files, free vs paid, speed, quality, privacy, price, a missing feature, ads, bugs, a task people pay someone else to do.
2. Write between 6 and 12 problems. Each one must be shown by several items. Merge problems that are really the same. Items from f, r and q matter most: give them their own problems when they show something the searches do not (for example a task people pay a freelancer for). Write "بيدفعوا" (they pay) only for a problem shown by f items. Ignore f items that are about another field.
3. "title": ONE short clear sentence (at most 15 words) in Egyptian Arabic, from the person's point of view: who, what they try to do, and what goes wrong or what they want. Name the specific situation.
   Examples from OTHER fields, to copy the style only (never copy the words):
   - "العرسان مش لاقيين طريقة سهلة يتابعوا بيها ردود المعازيم على الدعوة"
   - "الناس بتدفع لحد يدخّل بيانات الفواتير الورق على Excel بإيدها"
   - "تطبيقات حجز الملاعب بتلغي الحجز من غير ما تبلّغ ومفيش خدمة عملاء"
   Bad titles: one word, a vague phrase like "مشاكل عامة", the field name alone, or English.
4. "need": a short Egyptian Arabic phrase: what product or service would solve it.
5. "words": 3 to 8 short words or phrases, copied exactly as they appear in the items, that only items about THIS problem contain. NEVER translate them: if the items are in English, the words are English, even though the title is Arabic. Use Arabic words only when Arabic items say them. Prefer single words. Never use the field name itself or general words (like "pdf", "word", "convert", "free", "online", "best", "app", "tool", "مجاني", "برنامج").
   Example for a problem about scanned files: ["scanned", "ocr", "image to text", "ممسوح", "صورة"]
6. "who": who has this problem, a short Egyptian Arabic phrase (for example "المحاسبين في الشركات الصغيرة").
7. "often": how often does the person who has this problem need a solution? "daily" when it is part of their regular work or life (an accountant entering invoices, a shop counting stock, a clinic booking patients), "weekly", "monthly", or "rare" when it comes with a one-time event (a wedding, moving house, buying a car), even if the preparation lasts weeks.
8. "pay": would these people pay money for a product or service that solves it? "yes" ONLY when f items about this problem show paid jobs, or the items say people pay, subscribe or complain about a price. "no" when people expect it free or it is easy to do for free. Otherwise "maybe". A complaint alone is not "yes". "payWhy": one short Egyptian Arabic sentence with the reason from the items.
9. "kw": 2 or 3 full Google searches (2 to 5 words each) that a person with this problem would type to find a tool or service that solves it, in the SAME language as the field name and the s items (English field = English searches, Arabic field = Arabic searches), in natural word order. Example: ["scanned pdf to word", "image to text arabic"].
10. Leave out items that are spam, unrelated to the field, sports or news, or only a brand name. Never invent a problem that the items do not show.

Answer with JSON only.`;

  const SCHEMA = {
    type: 'object',
    properties: {
      problems: {
        type: 'array', minItems: 5, maxItems: 12,
        items: {
          type: 'object',
          properties: {
            words: { type: 'array', minItems: 3, maxItems: 8, items: { type: 'string' } },
            title: { type: 'string' }, need: { type: 'string' },
            who: { type: 'string' }, often: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'rare'] },
            pay: { type: 'string', enum: ['yes', 'maybe', 'no'] }, payWhy: { type: 'string' },
            kw: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'string' } },
          },
          required: ['words', 'title', 'need', 'who', 'often', 'pay', 'payWhy', 'kw'],
        },
      },
    },
    required: ['problems'],
  };

  // Even spread over a long list, so the AI sees all kinds of items, not just the first ones.
  const spread = (arr, n) => (arr.length <= n ? arr : Array.from({ length: n }, (_, i) => arr[Math.floor(i * arr.length / n)]));
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim();
  // Same spelling for matching: lower case, Arabic letter variants joined.
  const norm = (s) => ' ' + String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064B-\u0652]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';

  // Every item from every source (the AI reads a sample; the counting uses them all).
  function allItems(D) {
    const all = [];
    const add = (arr, k) => (arr || []).forEach((x) => { const t = clean(x.text); if (t.length > 3) all.push({ k, text: t, u: x.u, n: norm(t) }); });
    add(D.suggest, 's'); add(D.freelance, 'f'); add(D.reviews, 'r'); add(D.questions, 'q');
    return all;
  }
  function sample(all) {
    const by = (k, n) => spread(all.filter((x) => x.k === k), n);
    return [...by('s', 80), ...by('f', 60), ...by('r', 80), ...by('q', 110)];
  }

  function verdict(c, score) {
    if (c.f >= 3 || c.r + c.q >= 10 || score >= 25) return ['strong', 'طلب قوي'];
    if (score >= 10) return ['mid', 'طلب متوسط'];
    return ['weak', 'طلب ضعيف'];
  }

  async function chat(m, system, user, format) {
    const r = await fetch(OLLAMA + '/api/chat', {
      method: 'POST',
      signal: AbortSignal.timeout(300000),
      body: JSON.stringify({
        model: m, stream: false, think: true, format,
        options: { num_ctx: 32768, temperature: 0.2, repeat_penalty: 1.1, num_predict: 12000 },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    try { return JSON.parse(j.message.content); } catch { throw new Error('bad-json (' + j.done_reason + ')'); }
  }

  async function problems({ field, country, D, model, onStatus }) {
    const m = await pickModel(model);
    if (!m) throw new Error('no-model');
    const all = allItems(D);
    const items = sample(all);
    if (items.length < 5) throw new Error('few-items');
    const NL = String.fromCharCode(10);
    const n = { s: 0, f: 0, r: 0, q: 0 };
    const lines = items.map((x) => x.k + ++n[x.k] + ': ' + x.text.slice(0, 200)).join(NL);
    onStatus && onStatus('الذكاء الاصطناعي (' + m + ') بيقرا ' + items.length + ' جملة من كلام الناس ويطلّع المشاكل…');
    const out = await chat(m, SYSTEM, 'Field: "' + field + '". Country: ' + country + '.' + NL + 'Items:' + NL + lines, SCHEMA);

    // Words that are everywhere (the field itself) say nothing: drop them.
    const fieldN = norm(field);
    const GENERAL = new Set(['free', 'online', 'best', 'app', 'apps', 'tool', 'tools', 'software', 'converter', 'download', 'top', 'new', 'how', 'help', 'need', 'مجاني', 'مجانا', 'اونلاين', 'برنامج', 'تطبيق', 'تحميل', 'افضل', 'موقع']);
    const common = (w) => GENERAL.has(w.trim()) || fieldN.includes(w) || all.filter((x) => x.n.includes(w)).length > all.length * 0.3;
    const probs = (out.problems || []).map((p) => ({
      title: String(p.title || '').trim(), need: String(p.need || '').trim(),
      who: String(p.who || '').trim(), often: p.often || '', pay: p.pay || '', payWhy: String(p.payWhy || '').trim(),
      kw: (p.kw || []).map((k) => String(k).replace(/\s+/g, ' ').trim().toLowerCase()).filter((k) => k.length > 2).slice(0, 3),
      words: [...new Set((p.words || []).map((w) => norm(w).trim()).filter((w) => w.length > 1))].filter((w) => !common(' ' + w + ' ') && !common(w)),
    })).filter((p) => p.title && p.words.length);

    // Each item counts once, for the problem whose words it contains most.
    const hits = probs.map(() => []);
    all.forEach((x) => {
      let best = -1, bn = 0;
      probs.forEach((p, i) => { const c = p.words.filter((w) => w.split(' ').every((v) => x.n.includes(' ' + v) || (/[^\x00-\x7f]/.test(v) && v.length > 3 && x.n.includes(v)))).length; if (c > bn) { bn = c; best = i; } });
      if (best >= 0) hits[best].push(x);
    });

    const res = probs.map((p, i) => {
      const c = { s: 0, f: 0, r: 0, q: 0 };
      hits[i].forEach((x) => c[x.k]++);
      const score = Math.round(c.s + c.f * 3 + c.r * 2 + c.q * 1.5);
      const [v, vText] = verdict(c, score);
      const ex = hits[i].slice().sort((a, b) => 'frqs'.indexOf(a.k) - 'frqs'.indexOf(b.k));
      return { title: p.title, need: p.need, who: p.who, often: p.often, pay: p.pay, payWhy: p.payWhy, kw: p.kw, words: p.words, c, score, v, vText, ex };
    }).filter((p) => p.ex.length >= 2).sort((a, b) => b.score - a.score);
    return { model: m, read: items.length, total: all.length, problems: res, raw: out.problems || [] };
  }

  // Is this a real project? Five signs, 100 points (same for the page and the daily job):
  // demand (Google searches) 30 · pain (complaints, questions) 20 · pay (paid jobs, ad prices, AI) 30 · how often 15 · easy competition 5.
  // kp = Keyword Planner numbers for the problem ({lo, hi, bid, low}) or null.
  function opp(p, kp) {
    const mid = kp ? Math.sqrt(Math.max(1, kp.lo) * Math.max(1, kp.hi)) : 0;
    const demand = kp ? Math.max(0, Math.min(30, Math.round((Math.log10(mid) - 1) * 6))) : Math.min(15, Math.round(p.c.s * 1.5));
    const pain = Math.min(20, p.c.r * 2 + p.c.q);
    const bid = kp && kp.bid != null ? kp.bid : 0;
    const pay = Math.min(15, p.c.f * 5) + Math.min(10, Math.round(bid * 3)) + ({ yes: 5, maybe: 2 }[p.pay] || 0);
    const use = { daily: 15, weekly: 10, monthly: 5 }[p.often] || 0;
    const comp = kp ? Math.round(kp.low * 5) : 0;
    const total = demand + pain + pay + use + comp;
    const real = total >= 55 && (p.c.f > 0 || bid >= 1 || p.pay === 'yes') && (p.often === 'daily' || p.often === 'weekly');
    return { total, demand, pain, pay, use, comp, kp, bid, real };
  }

  window.RadarAI = { models, pickModel, problems, opp, OLLAMA };
})();
