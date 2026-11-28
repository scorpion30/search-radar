// Runs backend/Code.gs locally with small stand-ins for the Apps Script services (fetch through curl),
// so the data functions can be tested without deploying. Usage: node tools/gas-local.mjs <action> <q> <gl> <hl> [out.json]
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

const curl = (u, h) => {
  try {
    const args = ['-s', '-L', '--max-time', '20', '-w', '\n%{http_code}', u];
    Object.entries(h || {}).forEach(([k, v]) => args.unshift('-H', `${k}: ${v}`));
    const out = execFileSync('curl', args, { maxBuffer: 64 << 20 }).toString();
    const i = out.lastIndexOf('\n');
    return { code: Number(out.slice(i + 1)), body: out.slice(0, i) };
  } catch { return { code: 0, body: '' }; }
};
const resp = (r) => ({ getResponseCode: () => r.code, getContentText: () => r.body });
const ctx = {
  UrlFetchApp: {
    fetchAll: (reqs) => reqs.map((q) => resp(curl(q.url, q.headers))),
    fetch: (u) => resp(curl(u)),
  },
  CacheService: { getScriptCache: () => ({ get: () => null, put: () => {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'PASS' ? 'local' : null) }) },
  ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  XmlService: null,
  console,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../backend/Code.gs', import.meta.url), 'utf8'), ctx);
const [action = 'suggest', q = 'invoice', gl = 'AE', hl = 'en', outFile] = process.argv.slice(2);
const res = JSON.parse(ctx.handle_({ action, q, gl, hl, key: 'local' }).s);
if (outFile) fs.writeFileSync(outFile, JSON.stringify(res));
const n = res.items ? res.items.length : 0;
console.log(action, res.ok ? 'ok' : res.error, 'items:', n, res.totals ? JSON.stringify(res.totals) : '', res.apps ? 'apps:' + res.apps.length : '');
