import {
  test,
  expect
} from '@playwright/test';
import { readFileSync } from 'node:fs';
test('mount-point settings and played durations survive refresh', async ({
  page
}) => {
  await page.goto('/manage');
  await page.getByRole('button', {
    name: '加载音乐库设置'
  }).click();
  await page.getByRole('button', {
    name: '目录挂载点',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '添加挂载点',
    exact: true
  }).click();
  await page.getByLabel('目录路径', {
    exact: true
  }).fill('/七里香');
  await page.getByLabel('挂载点名称', {
    exact: true
  }).fill('测试网盘挂载点');
  await page.getByRole('button', {
    name: '保存目录配置',
    exact: true
  }).click();
  await expect(page.locator('.library-admin .notice')).toContainText('挂载点配置已保存');
  await page.goto('/listen?key=fixture-key');
  await expect(page.locator('.album-card')).toHaveCount(1);
  await expect(page.locator('.home-singles .track-row')).toHaveCount(2);
  const song = page.locator('.home-singles .track-row').filter({
    hasText: '晴天'
  });
  await song.locator('.track-info').click();
  await expect(song.locator('.track-duration')).toHaveText('1:05');
  await page.reload();
  await expect(page.locator('.home-singles .track-row').filter({
    hasText: '晴天'
  }).locator('.track-duration')).toHaveText('1:05');
  // Restore the shared fixture so the remaining tests see its normal albums.
  await page.goto('/manage');
  await page.getByRole('button', {
    name: '加载音乐库设置'
  }).click();
  await page.getByRole('button', {
    name: '目录挂载点',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '移除挂载点标记',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '保存目录配置',
    exact: true
  }).click();
  await expect(page.locator('.library-admin .notice')).toContainText('挂载点配置已保存');
});

test('a library play-button click starts the selected track immediately', async ({
  page
}) => {
  const audio = await (await page.request.get('/audio.wav')).body();
  await page.route('**/internal/library/stream/**', route => route.fulfill({
    status: 200,
    contentType: 'audio/wav',
    body: audio
  }));
  await page.route('**/internal/library/admin-session', route => route.fulfill({
    json: { authenticated: true }
  }));
  await page.route('**/internal/library/meting', route => route.fulfill({ json: {} }));
  await page.route('**/internal/library/metadata/**', route => route.fulfill({
    status: 502,
    contentType: 'application/json',
    body: JSON.stringify({ error: '元数据上游 127.0.0.1 返回 HTTP 502' })
  }));
  await page.goto('/listen?key=fixture-key');
  await page.locator('.album-card').first().click();
  const rows = page.locator('.track-row');
  await expect(rows).toHaveCount(2);
  await rows.first().locator('.track-number').click();
  await expect(rows.first()).toHaveClass(/current/);
  await expect.poll(() => page.locator('audio').evaluate(player => !player.paused)).toBe(true);
  await expect(page.locator('.toast')).toContainText('元数据上游 127.0.0.1 返回 HTTP 502');
  await page.locator('audio').dispatchEvent('ended');
  await expect(rows.nth(1)).toHaveClass(/current/);
  await expect.poll(() => page.locator('audio').evaluate(player => !player.paused)).toBe(true);
});

test('mini disc spins only while playing and seek rail expands only on hover', async ({
  page
}) => {
  await page.goto('/player/demo');
  const disc = page.locator('.mini-track .artwork');
  await expect(disc).toHaveCSS('animation-play-state', 'paused');
  await page.getByRole('button', {
    name: '播放',
    exact: true
  }).click();
  await expect(disc).toHaveCSS('animation-play-state', 'running');
  const rail = page.getByLabel('播放进度', {
    exact: true
  });
  await rail.hover();
  await expect(rail).toHaveCSS('--rail-size', '6px');
  expect(await rail.evaluate(el => getComputedStyle(el, '::-webkit-slider-thumb').opacity)).toBe('1');
  await page.mouse.move(500, 400);
  await expect(rail).toHaveCSS('--rail-size', '3px');
  await page.getByRole('button', {
    name: '暂停',
    exact: true
  }).click();
  await expect(disc).toHaveCSS('animation-play-state', 'paused');
});

