// Builds data/cities.json.gz from GeoNames (CC BY 4.0, https://www.geonames.org/):
//   curl -O https://download.geonames.org/export/dump/cities15000.zip && unzip cities15000.zip
//   node scripts/build-cities.mjs path/to/cities15000.txt
// Each row: [name, countryCode, admin1, lat, lng, population, timeZone, searchTerms].
// searchTerms holds alternate names (all scripts, lowercased) so a search in
// Hebrew, Arabic, Cyrillic, Chinese... finds the city too.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const [input] = process.argv.slice(2);
if (!input) throw new Error('usage: node scripts/build-cities.mjs cities15000.txt');

const fold = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const rows = [];
for (const line of readFileSync(input, 'utf8').split('\n')) {
  if (!line) continue;
  const f = line.split('\t');
  const [, name, ascii, alternates, lat, lng, , , country, , admin1, , , , population, , , timeZone] = f;
  const terms = new Set([fold(name), fold(ascii)]);
  for (const a of alternates.split(',')) {
    // Skip codes and links that GeoNames mixes into alternate names.
    if (!a || a.length < 2 || a.length > 60 || a.startsWith('http') || /^[A-Z0-9]{2,5}$/.test(a)) continue;
    terms.add(fold(a));
    if (terms.size > 40) break;
  }
  rows.push([name, country, admin1, Number(lat), Number(lng), Number(population), timeZone, [...terms].join('|')]);
}
rows.sort((a, b) => b[5] - a[5]); // biggest first: searches return the likeliest city
writeFileSync('data/cities.json.gz', gzipSync(JSON.stringify(rows), { level: 9 }));
console.log(`${rows.length} cities`);
