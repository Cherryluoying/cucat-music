import {
  test,
  expect
} from '@playwright/test';

test('phone browsing mini shows spinning disc and song info, lyric page restores full controls', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    hasTouch: true, isMobile: true,
  });
  const page = await context.newPage();
  const mini = page.locator('.mini-player');
  try {
    await page.goto('/listen?key=fixture-key');
    await page.locator('.album-card').filter({ hasText: '七里香' }).tap();
    await page.locator('.track-row').filter({ hasText: '七里香' }).locator('.track-info').tap();
    await expect(page.locator('.player-sheet')).toBeHidden();
    await expect(mini.locator('.mini-song')).toBeVisible();
    await expect(mini.locator('.mini-track strong')).toHaveText('七里香');
    await expect(mini.locator('.mini-track small')).toHaveText('周杰伦');
    await expect(mini.locator('.mini-disc')).toHaveCSS('animation-play-state', 'running');
    await expect(mini.locator('.transport button:visible')).toHaveCount(2);
    await expect(mini.locator('.mini-extras')).toBeHidden();
    await expect(mini.getByLabel('上一首', { exact: true })).toBeHidden();
    await expect(mini.getByLabel('下一首', { exact: true })).toBeHidden();
    await mini.getByLabel('暂停', { exact: true }).tap();
    await expect(mini.locator('.mini-disc')).toHaveCSS('animation-play-state', 'paused');
    await expect(page.locator('.player-sheet')).toBeHidden();
    await mini.getByLabel('播放列表', { exact: true }).tap();
    await expect(page.locator('.queue-panel')).toBeVisible();
    await page.getByLabel('关闭播放列表', { exact: true }).tap();
    await page.setViewportSize({ width: 320, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(mini.getByLabel('播放列表', { exact: true })).toBeInViewport();
    await page.screenshot({ path: 'test-results/phone-compact-mini.png' });
    await mini.locator('.mini-track').tap();
    await expect(page.locator('.sky-app')).toHaveClass(/player-open/);
    await expect(mini.locator('.mini-song')).toBeHidden();
    await expect(mini.locator('.transport button:visible')).toHaveCount(5);
    await expect(mini.getByLabel('显示歌词', { exact: true })).toBeVisible();
    await expect(mini.getByLabel('沉浸式歌词全屏', { exact: true })).toBeVisible();
    await expect(mini.getByLabel('调整音量', { exact: true })).toBeVisible();
    await page.waitForTimeout(550);
    await page.screenshot({ path: 'test-results/phone-full-mini.png' });
    await mini.getByLabel('显示歌词', { exact: true }).tap();
    await expect(page.locator('.sky-app')).not.toHaveClass(/player-open/);
    await expect(mini.locator('.mini-song')).toBeVisible();
    await page.getByLabel('返回主页', { exact: true }).tap();
    await expect(mini.locator('.mini-song')).toBeVisible();
    await expect(mini.locator('.transport button:visible')).toHaveCount(2);
  } finally {
    await context.close();
  }
});

test('desktop and hybrid computers retain top/bottom lyric fading and motion', async ({ page }) => {
  // Model a mouse-first computer that also advertises a secondary touchscreen.
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = query => query === '(any-pointer:coarse)'
      ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} }
      : original(query);
  });
  await page.goto('/player/demo');
  await expect(page.locator('.sky-app')).not.toHaveClass(/light-effects/);
  const scroll = page.locator('.lyric-scroll');
  await expect(scroll).toHaveCSS('mask-image', /linear-gradient/);
  expect(await page.locator('.lyric-original').first().evaluate(el => getComputedStyle(el).transitionProperty)).toContain('transform');
  await page.getByLabel('沉浸式歌词全屏', { exact: true }).click();
  await expect(page.locator('.sky-app')).toHaveClass(/immersive/);
  await expect(scroll).toHaveCSS('mask-image', /linear-gradient/);
  // Even a stale light-effects class must not turn the mask off with a mouse.
  await page.locator('.sky-app').evaluate(el => el.classList.add('light-effects'));
  await expect(scroll).toHaveCSS('mask-image', /linear-gradient/);
});

