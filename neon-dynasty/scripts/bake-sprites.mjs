// Drive the in-browser sprite baker and save sheets + manifest to public/sprites.
// Usage: node scripts/bake-sprites.mjs [baseUrl]   (dev server must be running)
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5188';
const outDir = 'public/sprites';
mkdirSync(outDir, { recursive: true });

const executablePath = existsSync('/opt/pw-browsers/chromium')
  ? '/opt/pw-browsers/chromium'
  : undefined;

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
page.on('console', (m) => console.log('[baker]', m.text()));
page.on('pageerror', (e) => console.error('[baker:error]', e.message));

await page.goto(`${baseUrl}/baker.html`);
await page.waitForFunction(() => typeof window.bakeAll === 'function', null, { timeout: 30_000 });

console.log('baking (software GL — this takes a few minutes)…');
const { sheets } = await page.evaluate(() => window.bakeAll());

const manifest = {};
for (const sheet of sheets) {
  const dataUrl = await page.evaluate((name) => window.getSheet(name), sheet.name);
  if (!dataUrl) {
    console.warn(`missing sheet data for ${sheet.name}`);
    continue;
  }
  const base64 = dataUrl.split(',')[1];
  writeFileSync(`${outDir}/${sheet.name}.png`, Buffer.from(base64, 'base64'));
  const { name, ...meta } = sheet;
  manifest[name] = meta;
  console.log(`saved ${outDir}/${sheet.name}.png (${meta.frames}f x ${meta.directions}d)`);
}
writeFileSync(`${outDir}/manifest.json`, JSON.stringify(manifest, null, 2));
console.log(`manifest: ${Object.keys(manifest).length} sheets`);

await browser.close();
