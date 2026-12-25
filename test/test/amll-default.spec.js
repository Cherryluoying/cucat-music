import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('default theme uses AMLL lyric rendering with translation, romanization and seek', async ({ page }) => {
  await page.route('**/api/v1/tracks/demo', async route => {
    const response = await route.fetch();
    await route.fulfill({
      json: {
        ...await response.json(),
        lyrics: readFileSync(new URL('../../Lime - Heat Waves.lrc', import.meta.url), 'utf8'),
      },
    });
  });

  await page.goto('/player/demo');
  await page.evaluate(() => {
    const audio = document.querySelector('audio');
    Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => 16.5 });
    audio.dispatchEvent(new Event('timeupdate'));
  });
  const player = page.locator('.amll-lyrics .amll-lyric-player');
  await expect(player).toBeVisible();
  await expect(page.locator('.lyric-line')).toHaveCount(0);
  await expect(player.locator('[class*="_lyricLine_"]').or(player.locator('[class*="_lyricLine"]'))).not.toHaveCount(0);

  const translationButton = page.locator('.subtitle-toggle-btn[title="显示/隐藏翻译"]');
  const romanButton = page.locator('.subtitle-toggle-btn[title="显示/隐藏罗马音"]');
  await expect(player.locator('.jqHJJW_lyricSubLine').filter({ hasText: /\S/ }).first()).toBeVisible();

  await romanButton.click();
  await expect(player.locator('.jqHJJW_romanWord').first()).toBeVisible();

  await player.locator('.jqHJJW_lyricLineWrapper').first().click();
  await expect.poll(() => page.locator('audio').evaluate(audio => audio.currentTime)).toBeGreaterThan(15);
});
