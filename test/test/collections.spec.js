import {
  test,
  expect
} from '@playwright/test';

test('create, collect, edit, play entire playlist after filtering, remove and delete; blank mini opens lyrics', async ({
  page
}) => {
  await page.goto('/listen?key=fixture-key');
  await page.locator('.album-card').filter({
    hasText: '七里香'
  }).click();
  await page.getByLabel('添加 七里香 到歌单', {
    exact: true
  }).click();
  const dialog = page.getByRole('dialog');
  if (await dialog.getByRole('button', {
      name: '新建歌单',
      exact: true
    }).count()) await dialog.getByRole('button', {
    name: '新建歌单',
    exact: true
  }).click();
  await dialog.getByLabel('歌单名称', {
    exact: true
  }).fill('测试心情收藏');
  await dialog.getByLabel('歌单介绍', {
    exact: true
  }).fill('把喜欢的歌曲放在一起');
  await dialog.getByRole('button', {
    name: '创建并添加歌曲',
    exact: true
  }).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel('添加 晴天 到歌单', {
    exact: true
  }).click();
  await dialog.getByRole('button', {
    name: /测试心情收藏/
  }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', {
    name: /我的歌单/
  }).click();
  await page.locator('.playlist-grid .album-card').filter({
    hasText: '测试心情收藏'
  }).click();
  await expect(page.locator('.playlist-detail h1')).toHaveText('测试心情收藏');
  await expect(page.locator('.track-row')).toHaveCount(2);
  await expect(page).toHaveURL(/playlist=/);
  await page.reload();
  await expect(page.locator('.playlist-detail h1')).toHaveText('测试心情收藏');
  await page.getByRole('button', {
    name: '编辑歌单',
    exact: true
  }).click();
  await dialog.getByLabel('歌单名称', {
    exact: true
  }).fill('夜晚的歌单');
  await dialog.getByRole('button', {
    name: '保存歌单',
    exact: true
  }).click();
  await expect(page.locator('.playlist-detail h1')).toHaveText('夜晚的歌单');
  await page.getByLabel('搜索歌单内歌曲', {
    exact: true
  }).fill('晴天');
  await expect(page.locator('.track-row')).toHaveCount(1);
  await page.locator('.track-info').click();
  await page.getByLabel('播放列表', {
    exact: true
  }).click();
  await expect(page.locator('.queue-row')).toHaveCount(2);
  await expect(page.locator('.queue-row.selected')).toContainText('晴天');
  await page.getByLabel('关闭播放列表', {
    exact: true
  }).click();
  await expect(page.locator('.player-sheet')).toBeHidden();
  // Clicking controls does not open lyrics; clicking unoccupied mini-body does.
  await page.getByLabel('暂停', {
    exact: true
  }).click();
  await expect(page.locator('.player-sheet')).toBeHidden();
  await page.locator('.mini-body').click({
    position: {
      x: 410,
      y: 8
    }
  });
  await expect(page.locator('.player-sheet')).toBeVisible();
  await page.getByLabel('返回音乐库', {
    exact: true
  }).click();
  await page.getByLabel('搜索歌单内歌曲', {
    exact: true
  }).fill('');
  await page.getByLabel('从歌单移除 晴天', {
    exact: true
  }).click();
  await expect(page.locator('.track-row')).toHaveCount(1);
  await page.getByRole('button', {
    name: '编辑歌单',
    exact: true
  }).click();
  await dialog.getByRole('button', {
    name: '删除歌单',
    exact: true
  }).click();
  await dialog.getByRole('button', {
    name: '确认删除歌单',
    exact: true
  }).click();
  await expect(page.locator('.playlist-detail')).toBeHidden();
  await expect(page.locator('.playlist-grid .album-card')).toHaveCount(0);
  await page.getByRole('button', {
    name: '主页',
    exact: true
  }).click();
  await expect(page.locator('.album-card')).toHaveCount(2);
});

test('artist avatar upload persists and is displayed in album; phone collection actions fit', async ({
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
    isMobile: true,
    hasTouch: true
  });
  const page = await context.newPage();
  try {
    await page.goto('/manage');
    await page.getByRole('button', {
      name: '加载音乐库设置'
    }).click();
    await page.getByRole('button', {
      name: '艺人头像',
      exact: true
    }).click();
    await page.getByLabel('艺人名称', {
      exact: true
    }).fill('周杰伦');
    // Use the real upload/compression path, not an invalid image URL.
    await page.locator('input[type=file]').setInputFiles('fonts/cover-default.png');
    await expect(page.locator('.library-admin .notice')).toContainText('头像已选好');
    await page.getByRole('button', {
      name: '保存艺人头像',
      exact: true
    }).click();
    await expect(page.locator('.library-admin .notice')).toContainText('艺人头像已保存');
    await page.goto('/listen?key=fixture-key');
    await page.locator('.album-card').filter({
      hasText: '七里香'
    }).tap();
    await expect(page.locator('.artist-avatar img')).toBeVisible();
    expect(await page.locator('.artist-avatar img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
    const add = page.getByLabel('添加 七里香 到歌单', {
      exact: true
    });
    await expect(add).toBeVisible();
    const actions = await add.boundingBox();
    expect(actions.x + actions.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({
      path: 'test-results/phone-collection-actions.png'
    });
    await add.tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.screenshot({
      path: 'test-results/phone-create-playlist.png'
    });
    await page.getByLabel('关闭歌单窗口', {
      exact: true
    }).tap();
    await page.reload();
    await expect(page.locator('.artist-avatar img')).toBeVisible();
    await page.goto('/manage');
    await page.getByRole('button', {
      name: '加载音乐库设置'
    }).click();
    await page.getByRole('button', {
      name: '艺人头像',
      exact: true
    }).click();
    await page.getByLabel('艺人名称', {
      exact: true
    }).fill('周杰伦');
    await page.getByRole('button', {
      name: '恢复默认头像',
      exact: true
    }).click();
    await expect(page.locator('.library-admin .notice')).toContainText('艺人头像已保存');
  } finally {
    await context.close();
  }
});