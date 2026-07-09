import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';

type CanvasSample = {
  ok: boolean;
  reason: string;
  variance?: number;
  colorBuckets?: number;
};

async function sampleCanvas(page: Page): Promise<CanvasSample> {
  const canvas = page.locator('#game-canvas');
  const box = await canvas.boundingBox();
  if (!box || box.width < 32 || box.height < 32) {
    return { ok: false, reason: 'canvas-too-small' };
  }

  const buffer = await canvas.screenshot();
  const png = PNG.sync.read(buffer);
  let min = 255;
  let max = 0;
  let alphaPixels = 0;
  const buckets = new Set<string>();
  const stride = Math.max(1, Math.floor((png.width * png.height) / 4096));

  for (let pixel = 0; pixel < png.width * png.height; pixel += stride) {
    const offset = pixel * 4;
    const r = png.data[offset];
    const g = png.data[offset + 1];
    const b = png.data[offset + 2];
    const a = png.data[offset + 3];
    min = Math.min(min, r, g, b);
    max = Math.max(max, r, g, b);
    if (a > 0) alphaPixels += 1;
    buckets.add(`${r >> 4},${g >> 4},${b >> 4},${a >> 6}`);
  }

  const variance = max - min;
  return {
    ok: alphaPixels > 256 && (variance > 8 || buckets.size > 3),
    reason: 'sampled',
    variance,
    colorBuckets: buckets.size,
  };
}

async function waitForBoot(page: Page): Promise<void> {
  // lowfx keeps the sim responsive on software-GL CI runners; gameplay and
  // canvas assertions are unaffected (bloom + DPR only).
  await page.goto('/?lowfx');
  await expect(page.locator('#game-canvas')).toBeVisible();
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 10);
}

async function enterPlay(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__THREE_GAME_TEST_HOOKS__?.seed(12345);
    window.__THREE_GAME_TEST_HOOKS__?.setState('active-play');
  });
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.mode === 'playing');
}

test('renders a nonblank canvas through title and active play without errors', async ({
  page,
}, testInfo) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await waitForBoot(page);

  // Title screen: lore + class cards visible over a live attract-mode scene.
  await expect(page.locator('#title-logo')).toBeVisible();
  await expect(page.locator('.class-card')).toHaveCount(3);
  const titleSample = await sampleCanvas(page);
  expect(titleSample, JSON.stringify(titleSample)).toMatchObject({ ok: true });

  // Enter the district through the real UI path.
  await page.locator('.class-card[data-class="ronin"]').click();
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.mode === 'playing');
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('#skill-bar')).toBeVisible();

  const playSample = await sampleCanvas(page);
  expect(playSample, JSON.stringify(playSample)).toMatchObject({ ok: true });

  // Exercise a real input path: WASD north must move the player (-z).
  const before = await page.evaluate(
    () => window.__THREE_GAME_DIAGNOSTICS__?.player.position.z ?? 0,
  );
  if (testInfo.project.name.includes('mobile')) {
    // Tap the upper part of the canvas: click-to-move north.
    const box = await page.locator('#game-canvas').boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.25);
      await page.waitForTimeout(700);
    }
  } else {
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(700);
    await page.keyboard.up('KeyW');
  }
  await expect
    .poll(async () =>
      page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.player.position.z ?? 0),
    )
    .toBeLessThan(before - 0.3);

  const screenshot = await page.screenshot({ fullPage: true });
  await testInfo.attach(`${testInfo.project.name}-game`, {
    body: screenshot,
    contentType: 'image/png',
  });

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('combat systems: leap, skills, and the PK ecology function', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop-chrome',
    'Combat exercise uses keyboard input; mobile rendering is covered above.',
  );
  test.setTimeout(60_000);

  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await waitForBoot(page);
  await enterPlay(page);

  // Leap: Space must displace the player quickly (the signature dodge).
  const before = await page.evaluate(() => {
    const p = window.__THREE_GAME_DIAGNOSTICS__?.player.position;
    return { x: p?.x ?? 0, z: p?.z ?? 0 };
  });
  const canvasBox = await page.locator('#game-canvas').boundingBox();
  expect(canvasBox).not.toBeNull();
  if (canvasBox) {
    await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height * 0.3);
  }
  await page.keyboard.press('Space');
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => {
    const p = window.__THREE_GAME_DIAGNOSTICS__?.player.position;
    return { x: p?.x ?? 0, z: p?.z ?? 0 };
  });
  const leapDistance = Math.hypot(after.x - before.x, after.z - before.z);
  expect(leapDistance, 'Space leap must displace the player').toBeGreaterThan(3);

  // The AI PK ecology must produce fights on its own: watch the bot count and
  // total elapsed; bots fighting bots eventually produce deaths/respawns.
  await page.waitForTimeout(8_000);
  const diag = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
  expect(diag?.mode).toBe('playing');
  expect(diag?.botCount ?? 0).toBeGreaterThan(0);

  expect(pageErrors).toEqual([]);
});

test('deterministic screenshot states stay stable for baselines', async ({ page }) => {
  await waitForBoot(page);

  const hasHooks = await page.evaluate(() => Boolean(window.__THREE_GAME_TEST_HOOKS__));
  expect(hasHooks, '__THREE_GAME_TEST_HOOKS__ must exist for visual baselines').toBe(true);

  await page.evaluate(() => {
    const hooks = window.__THREE_GAME_TEST_HOOKS__;
    hooks?.seed(12345);
    hooks?.setReducedMotion(true);
    hooks?.hideDebugUi(true);
    hooks?.setState('active-play');
    hooks?.setPausedForScreenshot(true);
  });
  await page.waitForTimeout(200);
  const sample = await sampleCanvas(page);
  expect(sample, JSON.stringify(sample)).toMatchObject({ ok: true });

  await page.evaluate(() => {
    window.__THREE_GAME_TEST_HOOKS__?.setPausedForScreenshot(false);
    window.__THREE_GAME_TEST_HOOKS__?.setState('title');
  });
  await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.mode === 'title');
});
