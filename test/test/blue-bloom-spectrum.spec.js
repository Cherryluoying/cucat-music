import { test, expect } from '@playwright/test';

test('blue-bloom spectrum, progress visualizer, cover cropper, cross-theme cover sync, immersive mode, font, mini-player, official link, and mobile layout work as designed', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sky:theme', JSON.stringify('blue-bloom'));
    const Proto = window.AnalyserNode?.prototype;
    if (Proto) {
      Proto.getByteFrequencyData = function (array) {
        const len = array.length;
        const nyquist = 22050;
        const peaks = [
          { freq: 115, amp: 95, width: 0.14 },
          { freq: 220, amp: 84, width: 0.13 },
          { freq: 460, amp: 78, width: 0.12 },
          { freq: 920, amp: 90, width: 0.11 },
          { freq: 1720, amp: 98, width: 0.11 },
          { freq: 3200, amp: 88, width: 0.11 },
        ];
        for (let i = 0; i < len; i += 1) {
          const freq = Math.max(20, (i / len) * nyquist);
          const logOct = Math.log2(freq / 60);
          let val = Math.max(45, 138 - logOct * 11);
          for (const p of peaks) {
            const d = Math.log2(freq / p.freq) / p.width;
            if (Math.abs(d) < 2.2) {
              val += p.amp * Math.exp(-0.5 * d * d);
            }
          }
          array[i] = Math.min(255, Math.max(0, Math.round(val)));
        }
      };
    }
  });

  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/listen?key=fixture-key');
  await page.locator('.album-card').filter({ hasText: '七里香' }).click();
  await page.locator('.track-row').filter({ hasText: '七里香' }).locator('.track-info').click();

  // Open full player from mini-player
  await page.locator('.mini-player .mini-track').click();
  const player = page.locator('.blue-bloom-visual-player');
  await expect(player).toBeVisible();

  const headphone = player.locator('.headphone-decoration');
  await expect(headphone).toBeVisible();
  await expect(headphone.locator('.headphone-inner-dots circle')).toHaveCount(22);

  // Seek to ~28% along progress bar
  const progressBox = await player.locator('.visual-progress').boundingBox();
  if (progressBox) {
    await page.mouse.click(
      progressBox.x + progressBox.width * 0.28,
      progressBox.y + progressBox.height * 0.5
    );
  }
  await page.waitForTimeout(400);
  const activeDotX = Number(
    await headphone.locator('.headphone-inner-dots circle').nth(3).getAttribute('cx')
  );

  // Verify HH:MM:SS:FF timecode format and no right-side total time
  await expect(player.locator('.visual-current-time')).toHaveText(/^\d{2}:\d{2}:\d{2}:\d{2}$/);
  await expect(player.locator('.visual-total-time')).toHaveCount(0);

  await headphone.screenshot({ path: 'test-results/blue-bloom-headphone-spectrum.png' });
  await player.locator('.visual-info-column').screenshot({ path: 'test-results/blue-bloom-progress.png' });
  await player.screenshot({ path: 'test-results/blue-bloom-full.png' });

  // Right-click cover to open popover menu and adjust a slider (verifies no IDB Proxy DataCloneError)
  const artwork = player.locator('.visual-album-artwork');
  await artwork.click({ button: 'right', position: { x: 80, y: 80 } });
  const coverMenu = artwork.locator('.visual-cover-menu');
  await expect(coverMenu).toBeVisible();
  await coverMenu.locator('input[type="range"]').first().fill('20');
  await artwork.screenshot({ path: 'test-results/blue-bloom-cover-menu.png' });
  await page.mouse.click(8, 8);
  await artwork.evaluate((element) => {
    element.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 100,
    }));
    element.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, pointerId: 3, pointerType: 'touch', clientX: 120, clientY: 100,
    }));
  });
  await page.waitForTimeout(600);
  await expect(coverMenu).toBeHidden();
  await artwork.evaluate((element) => {
    element.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, pointerId: 4, pointerType: 'touch', clientX: 100, clientY: 100,
    }));
  });
  await page.waitForTimeout(600);
  await expect(coverMenu).toBeVisible();
  await artwork.evaluate((element) => {
    element.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, pointerId: 4, pointerType: 'touch', clientX: 100, clientY: 100,
    }));
    element.dispatchEvent(new PointerEvent('click', { bubbles: true }));
  });
  await expect(coverMenu).toBeVisible();

  // Upload a custom cover image -> should open interactive 1:1 Cover Cropper dialog
  const redPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  await artwork.locator('input[type="file"]').setInputFiles({
    name: 'custom.png',
    mimeType: 'image/png',
    buffer: redPng,
  });

  const cropDialog = page.getByRole('dialog', { name: '裁切封面' });
  await expect(cropDialog).toBeVisible();
  await cropDialog.getByLabel('画面缩放').fill('1.5');
  await cropDialog.screenshot({ path: 'test-results/blue-bloom-cropper.png' });
  await cropDialog.getByRole('button', { name: '确认使用' }).click();
  await expect(cropDialog).toBeHidden();

  await expect(artwork.locator('> img')).toHaveAttribute('src', /^data:image\//);
  await expect(player.locator('.visual-background-image')).toHaveAttribute('src', /^data:image\//);

  // Test fullscreen immersive toggle button in Blue-Bloom
  const immersiveBtn = player.getByRole('button', { name: '沉浸式歌词全屏' });
  await expect(immersiveBtn).toBeVisible();
  await immersiveBtn.click();
  await expect(page.locator('.sky-app')).toHaveClass(/immersive/);
  await page.mouse.move(720, 20);
  await expect(page.locator('.sky-app')).toHaveClass(/top-controls-visible/);
  await player.getByRole('button', { name: '取消全屏' }).click();
  await expect(page.locator('.sky-app')).not.toHaveClass(/immersive/);

  // Open Settings -> check font & switch to Classic ('default') theme to verify cover is synced!
  await player.getByRole('button', { name: '设置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '播放器设置' });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('当前页歌词字体').selectOption('oppo');
  const appliedFont = await player.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(appliedFont).toContain('OPPO Sans');

  await dialog.getByRole('button', { name: '主题', exact: true }).click();
  const themeCopyWidth = await dialog
    .locator('.theme-choice-copy')
    .first()
    .evaluate((el) => el.getBoundingClientRect().width);
  expect(themeCopyWidth).toBeGreaterThan(140);

  // Switch to Classic theme and verify the uploaded cover is also active in Classic theme
  await dialog.locator('.theme-choice').filter({ hasText: '默认' }).click();
  await expect(page.locator('.lyrics-stage .record-artwork > img.cover')).toHaveAttribute('src', /^data:image\//);

  // Switch back to Blue-Bloom
  await dialog.locator('.theme-choice').nth(1).click();
  await dialog.getByRole('button', { name: '关闭设置' }).click();
  await expect(player).toBeVisible();

  // Pause and verify dots jump back to resting position & spectrum retracts, with 6 outline paths (3 per mirrored half)
  await player.getByRole('button', { name: '暂停', exact: true }).click();
  await expect(headphone.locator('.headphone-envelope-fill')).toHaveCount(0);
  await expect(headphone.locator('.headphone-outline-path')).toHaveCount(6);
  const idleDotX = Number(
    await headphone.locator('.headphone-inner-dots circle').nth(3).getAttribute('cx')
  );
  expect(Math.abs(activeDotX - idleDotX)).toBeGreaterThan(0.5);

  // Verify mobile layout (390x844): headphone hidden, progress bar + visualizer + lyrics visible
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(headphone).toBeHidden();
  await expect(player.locator('.visual-progress')).toBeVisible();
  await expect(player.locator('.progress-visualizer')).toBeVisible();
  await expect(player.locator('.visual-bottom-lyrics')).toBeVisible();
  await player.screenshot({ path: 'test-results/blue-bloom-mobile.png' });

  // Restore desktop viewport, close player, and verify mini-player icons are readable slate gray
  await page.setViewportSize({ width: 1440, height: 900 });
  await player.getByRole('button', { name: '返回音乐库' }).click();
  await expect(player).toBeHidden();
  const miniIconColor = await page
    .locator('.mini-player .transport .icon-button')
    .first()
    .evaluate((el) => getComputedStyle(el).color);
  expect(miniIconColor).toBe('rgb(133, 139, 156)');

  // Verify public share-card mode (/player/demo) renders '原音乐平台' next to top-left close button
  await page.route('**/api/v1/tracks/demo', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    await route.fulfill({
      response,
      json: { ...json, officialUrl: 'https://music.163.com/#/song?id=186016' },
    });
  });
  await page.goto('/player/demo');
  const publicPlayer = page.locator('.blue-bloom-visual-player');
  await expect(publicPlayer).toBeVisible();
  const officialLink = publicPlayer.getByRole('link', { name: '原音乐平台' });
  await expect(officialLink).toBeVisible();
  await expect(officialLink).toHaveAttribute('href', 'https://music.163.com/#/song?id=186016');
  await expect(officialLink).toHaveAttribute('target', '_blank');

  const closeBox = await publicPlayer.getByRole('button', { name: '收起歌词页' }).boundingBox();
  const linkBox = await officialLink.boundingBox();
  expect(linkBox.x).toBeGreaterThan(closeBox.x + closeBox.width);
  expect(linkBox.x - (closeBox.x + closeBox.width)).toBeLessThan(24);
  await publicPlayer.locator('.visual-player-controls').screenshot({
    path: 'test-results/blue-bloom-official-link.png',
  });

  expect(pageErrors).toEqual([]);
});
