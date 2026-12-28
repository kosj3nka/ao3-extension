// Build script — produces Chrome and Firefox packages in dist/
// Usage: node build.js

const { execSync } = require('child_process');
const fs   = require('fs');
const path = require('path');

const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
const { version } = manifest;

console.log(`Building AO3 Enhancer v${version}…\n`);

const EXCLUDE = new Set([
  'build.js', 'build-safari.sh', 'dist', '.git', '.gitignore', 'docs', 'tests',
  'node_modules', '.github', '.web-ext-artifacts'
]);

if (!fs.existsSync('dist')) fs.mkdirSync('dist', { recursive: true });

// ── Chrome: PowerShell Compress-Archive ───────────────────────────────────
const chromeOut = path.resolve('dist', `ao3e-chrome-${version}.zip`);
if (fs.existsSync(chromeOut)) fs.unlinkSync(chromeOut);

const items = fs.readdirSync('.').filter(f => !EXCLUDE.has(f));

// Write a temp .ps1 so we avoid all cmd.exe quoting issues
const ps1 = path.resolve('dist', '_chrome-build.ps1');
fs.writeFileSync(ps1, [
  `$items = @(${items.map(f => `'${f.replace(/'/g, "''")}'`).join(', ')})`,
  `Compress-Archive -Path $items -DestinationPath '${chromeOut.replace(/'/g, "''")}' -Force`
].join('\n'));

execSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${ps1}"`, { stdio: 'inherit' });
fs.unlinkSync(ps1);
console.log(`✓ Chrome  → dist/ao3e-chrome-${version}.zip`);

// ── Firefox: web-ext build (also validates against Firefox rules) ──────────
const ignoreArgs = [...EXCLUDE]
  .map(f => `--ignore-files="${f}"`)
  .join(' ');

execSync(
  `web-ext build --source-dir=. --artifacts-dir=dist --filename="ao3e-firefox-${version}.zip" --overwrite-dest ${ignoreArgs}`,
  { stdio: 'inherit' }
);
console.log(`✓ Firefox → dist/ao3e-firefox-${version}.zip`);

console.log('\nDone!');