test('tablet touch timestamps clear after long press, tap and pointer cancellation', async ({
  browser
}) => {
  const context = await browser.newContext({
    viewport: {
      width: 1024,
      height: 1366
    },
    hasTouch: true,
    isMobile: true
  });
  const page = await context.newPage();
  try {
    await page.goto('/player/demo');
    await expect(page.locator('.sky-app')).toHaveCSS('height', '1366px');
    const line = page.locator('.lyric-line').nth(0);
    await line.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      pointerId: 9
    });
    await expect(line.locator('.lyric-timestamp')).toHaveCSS('opacity', '1');
    await page.waitForTimeout(1100);
    await line.dispatchEvent('pointerup', {
      pointerType: 'touch',
      pointerId: 9
    });
    await expect(line.locator('.lyric-timestamp')).toHaveCSS('opacity', '0');
    await line.tap();
    await expect(line.locator('.lyric-timestamp')).toHaveCSS('opacity', '0');
    await line.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      pointerId: 10
    });
    await line.dispatchEvent('pointercancel', {
      pointerType: 'touch',
      pointerId: 10
    });
    await expect(line.locator('.lyric-timestamp')).toHaveCSS('opacity', '0');
    await page.getByRole('button', {
      name: '沉浸式歌词全屏',
      exact: true
    }).click();
    await expect(page.locator('.sky-app')).toHaveClass(/immersive/);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
    await page.screenshot({
      path: 'test-results/tablet-touch-immersive.png'
    });
  } finally {
    await context.close();
  }
});
test.beforeEach(async ({
  page
}) => {
  await page.route('https://covers.example/**', route => route.fulfill({
    status: 302,
    headers: {
      location: 'http://127.0.0.1:3219/cover-default.png'
    }
  }));
});
test('lyrics, persistent appearance, uploaded lyrics and immersive layout', async ({
  page
}) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/player/demo');
  await expect(page.locator('.song-metadata h1')).toHaveText('七里香');
  await expect(page.getByLabel('搜索音乐', {
    exact: true
  })).toHaveCount(0);
  await expect(page.getByRole('button', {
    name: '沉浸式歌词全屏',
    exact: true
  })).toHaveCount(1);
  await page.getByRole('button', {
    name: '播放',
    exact: true
  }).click();
  await page.evaluate(() => {
    document.querySelector('audio').currentTime = 25;
  });
  await expect(page.locator('.lyric-line.current')).toContainText('很有夏天的感觉');
  await page.getByRole('button', {
    name: '打开设置'
  }).click();
  await page.getByLabel('当前歌词字号（px）', {
    exact: true
  }).fill('34');
  await page.getByLabel('当前歌词字号（px）', {
    exact: true
  }).blur();
  await page.getByLabel('其他歌词字号（px）', {
    exact: true
  }).fill('22');
  await page.getByLabel('其他歌词字号（px）', {
    exact: true
  }).blur();
  await page.getByRole('button', {
    name: '封面与歌词',
    exact: true
  }).click();
  await page.locator('input[accept="image/png,image/jpeg,image/webp"]').setInputFiles('fonts/cover-default.png');
  await expect(page.locator('.settings-status')).toContainText('已保存');
  await page.locator('input[accept=".lrc,.srt,.txt"]').setInputFiles({
    name: 'custom.lrc',
    mimeType: 'text/plain',
    buffer: Buffer.from('[00:00]自定义第一句\n[00:10]自定义第二句')
  });
  await expect(page.locator('.settings-status')).toContainText('已保存');
  await page.getByRole('button', {
    name: '关闭设置'
  }).click();
  await page.reload();
  await expect(page.locator('.lyric-line').first()).toContainText('自定义第一句');
  await expect(page.locator('.cover-stage img')).toHaveAttribute('src', /^data:image\/webp;base64,/);
  await expect(page.locator('.lyrics-stage')).toHaveCSS('--lyric-size', '34px');
  await expect(page.locator('.lyrics-stage')).toHaveCSS('--other-lyric-size', '22px');
  const visualSize = locator => locator.evaluate(el => {
    const style = getComputedStyle(el);
    return Math.round(parseFloat(style.fontSize) * new DOMMatrixReadOnly(style.transform).a);
  });
  await expect.poll(() => visualSize(page.locator('.lyric-line.current .lyric-original'))).toBe(34);
  await expect.poll(() => visualSize(page.locator('.lyric-line:not(.current) .lyric-original').first())).toBe(22);
  await page.getByRole('button', {
    name: '沉浸式歌词全屏',
    exact: true
  }).click();
  await expect(page.locator('.sky-app')).toHaveClass(/immersive/);
  await page.waitForTimeout(550);
  const before = await page.locator('.cover-stage').boundingBox();
  await page.mouse.move(500, 400);
  await expect(page.locator('.mini-player')).toHaveCSS('opacity', '0');
  await expect(page.locator('.player-header')).toHaveCSS('opacity', '0');
  await expect(page.locator('.lyric-line').first()).toHaveCSS('cursor', 'none');
  await page.mouse.move(500, 880);
  await expect(page.locator('.lyric-line').first()).not.toHaveCSS('cursor', 'none');
  await expect(page.locator('.mini-player')).toHaveCSS('opacity', '1');
  await expect(page.locator('.player-header')).toHaveCSS('opacity', '0');
  const after = await page.locator('.cover-stage').boundingBox();
  expect(after.y).toBeCloseTo(before.y, 0);
  expect(after.width).toBeCloseTo(before.width, 0);
  await page.screenshot({
    path: 'test-results/immersive-desktop.png'
  });
  await page.mouse.move(500, 15);
  await expect(page.locator('.mini-player')).toHaveCSS('opacity', '0');
  await expect(page.locator('.player-header')).toHaveCSS('opacity', '1');
  await page.mouse.move(500, 400);
  await expect(page.locator('.player-header')).toHaveCSS('opacity', '0');
  await expect(page.locator('.lyric-line').first()).toHaveCSS('cursor', 'none');
  await page.keyboard.press('f');
  await expect(page.locator('.sky-app')).not.toHaveClass(/immersive/);
  await expect(page.locator('.lyric-line').first()).not.toHaveCSS('cursor', 'none');
  expect(errors).toEqual([]);
});
test('hidden library, albums, favorites and matching settings', async ({
  page
}) => {
  expect((await page.request.get('/internal/library/catalog')).status()).toBe(404);
  await page.goto('/listen?key=fixture-key');
  await expect(page).toHaveURL(/\/listen$/);
  await expect(page.locator('.album-card')).toHaveCount(2);
  await expect(page.locator('.brand')).toHaveCount(0);
  await page.screenshot({
    path: 'test-results/library-desktop.png'
  });
  await page.locator('.album-card').filter({
    hasText: '七里香'
  }).click();
  await expect(page.locator('.album-intro h1')).toHaveText('七里香');
  await page.getByLabel('搜索专辑内歌曲').fill('晴天');
  await expect(page.locator('.track-row')).toHaveCount(1);
  await page.getByLabel('搜索专辑内歌曲').fill('');
  await page.screenshot({
    path: 'test-results/album-desktop.png'
  });
  await page.getByRole('button', {
    name: '返回主页',
    exact: true
  }).click();
  await page.getByLabel('搜索音乐', {
    exact: true
  }).fill('东风破');
  await expect(page.locator('.track-row')).toHaveCount(1);
  await page.getByRole('button', {
    name: '清空搜索'
  }).click();
  await page.getByLabel('搜索音乐', {
    exact: true
  }).fill('七里香');
  const row = page.locator('.track-row').filter({
    hasText: '七里香'
  }).first();
  await row.getByRole('button', {
    name: '喜欢这首歌'
  }).click();
  await page.getByRole('button', {
    name: '清空搜索'
  }).click();
  await page.getByRole('button', {
    name: /我喜欢的/
  }).click();
  await expect(page.locator('.track-row')).toHaveCount(1);
  await page.locator('.track-info').first().click();
  await page.getByRole('button', {
    name: '打开歌词页'
  }).click();
  await expect(page.locator('.lyric-line')).toHaveCount(8);
  await expect(page.getByLabel('搜索音乐', {
    exact: true
  })).toBeHidden();
  await page.waitForTimeout(550);
  await page.screenshot({
    path: 'test-results/library-lyrics-desktop.png'
  });
  await page.getByRole('button', {
    name: '打开设置'
  }).click();
  await page.getByRole('button', {
    name: '封面与歌词',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '搜索',
    exact: true
  }).click();
  await expect(page.locator('.candidate')).toHaveCount(3);
  await page.screenshot({
    path: 'test-results/settings-desktop.png'
  });
  await page.getByRole('button', {
    name: '关闭设置'
  }).click();
  await page.reload();
  await page.getByRole('button', {
    name: /我喜欢的/
  }).click();
  await expect(page.locator('.track-row')).toHaveCount(1);
});

