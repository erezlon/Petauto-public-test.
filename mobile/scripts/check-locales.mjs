// Checks every src/locales/<code>.json against i18n/en.source.json:
// same keys, same array lengths, the same {placeholders}, no empty strings.
//   node scripts/check-locales.mjs [code ...]
import { readdirSync, readFileSync } from 'node:fs';

const en = JSON.parse(readFileSync('i18n/en.source.json', 'utf8'));
const holes = (s) =>
  [...s.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join(',');
const only = process.argv.slice(2);
let bad = 0;
for (const file of readdirSync('src/locales').filter((f) => f.endsWith('.json'))) {
  const code = file.replace(/\.json$/, '');
  if (only.length && !only.includes(code)) continue;
  const problems = [];
  let tr;
  try {
    tr = JSON.parse(readFileSync(`src/locales/${file}`, 'utf8'));
  } catch (e) {
    problems.push(`not JSON: ${e.message}`);
  }
  const walk = (a, b, path) => {
    if (Array.isArray(a)) {
      if (!Array.isArray(b) || b.length !== a.length) return problems.push(`${path}: list of ${a.length} expected`);
      a.forEach((x, i) => walk(x, b[i], `${path}[${i}]`));
    } else if (a && typeof a === 'object') {
      if (!b || typeof b !== 'object') return problems.push(`${path}: table expected`);
      for (const k of Object.keys(a)) walk(a[k], b[k], path ? `${path}.${k}` : k);
      for (const k of Object.keys(b)) if (!(k in a)) problems.push(`${path ? `${path}.` : ''}${k}: not in English`);
    } else if (typeof b !== 'string' || !b.trim()) {
      problems.push(`${path}: missing`);
    } else if (holes(a) !== holes(b)) {
      problems.push(`${path}: placeholders {${holes(a)}} expected, got {${holes(b)}}`);
    }
  };
  if (tr) walk(en, tr, '');
  if (problems.length) {
    bad++;
    console.log(`${code}: ${problems.length} problem(s)\n  ${problems.slice(0, 15).join('\n  ')}`);
  } else console.log(`${code}: ok`);
}
process.exit(bad ? 1 : 0);