test('album navigation survives reload and browser back, queue supports play-next and deletion', async ({
  page
}) => {
  await page.goto('/listen?key=fixture-key');
  await page.locator('.album-card').filter({
    hasText: '七里香'
  }).click();
  await expect(page).toHaveURL(/album=/);
  await page.reload();
  await expect(page.locator('.album-intro h1')).toHaveText('七里香');
  await page.getByRole('button', {
    name: '播放全部',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '播放列表',
    exact: true
  }).click();
  await expect(page.locator('.queue-row')).toHaveCount(2);
  await page.getByLabel('从播放列表移除 晴天', {
    exact: true
  }).click();
  await expect(page.locator('.queue-row')).toHaveCount(1);
  await expect(page.getByRole('button', {
    name: '暂停',
    exact: true
  })).toBeVisible();
  await page.getByRole('button', {
    name: '关闭播放列表'
  }).click();
  await page.locator('.track-row').filter({
    hasText: '晴天'
  }).getByLabel('下一首播放 晴天').click();
  await page.getByRole('button', {
    name: '下一首',
    exact: true
  }).click();
  await expect(page.locator('.mini-track strong')).toHaveText('晴天');
  await page.getByRole('button', {
    name: '返回主页',
    exact: true
  }).click();
  await page.goBack();
  await expect(page.locator('.album-intro h1')).toHaveText('七里香');
});

test('phone controls stay visible after touch release and settings, volume pops up and lyric scaling animates', async ({
  browser
}) => {
  const context = await browser.newContext({
    viewport: {
      width: 390,
      height: 844
    },
    screen: {
      width: 390,
      height: 844
    },
    hasTouch: true,
    isMobile: true
  });
  const page = await context.newPage();
  try {
    await page.goto('/player/demo');
    await expect(page.locator('.cover-stage')).toBeVisible();
    await page.waitForTimeout(550);
    await page.screenshot({
      path: 'test-results/phone-cover-upgrade.png'
    });
    await expect(page.locator('.mini-song')).toBeHidden();
    await page.getByLabel('调整音量', {
      exact: true
    }).tap();
    await expect(page.getByLabel('音量', {
      exact: true
    })).toBeVisible();
    await page.locator('.cover-stage').tap();
    await expect(page.locator('.cover-stage')).toBeHidden();
    await page.getByRole('button', { name: '返回封面' }).tap();
    await expect(page.locator('.cover-stage')).toBeVisible();
    await page.locator('.cover-stage').tap();
    await expect(page.getByLabel('音量', {
      exact: true
    })).toBeHidden();
    await expect(page.locator('.lyric-line').first()).toHaveCSS('text-align', 'center');
    await expect(page.locator('.lyric-scroll')).toHaveCSS('mask-image', /linear-gradient/);
    await expect(page.locator('.lyric-scroll')).toHaveCSS('-webkit-mask-image', /linear-gradient/);
    expect(await page.locator('.lyric-original').first().evaluate(el => getComputedStyle(el).transitionProperty)).toContain('transform');
    await page.screenshot({
      path: 'test-results/phone-lyrics-upgrade.png'
    });
    await page.getByLabel('沉浸式歌词全屏', {
      exact: true
    }).tap();
    await expect(page.locator('.sky-app')).toHaveClass(/immersive/);
    await page.locator('.lyrics-panel').tap({
      position: {
        x: 10,
        y: 10
      }
    });
    await expect(page.locator('.mini-player')).toHaveCSS('opacity', '1');
    await page.locator('.sky-app').dispatchEvent('pointerleave', {
      pointerType: 'touch'
    });
    await page.waitForTimeout(600);
    await expect(page.locator('.mini-player')).toHaveCSS('opacity', '1');
    await page.getByLabel('打开设置', {
      exact: true
    }).tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForTimeout(5100);
    await expect(page.locator('.player-header')).toHaveCSS('opacity', '1');
    await page.getByLabel('关闭设置', {
      exact: true
    }).tap();
    await page.waitForTimeout(600);
    await expect(page.locator('.mini-player')).toHaveCSS('opacity', '1');
    await expect(page.locator('.mini-player')).toHaveCSS('opacity', '0', {
      timeout: 7000
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({
      path: 'test-results/phone-immersive-upgrade.png'
    });
  } finally {
    await context.close();
  }
});

test('tablet retains lyric motion and prepares a static background instead of live blur', async ({
  browser
}) => {
  const context = await browser.newContext({
    viewport: {
      width: 1180,
      height: 820
    },
    screen: {
      width: 1180,
      height: 820
    },
    hasTouch: true,
    isMobile: true
  });
  const page = await context.newPage();
  try {
    await page.goto('/player/demo');
    await expect(page.locator('.sky-app')).toHaveClass(/light-effects/);
    await expect(page.locator('.sky-app')).toHaveClass(/prepared-background/);
    await expect(page.locator('.blur-cover')).toHaveCSS('filter', 'none');
    await expect(page.locator('.lyric-scroll')).toHaveCSS('mask-image', /linear-gradient/);
    await expect(page.locator('.lyric-scroll')).toHaveCSS('-webkit-mask-image', /linear-gradient/);
    expect(await page.locator('.lyric-original').first().evaluate(el => getComputedStyle(el).transitionProperty)).toContain('transform');
  } finally {
    await context.close();
  }
});