test('admin homepage editing, banner navigation and album cover persistence', async ({
  page
}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/manage');
  await page.getByRole('button', {
    name: '加载音乐库设置'
  }).click();
  await page.getByRole('button', {
    name: '添加轮播图'
  }).click();
  await page.getByLabel('轮播标题', {
    exact: true
  }).fill('我的精选专辑');
  await page.getByLabel('副标题', {
    exact: true
  }).fill('把熟悉的旋律留在这里');
  await page.locator('.banner-preview input[type=file]').setInputFiles('fonts/cover-default.png');
  await expect(page.locator('.library-admin .notice')).toContainText('轮播图片已选好');
  await page.getByRole('button', {
    name: '添加轮播图'
  }).click();
  await page.getByLabel('轮播标题', {
    exact: true
  }).nth(1).fill('第二张轮播');
  await page.getByLabel('单曲来源').selectOption('custom');
  const song = page.locator('.admin-song-picker>div').filter({
    hasText: '东风破'
  });
  await song.getByLabel('推荐', {
    exact: true
  }).check();
  await song.getByLabel('单曲', {
    exact: true
  }).check();
  await page.getByRole('button', {
    name: '保存主页配置'
  }).click();
  await expect(page.locator('.library-admin .notice')).toContainText('主页配置已保存');
  await page.getByRole('button', {
    name: '专辑封面',
    exact: true
  }).click();
  await page.getByLabel('发行日期').fill('2004-08-03');
  await page.getByLabel('专辑介绍').fill('为夏天收藏的一张专辑。');
  await page.locator('.cover-editor input[type=file]').setInputFiles('fonts/cover-default.png');
  await expect(page.locator('.library-admin .notice')).toContainText('图片已选好');
  await page.getByRole('button', {
    name: '保存封面资料'
  }).click();
  await expect(page.locator('.library-admin .notice')).toContainText('封面与资料已保存');
  await page.locator('.library-admin').screenshot({
    path: 'test-results/homepage-admin.png'
  });
  await page.goto('/listen?key=fixture-key');
  await expect(page.locator('.home-recommendations .track-row')).toHaveCount(1);
  await expect(page.locator('.home-singles .track-row')).toHaveCount(1);
  await expect(page.locator('.hero-content>strong')).toHaveText('我的精选专辑');
  await expect(page.locator('.hero-banner>img')).toHaveAttribute('src', /^\/internal\/library\/artwork\/banner\//);
  await page.getByRole('button', {
    name: '下一张轮播'
  }).click();
  await expect(page.locator('.hero-content>strong')).toHaveText('第二张轮播');
  await page.locator('.hero-banner').click();
  await expect(page.locator('.album-byline')).toContainText('2004-08-03');
  await expect(page.locator('.album-jacket img')).toHaveAttribute('src', /^\/internal\/library\/artwork\/album\//);
  await page.getByRole('button', {
    name: '加入播放列表',
    exact: true
  }).click();
  await page.getByRole('button', {
    name: '播放列表',
    exact: true
  }).click();
  await expect(page.locator('.queue-row')).toHaveCount(2);
  await page.getByRole('button', {
    name: '关闭播放列表'
  }).click();
  await page.getByRole('button', {
    name: '播放全部',
    exact: true
  }).click();
  await expect(page.getByRole('button', {
    name: '暂停',
    exact: true
  })).toBeVisible();
  await page.screenshot({
    path: 'test-results/album-playing-desktop.png'
  });
  await page.getByRole('button', {
    name: '专辑详情',
    exact: true
  }).click();
  await expect(page.locator('.album-description')).toContainText('为夏天收藏的一张专辑');
  await page.reload();
  await expect(page.locator('.album-intro h1')).toHaveText('七里香');
  await expect(page.locator('.album-description')).toContainText('为夏天收藏的一张专辑');
  await page.getByRole('button', {
    name: '返回主页',
    exact: true
  }).click();
  await expect(page.locator('.hero-content>strong')).toHaveText('我的精选专辑');
  await page.setViewportSize({
    width: 390,
    height: 844
  });
  await expect(page.locator('.sidebar>button.selected')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.sidebar>button.selected')).toHaveCSS('color', 'rgb(48, 54, 75)');
  await page.screenshot({
    path: 'test-results/home-mobile.png'
  });
  await page.locator('.hero-banner').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: 'test-results/album-mobile.png'
  });
  expect(errors).toEqual([]);
});
test('mixed library has neutral artwork and no artist-specific branding', async ({
  page
}) => {
  let tracks = [];
  await page.route('**/internal/library/catalog', async route => {
    const response = await route.fetch(),
      catalog = await response.json();
    catalog.albums = ['流行收藏', 'V.A', '民谣', '电影原声', '纯音乐', '现场录音', '经典摇滚', '电子音乐', '爵士'].map((title, i) => ({
      id: `album-${i}`,
      title,
      count: 2,
      coverUrl: ''
    }));
    catalog.tracks = catalog.albums.flatMap(a => [1, 2].map(n => ({
      id: `${a.id}-${n}`,
      albumId: a.id,
      album: a.title,
      title: `${a.title} ${n}`,
      artist: '未知歌手',
      coverUrl: '',
      lyrics: '',
      format: 'MP3'
    })));
    tracks = catalog.tracks;
    catalog.homepage = {};
    await route.fulfill({
      json: catalog
    });
  });
  await page.route('**/internal/library/metadata/**', route => route.fulfill({
    json: tracks.find(t => t.id === route.request().url().split('/').at(-1))
  }));
  await page.goto('/listen?key=fixture-key');
  await expect(page.locator('.album-card')).toHaveCount(9);
  await expect(page.locator('.album-card .cover-fallback')).toHaveCount(9);
  await expect(page.locator('.sidebar')).not.toContainText(/JAY CHOU|把每一段/);
  await expect(page.locator('.home-recommendations .track-row')).toHaveCount(6);
  await page.screenshot({
    path: 'test-results/mixed-library-desktop.png'
  });
});

test('background cover matching stops after upstream or connection failure', async ({
  page
}) => {
  await page.route('**/internal/library/catalog', async route => {
    const response = await route.fetch(),
      catalog = await response.json();
    catalog.albums = Array.from({
      length: 20
    }, (_, i) => ({
      id: `outage-${i}`,
      title: `专辑 ${i}`,
      count: 1,
      metadataNeedsRefresh: true,
      coverUrl: ''
    }));
    catalog.tracks = catalog.albums.map(a => ({
      id: a.id,
      albumId: a.id,
      title: a.title,
      artist: '未知歌手',
      coverUrl: ''
    }));
    catalog.homepage = {};
    await route.fulfill({
      json: catalog
    });
  });
  for (const failure of ['upstream', 'network', 'proxy']) {
    let requests = 0;
    await page.route('**/internal/library/metadata/**', route => {
      requests++;
      if (failure === 'network') return route.abort('failed');
      if (failure === 'proxy') return route.fulfill({
        status: 502,
        contentType: 'text/html',
        body: '<html>Bad Gateway</html>'
      });
      return route.fulfill({
        json: {
          id: route.request().url().split('/').at(-1),
          metadataUnavailable: true,
          metadataError: '上游 HTTP 500'
        }
      });
    });
    await page.goto('/listen?key=fixture-key');
    await expect(page.locator('.album-card')).toHaveCount(20);
    await expect(page.locator('.toast')).toContainText('部分专辑封面暂未匹配');
    expect(requests).toBeLessThanOrEqual(2);
    await page.unroute('**/internal/library/metadata/**');
  }
});

test('public long-title layout and player sheet slide directions', async ({
  page
}) => {
  await page.route('**/api/v1/tracks/demo', async route => {
    const response = await route.fetch();
    await route.fulfill({
      json: {
        ...await response.json(),
        title: '【音乐现场】这是一个很长的视频歌曲标题，包含演出信息与特别版本说明，用于检查顶部排版',
        artist: '现场演出',
        coverUrl: ''
      }
    });
  });
  await page.goto('/player/demo');
  await expect(page.locator('.song-metadata h1')).toContainText('【音乐现场】');
  await page.waitForTimeout(550);
  expect((await page.locator('.player-header').boundingBox()).height).toBe(52);
  expect((await page.locator('.song-metadata h1').boundingBox()).height).toBeLessThanOrEqual(85);
  await page.screenshot({
    path: 'test-results/public-long-title.png'
  });
  const sample = async selector => page.evaluate(async selector => {
    document.querySelector(selector).click();
    const values = [],
      start = performance.now();
    while (performance.now() - start < 220) {
      await new Promise(requestAnimationFrame);
      const sheet = document.querySelector('.player-sheet');
      if (sheet) values.push(sheet.getBoundingClientRect().y);
    }
    return values;
  }, selector);
  const closing = await sample('.player-header>button');
  expect(closing.at(-1) - closing[0]).toBeGreaterThan(100);
  await expect(page.locator('.player-sheet')).toHaveCount(0);
  const opening = await sample('.mini-track');
  expect(opening[0] - opening.at(-1)).toBeGreaterThan(100);
  await expect(page.locator('.player-sheet')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
});

test('mobile cover/lyrics switching and no horizontal overflow', async ({
  page
}) => {
  await page.setViewportSize({
    width: 390,
    height: 844
  });
  await page.goto('/player/demo');
  await expect(page.locator('.cover-stage')).toBeVisible();
  const miniArtwork = page.locator('.mini-track .artwork');
  await expect(miniArtwork).toBeHidden();
  await expect(page.locator('.transport')).toBeVisible();
  await page.locator('.cover-stage').click();
  await expect(page.locator('.lyrics-panel')).toBeVisible();
  await page.locator('.lyric-line').nth(3).click();
  await expect.poll(() => page.locator('audio').evaluate(el => Math.round(el.currentTime))).toBe(24);
  await expect.poll(async () => {
    const line = await page.locator('.lyric-line.current').boundingBox(),
      panel = await page.locator('.lyric-scroll').boundingBox();
    return Math.abs(line.y + line.height / 2 - panel.y - panel.height / 2);
  }).toBeLessThan(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: 'test-results/lyrics-mobile.png'
  });
  await page.getByRole('button', {
    name: '打开设置'
  }).click();
  await expect(page.getByRole('dialog')).toBeInViewport();
  await page.screenshot({
    path: 'test-results/settings-mobile.png'
  });
});

test('mobile romanization, lyric tap cover return and immersive subtitle controls', async ({
  browser
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true
  });
  const page = await context.newPage();
  await page.route('**/api/v1/tracks/demo', async route => {
    const response = await route.fetch();
    const track = await response.json();
    track.lyrics = readFileSync(new URL('../../Lime - Heat Waves.lrc', import.meta.url), 'utf8');
    await route.fulfill({ json: track });
  });
  try {
    await page.goto('/player/demo');
    await page.locator('.cover-stage').tap();
    const scroll = page.locator('.lyric-scroll');
    await expect(scroll).toHaveCSS('overflow-y', 'auto');

    await page.locator('.subtitle-toggle-btn[title="显示/隐藏罗马音"]').tap();
    await page.evaluate(() => {
      const audio = document.querySelector('audio');
      Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => 16.5 });
      audio.dispatchEvent(new Event('timeupdate'));
      delete audio.currentTime;
    });
    await expect(page.locator('.lyric-line.current .lyric-translation .lyric-word')).toHaveCount(8);
    await expect.poll(() => page.locator('.lyric-line.current .lyric-translation .lyric-word').first().evaluate(el => el.firstChild.textContent.trim())).toBe('hi');

    const positionBeforeLineTap = await page.locator('audio').evaluate(audio => audio.currentTime);
    await page.locator('.lyric-line').nth(10).tap();
    await expect(page.locator('.cover-stage')).toBeVisible();
    await expect.poll(() => page.locator('audio').evaluate(audio => audio.currentTime)).toBe(positionBeforeLineTap);

    await page.locator('.cover-stage').tap();
    await page.getByRole('button', { name: '沉浸式歌词全屏', exact: true }).tap();
    await expect(page.locator('.lyric-subtitle-controls')).toHaveCount(0);
  } finally {
    await context.close();
  }
});
