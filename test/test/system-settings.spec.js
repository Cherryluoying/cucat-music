import {
  test,
  expect
} from '@playwright/test';

test('admin lyric defaults apply to new listeners while personal overrides survive later default changes', async ({
  page,
  context
}) => {
  await page.goto('/manage');
  const system = page.locator('.system-settings');
  await expect(system.getByLabel('当前歌词字号（px）', {
    exact: true
  })).toBeVisible();
  const original = await (await page.request.get('/internal/admin/library/appearance', {
    headers: {
      'X-Admin-Request': '1'
    }
  })).json();
  try {
    await system.getByLabel('当前歌词字号（px）', {
      exact: true
    }).fill('36');
    await system.getByLabel('其他歌词字号（px）', {
      exact: true
    }).fill('23');
    await system.getByRole('button', {
      name: '保存默认歌词设置',
      exact: true
    }).click();
    await expect(system.locator('[role=status]')).toContainText('默认歌词设置已保存');
    const player = await context.newPage();
    await player.goto('/player/demo');
    await expect(player.locator('.lyrics-stage')).toHaveCSS('--lyric-size', '36px');
    await expect(player.locator('.lyrics-stage')).toHaveCSS('--other-lyric-size', '23px');
    await player.getByLabel('打开设置', {
      exact: true
    }).click();
    await player.getByLabel('当前歌词字号（px）', {
      exact: true
    }).fill('40');
    await player.getByLabel('当前歌词字号（px）', {
      exact: true
    }).blur();
    expect(await player.evaluate(() => JSON.parse(localStorage.getItem('sky:appearance')))).toEqual({
      fontSize: 40
    });
    await system.getByLabel('当前歌词字号（px）', {
      exact: true
    }).fill('32');
    await system.getByLabel('其他歌词字号（px）', {
      exact: true
    }).fill('19');
    await system.getByRole('button', {
      name: '保存默认歌词设置',
      exact: true
    }).click();
    await expect(system.locator('[role=status]')).toContainText('默认歌词设置已保存');
    await player.reload();
    await expect(player.locator('.lyrics-stage')).toHaveCSS('--lyric-size', '40px');
    await expect(player.locator('.lyrics-stage')).toHaveCSS('--other-lyric-size', '19px');
    await player.getByLabel('打开设置', {
      exact: true
    }).click();
    await player.getByRole('button', {
      name: '恢复默认外观',
      exact: true
    }).click();
    await player.getByLabel('关闭设置', {
      exact: true
    }).click();
    await expect(player.locator('.lyrics-stage')).toHaveCSS('--lyric-size', '32px');
    expect(await player.evaluate(() => JSON.parse(localStorage.getItem('sky:appearance')))).toEqual({});
    await player.close();
  } finally {
    await page.request.put('/internal/admin/library/appearance', {
      headers: {
        'X-Admin-Request': '1'
      },
      data: original
    });
  }
});

test('admin switches to local/NAS storage, connection check works and browser plays and seeks streamed audio', async ({
  page
}) => {
  await page.goto('/manage');
  const headers = {
    'X-Admin-Request': '1'
  };
  const original = await (await page.request.get('/internal/admin/library/deployment', {
    headers
  })).json();
  const fixture = await (await page.request.get('/fixture/storage-path')).json();
  const system = page.locator('.system-settings');
  try {
    await system.getByRole('combobox', {
      name: '存储类型',
      exact: true
    }).selectOption('nfs', {
      timeout: 5000
    });
    await expect(system).toContainText('在服务器虚拟机上挂载');
    await system.getByLabel('音乐目录绝对路径', {
      exact: true
    }).fill(fixture.path);
    await system.getByRole('button', {
      name: '保存连接与运行配置',
      exact: true
    }).click();
    await expect(system.locator('[role=status]')).toContainText('配置已保存');
    await system.getByRole('button', {
      name: '测试已保存的存储连接',
      exact: true
    }).click();
    await expect(system.locator('[role=status]')).toContainText('连接成功');
    await page.goto('/listen?key=fixture-key');
    await page.locator('.album-card').filter({
      hasText: '本地专辑'
    }).click();
    await page.locator('.track-info').click();
    await expect(page.getByLabel('暂停', {
      exact: true
    })).toBeVisible();
    await expect.poll(() => page.locator('audio').evaluate(audio => audio.duration)).toBe(65);
    await page.getByLabel('显示歌词', {
      exact: true
    }).click();
    await expect(page.locator('.lyric-line').first()).toContainText('窗外的麻雀');
    await page.locator('audio').evaluate(audio => audio.currentTime = 32);
    await expect.poll(() => page.locator('audio').evaluate(audio => audio.currentTime)).toBeGreaterThanOrEqual(32);
    const stream = await page.request.get((await page.locator('audio').getAttribute('src')).replace('/play/', '/stream/'), {
      headers: {
        range: 'bytes=0-43'
      }
    });
    expect(stream.status()).toBe(206);
    expect(stream.headers()['content-range']).toBe('bytes 0-43/1040044');
  } finally {
    const response = await page.request.put('/internal/admin/library/deployment', {
      headers,
      data: original
    });
    expect(response.ok()).toBe(true);
  }
});