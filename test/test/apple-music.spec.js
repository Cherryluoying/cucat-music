import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const limeLyrics = readFileSync(new URL('../../Lime - Heat Waves.lrc', import.meta.url), 'utf8');

test('Apple Music displays all timed romanization syllables and applies lyric weights', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sky:theme', JSON.stringify('apple-music')));
  await page.route('**/api/v1/tracks/demo', async (route) => {
    const response = await route.fetch();
    const track = await response.json();
    track.lyrics = limeLyrics;
    await route.fulfill({ json: track });
  });

  await page.goto('/player/demo');
  const subtitleControls = page.locator('.apple-music-subtitle-controls button');
  await subtitleControls.nth(1).click();
  const romanWords = page.locator('[class*="_romanWord"]');
  await expect.poll(() => romanWords.count()).toBeGreaterThan(0);
  await expect.poll(async () => (await romanWords.allTextContents()).join('').replace(/\s/g, ''))
    .toContain('hikaridasuroodo');

  const weights = await page.locator('.official-amll-mount').evaluate((mount) => {
    mount.style.setProperty('--amll-current-weight', '800');
    mount.style.setProperty('--amll-other-weight', '400');
    const mainLine = [...mount.querySelectorAll('[class*="_lyricLineWrapper"]:not([class*="_active"]) [class*="_lyricMainLine"]')][0]
      || mount.querySelector('[class*="_lyricMainLine"]');
    const wrapper = mainLine.closest('[class*="_lyricLineWrapper"]');
    wrapper.classList.remove('FmKaba_active');
    mainLine.classList.remove('FmKaba_active');
    const otherWeight = getComputedStyle(mainLine).fontWeight;
    mount.style.setProperty('--amll-other-weight', '600');
    const updatedOtherWeight = getComputedStyle(mainLine).fontWeight;
    wrapper.classList.add('FmKaba_active');
    return {
      currentWeight: getComputedStyle(mainLine).fontWeight,
      otherWeight,
      updatedOtherWeight,
      synthesis: getComputedStyle(mainLine).fontSynthesis,
    };
  });
  expect(weights.otherWeight).toBe('400');
  expect(weights.updatedOtherWeight).toBe('600');
  expect(weights.currentWeight).toBe('800');
  expect(weights.synthesis).toContain('weight');
});

test('Apple Music theme renders the complete player and AMLL lyric modes', async ({ page, browser }) => {
  await page.addInitScript(() => localStorage.setItem('sky:theme', JSON.stringify('apple-music')));
  await page.route('**/api/v1/tracks/demo', async (route) => {
    const response = await route.fetch();
    const track = await response.json();
    track.lyrics = limeLyrics;
    await route.fulfill({ json: track });
  });

  await page.goto('/player/demo');
  await expect(page.locator('.apple-music-player')).toBeVisible();
  await expect(page.locator('.apple-music-player canvas').first()).toBeAttached();
  await expect(page.locator('[class$="_cover"]').first()).toBeVisible();
  const backgroundBox = await page.locator('.apple-music-player canvas').first().boundingBox();
  const playerBox = await page.locator('.apple-music-player').boundingBox();
  expect(Math.abs(backgroundBox.width - playerBox.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(backgroundBox.height - playerBox.height)).toBeLessThanOrEqual(1);
  await expect.poll(() => page.locator('[class*="_lyricLineWrapper"]').count()).toBeGreaterThan(0);

  await page.getByRole('button', { name: '音' }).click();
  await page.getByRole('slider', { name: '播放进度' }).fill('16');
  await expect(page.locator('[class*="_romanWord"]').filter({ hasText: /\S/ }).first()).toBeVisible();

  await page.getByRole('button', { name: '进入全屏' }).click();
  await expect(page.locator('.apple-music-player')).toHaveClass(/immersive/);
  await expect(page.locator('.apple-music-subtitle-controls')).toHaveCount(0);

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const mobilePage = await mobileContext.newPage();
    await mobilePage.addInitScript(() => localStorage.setItem('sky:theme', JSON.stringify('apple-music')));
    await mobilePage.route('**/api/v1/tracks/demo', async (route) => {
      const response = await route.fetch();
      const track = await response.json();
      track.lyrics = limeLyrics;
      await route.fulfill({ json: track });
    });
    await mobilePage.goto('/player/demo');
    await expect(mobilePage.locator('.apple-music-player')).toHaveClass(/vertical-layout/);
    const mobileCover = mobilePage.locator('[class$="_cover"]').first();
    await expect(mobileCover).toBeVisible();
    await expect.poll(() => mobilePage.locator('[class*="_lyricLineWrapper"]').count()).toBeGreaterThan(0);
    await expect(mobilePage.locator('.apple-music-subtitle-controls')).toBeVisible();
    await mobileCover.click();
    await expect(mobilePage.locator('.apple-music-subtitle-controls')).toBeHidden();
    await expect.poll(async () => (await mobileCover.boundingBox())?.width || 0)
      .toBeGreaterThan(220);
    await mobilePage.getByRole('button', { name: '音' }).tap();
    await mobilePage.getByRole('slider', { name: '播放进度' }).fill('16');
    await expect(mobilePage.locator('[class*="_romanWord"]').filter({ hasText: /\S/ }).first()).toBeVisible();
    await mobilePage.getByRole('button', { name: '进入全屏' }).tap();
    await expect(mobilePage.locator('.apple-music-player')).toHaveClass(/immersive/);
    await expect(mobilePage.locator('.apple-music-subtitle-controls')).toHaveCount(0);
    expect(await mobilePage.locator('.apple-music-player').evaluate((element) =>
      element.scrollWidth <= element.clientWidth
    )).toBe(true);
  } finally {
    await mobileContext.close();
  }
});
