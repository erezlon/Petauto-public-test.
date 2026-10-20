// Writes i18n/en.source.json: the English strings translators work from.
//   node scripts/export-strings.mjs
// (Bundles src/i18n.ts with esbuild; the Vite-only import.meta.glob is stubbed out.)
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const out = await build({
  entryPoints: ['src/i18n.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  plugins: [
    {
      name: 'no-glob',
      setup(b) {
        b.onLoad({ filter: /i18n\.ts$/ }, (args) => ({
          contents: readFileSync(args.path, 'utf8').replace(/import\.meta\.glob<[^>]*>\([^)]*\)/, '({})'),
          loader: 'ts',
        }));
      },
    },
  ],
});
const mod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
writeFileSync('i18n/en.source.json', JSON.stringify(mod.STRINGS.en, null, 2) + '\n');
console.log('keys:', Object.keys(mod.STRINGS.en).length);
