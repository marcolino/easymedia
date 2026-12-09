const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'src');
const sync = process.argv.includes('--sync');
const prune = process.argv.includes('--prune');
const dryRun = process.argv.includes('--dry-run');
const verbose = process.argv.includes('--verbose');

if (sync && prune)
  throw new Error('Use --sync and --prune separately');

const overrides = require('../src/locales/translation-overrides.json');

const keys = new Set();

function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true })
    .flatMap(entry => {
      const file = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        return entry.name === 'locales' ? [] : sourceFiles(file);
      }

      return /\.(js|cjs|mjs|html)$/.test(entry.name)
        ? [file]
        : [];
    });
}

const sources = sourceFiles(root).map(file =>
  fs.readFileSync(file, 'utf8')
);

// Extract explicit translation calls and HTML attributes.
for (const source of sources) {
  for (const m of source.matchAll(
    /\bt\(\s*(['"])(.*?)\1\s*[,)]|data-i18n(?:-title)?="([^"]+)"/g
  )) {
    keys.add(m[2] || m[3]);
  }
}

// Preserve existing keys referenced indirectly in source code.
const english = require('../src/locales/en.json');

for (const key of Object.keys(english)) {
  if (sources.some(source => source.includes(key))) {
    keys.add(key);
  }
}

// Explicit conditional translation keys.
for (const key of ['TV', 'Radio', 'Exit EasyTV']) {
  keys.add(key);
}

const placeholders = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
let errors = 0;
for (const lang of ['en', 'it', 'fr', 'de']) {
  const file = path.join(root, 'locales', lang + '.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const key of keys) {
    if (!Object.hasOwn(data, key)) {
      if (sync)
        data[key] = key.replace(/^\[[^\]]+\]\s*/, '');
      else {
        console.error(lang, 'missing:', key);
        errors++;
        continue;
      }
    }
    if (Object.hasOwn(overrides[lang] || {}, key) && data[key] !== overrides[lang][key]) {
      if (sync) data[key] = overrides[lang][key];
      else { console.error(lang, 'override mismatch:', key); errors++; }
    }
    if (typeof data[key] !== 'string' || !data[key].trim() || placeholders(key) !== placeholders(data[key])) {
      console.error(lang, 'invalid:', key);
      errors++;
    }
    else if (
      verbose &&
      lang !== 'en' &&
      data[key] === key &&
      overrides[lang]?.[key] !== key
    ) {
      console.warn(lang, 'identical to English (review):', key);
    }
  }
  for (const key of Object.keys(data)) {
    if (keys.has(key))
      continue;
    if (verbose || prune) {
      console.warn(
        lang,
        prune
          ? (dryRun ? 'would remove:' : 'removing:')
          : 'possibly unused:',
        key
      );
    }
    if (prune && !dryRun)
      delete data[key];
  }
  if ((sync || prune) && !dryRun)
    fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.keys(data).sort().map(key => [key, data[key]])), null, 2) + '\n');
}
process.exitCode = errors ? 1 : 0;
