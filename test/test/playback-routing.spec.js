import { test, expect } from '@playwright/test';

async function useTestAudio(page) {
  const tone = await (await page.request.get('/audio.wav')).body();
  for (let i = 44; i < tone.length; i += 2) {
    tone.writeInt16LE(Math.round(6000 * Math.sin((i - 44) * Math.PI * 220 / 8000)), i);
  }
  await page.route(/\/internal\/library\/(play|stream)\/|\/audio\.wav$/, route => {
    const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range || '');
    const start = Number(range?.[1] || 0);
    const end = Math.min(Number(range?.[2] || tone.length - 1), tone.length - 1);
    return route.fulfill({
      status: range ? 206 : 200,
      contentType: 'audio/wav',
      headers: {
        'Accept-Ranges': 'bytes',
        ...(range && { 'Content-Range': `bytes ${start}-${end}/${tone.length}` }),
      },
      body: tone.subarray(start, end + 1),
    });
  });
  await page.addInitScript(() => {
    window.playbackStats = { loads: 0, pauses: 0, graphCount: 0, samples: 0 };
    for (const [name, field] of [['loadstart', 'loads'], ['pause', 'pauses']]) {
      document.addEventListener(name, e => {
        if (e.target.tagName === 'AUDIO') window.playbackStats[field]++;
      }, true);
    }
    const create = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createMediaElementSource = function (audio) {
      window.playbackStats.graphCount++;
      return create.call(this, audio);
    };
    const sample = AnalyserNode.prototype.getByteFrequencyData;
    AnalyserNode.prototype.getByteFrequencyData = function (bins) {
      sample.call(this, bins);
      if (bins.some(value => value > 0)) window.playbackStats.samples++;
    };
  });
}

async function openThemes(page) {
  await page.locator('button[aria-label="打开设置"]:visible, button[aria-label="设置"]:visible').first().click();
  await page.getByRole('button', { name: '主题', exact: true }).click();
}

async function switchThemesWhilePlaying(page) {
  await expect.poll(() => page.evaluate(() => window.playbackStats.samples)).toBeGreaterThan(0);
  const start = await page.evaluate(() => ({ ...window.playbackStats }));
  for (const name of ['情书', '蓝花回声']) {
    await page.locator('.theme-choice').filter({ hasText: name }).click();
    const samples = await page.evaluate(() => window.playbackStats.samples);
    await expect.poll(() => page.evaluate(() => window.playbackStats.samples)).toBeGreaterThan(samples);
  }
  const end = await page.evaluate(() => window.playbackStats);
  expect(end).toMatchObject({ loads: start.loads, pauses: start.pauses, graphCount: 1 });
}

test('library stream lasts for the track across theme changes and lyric page close', async ({ page }) => {
  await useTestAudio(page);
  await page.addInitScript(() => localStorage.setItem('sky:theme', JSON.stringify('blue-bloom')));
  await page.goto('/listen?key=fixture-key');
  await page.locator('.album-card').first().click();
  const rows = page.locator('.track-row');
  await rows.first().locator('.track-number').click();
  const audio = page.locator('audio');
  await expect(audio).toHaveAttribute('src', /\/stream\//);
  await page.getByRole('button', { name: '显示歌词' }).click();
  await openThemes(page);
  await switchThemesWhilePlaying(page);
  await page.locator('.theme-choice').filter({ hasText: 'Apple Music' }).click();
  await page.getByRole('button', { name: '关闭设置' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.player-sheet')).toHaveCount(0);
  await expect(audio).toHaveAttribute('src', /\/stream\//);
  await expect.poll(() => audio.evaluate(a => !a.paused)).toBe(true);
  await audio.dispatchEvent('ended');
  await expect(rows.nth(1)).toHaveClass(/current/);
  await expect(audio).toHaveAttribute('src', /\/play\//);
  await expect.poll(() => audio.evaluate(a => a.currentTime)).toBeGreaterThan(0);
  await audio.evaluate(a => { a.currentTime = 8; });
  await expect.poll(() => audio.evaluate(a => a.currentTime)).toBeGreaterThanOrEqual(8);
  await openThemes(page);
  await page.locator('.theme-choice').filter({ hasText: '情书' }).click();
  await expect(audio).toHaveAttribute('src', /\/stream\//);
  await expect.poll(() => audio.evaluate(a => !a.paused && a.currentTime >= 8)).toBe(true);
});

test('AstrBot theme switches keep the server audio playing and producing samples', async ({ page }) => {
  await useTestAudio(page);
  await page.goto('/player/demo');
  await page.getByRole('button', { name: '播放', exact: true }).first().click();
  await openThemes(page);
  await page.locator('.theme-choice').filter({ hasText: '蓝花回声' }).click();
  await switchThemesWhilePlaying(page);
  await expect(page.locator('audio')).toHaveAttribute('src', /\/audio\.wav$/);
});

test('Apple Music opens fullscreen menu by secondary click or stationary touch', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sky:theme', JSON.stringify('apple-music')));
  await page.goto('/player/demo');
  const player = page.locator('.apple-music-player');
  await player.click({ button: 'right', position: { x: 50, y: 90 } });
  await page.getByRole('menuitem', { name: '进入全屏' }).click();
  await expect(player).toHaveClass(/immersive/);
  const touch = { pointerType: 'touch', pointerId: 8, isPrimary: true, clientX: 75, clientY: 80 };
  await player.dispatchEvent('pointerdown', touch);
  await player.dispatchEvent('pointermove', { ...touch, clientY: 120 });
  await page.waitForTimeout(600);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await player.dispatchEvent('pointerdown', touch);
  const exit = page.getByRole('menuitem', { name: '退出全屏' });
  await expect(exit).toBeVisible();
  await player.dispatchEvent('pointerup', touch);
  await exit.click();
  await expect(player).not.toHaveClass(/immersive/);
});
