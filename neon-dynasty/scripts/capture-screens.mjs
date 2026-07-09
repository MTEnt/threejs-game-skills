// Capture full-FX evidence screenshots against a running dev server.
// Usage: node scripts/capture-screens.mjs [baseUrl] [outDir]
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5188';
const outDir = process.argv[3] ?? 'docs/screenshots';
mkdirSync(outDir, { recursive: true });

const executablePath = existsSync('/opt/pw-browsers/chromium')
  ? '/opt/pw-browsers/chromium'
  : undefined;

const browser = await chromium.launch({ executablePath });

async function shoot(name, viewport, actions) {
  const page = await browser.newPage({ viewport });
  await page.goto(baseUrl);
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 10, null, {
    timeout: 60_000,
  });
  await actions(page);
  await page.screenshot({ path: `${outDir}/${name}.png`, fullPage: true });
  console.log(`captured ${outDir}/${name}.png`);
  await page.close();
}

const enterPlay = async (page, klass = 'ronin') => {
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.seed(4207));
  await page.locator(`.class-card[data-class="${klass}"]`).click();
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.mode === 'playing', null, {
    timeout: 60_000,
  });
};

await shoot('title-desktop', { width: 1280, height: 720 }, async () => {});

await shoot('combat-desktop', { width: 1280, height: 720 }, async (page) => {
  await enterPlay(page, 'ronin');
  // Stage at the plaza where the PK ecology brawls, then join with the surge.
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.setState('complete'));
  await page.waitForTimeout(6_000);
  await page.keyboard.press('KeyF').catch(() => {});
  await page.waitForTimeout(2_800); // let the slam flash settle before the shot
});

await shoot('seraph-desktop', { width: 1280, height: 720 }, async (page) => {
  await enterPlay(page, 'seraph');
  await page.waitForTimeout(6_000);
});

await shoot('combat-mobile', { width: 412, height: 915 }, async (page) => {
  await enterPlay(page, 'vector');
  await page.waitForTimeout(7_000);
});

await browser.close();
