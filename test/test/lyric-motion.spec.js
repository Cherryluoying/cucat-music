import { test, expect } from '@playwright/test';

// Sample rendered scroll positions, not just transition declarations. This
// catches viewport resize callbacks that replace animation with an instant jump.
async function sampleChange(page, time, resize = false) {
  return page.evaluate(async ({ time, resize }) => {
    const audio = document.querySelector('audio');
    const scroll = document.querySelector('.lyric-scroll');
    const start = scroll.scrollTop;
    const samples = [];
    let at;
    let resized = false;
    await new Promise(resolve => {
      function sample(now) {
        if (at === undefined) {
          // Drive the media event clock without a codec seek. On Windows
          // WebKit the first WAV seek can stall independently of rendering.
          at = now;
          Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => time });
          audio.dispatchEvent(new Event('timeupdate'));
        }
        const elapsed = now - at;
        if (resize && !resized && elapsed >= 130) {
          // Simulate the Safari address bar changing the available viewport.
          document.documentElement.style.setProperty('--viewport-height', `${innerHeight - 24}px`);
          resized = true;
        }
        samples.push({ elapsed, top: scroll.scrollTop });
        if (elapsed < 750) requestAnimationFrame(sample);
        else resolve();
      }
      requestAnimationFrame(sample);
    });
    const current = scroll.querySelector('.lyric-line.current');
    return {
      start, samples,
      target: current.offsetTop + current.offsetHeight / 2 - scroll.clientHeight / 2,
      duration: getComputedStyle(current.querySelector('.lyric-original')).transitionDuration,
      easing: getComputedStyle(current.querySelector('.lyric-original')).transitionTimingFunction,
      resize,
      current: current.dataset.line,
    };
  }, { time, resize });
}

function expectGradualChange(result) {
  expect(result.current).not.toBe('0');
  const distance = result.target - result.start;
  expect(distance).toBeGreaterThan(60);
  const progress = result.samples.map(sample => ({
    elapsed: sample.elapsed, value: (sample.top - result.start) / distance,
  }));
  expect(progress.some(sample => sample.elapsed > 80 && sample.elapsed < 350 && sample.value > .05 && sample.value < .85), JSON.stringify({ start: result.start, target: result.target, samples: progress.filter((_, index) => index % 10 === 0) })).toBe(true);
  const halfway = progress.find(sample => sample.elapsed >= 250);
  expect(halfway.value).toBeLessThan(.96);
  expect(Math.abs(result.samples.at(-1).top - result.target)).toBeLessThan(3);
  // Check for jumps only across adjacent short frames. A busy test machine can
  // skip frames; that is not an application-level scroll snap.
  const steps = progress.slice(1).filter((sample, index) => sample.elapsed - progress[index].elapsed < 60)
    .map(sample => Math.abs(sample.value - progress[progress.indexOf(sample) - 1].value));
  expect(steps.length).toBeGreaterThan(5);
  expect(Math.max(...steps)).toBeLessThan(.45);
  expect(result.duration.split(',')[0].trim()).toBe('0.44s');
  expect(result.duration.split(',')[1].trim()).toBe('0.36s');
  expect(result.easing).toContain('cubic-bezier(0.22, 1, 0.36, 1)');
  if (!result.resize) {
    // Desktop ease-out makes substantial progress immediately; the previous
    // touch smoothstep curve is still below 40% at this point.
    expect(progress.some(sample => sample.elapsed >= 100 && sample.elapsed <= 180 && sample.value > .4 && sample.value < .95)).toBe(true);
  }
}

for (const device of [
  { name: 'desktop', width: 1440, height: 900, touch: false },
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'tablet', width: 1180, height: 820, touch: true },
]) {
  test(`${device.name} lyric scroll stays gradual in normal/immersive modes and during viewport changes`, async ({ browser, browserName }) => {
    // The Windows WebKit desktop port supplies too few rAF samples for this
    // timing check. Desktop motion is covered with Chromium; WebKit touch
    // contexts below exercise the iOS-relevant application paths.
    test.skip(device.name === 'desktop' && browserName === 'webkit' && process.platform === 'win32', 'Windows WebKit desktop frame sampling is insufficient; use Chromium desktop and WebKit touch coverage');
    const context = await browser.newContext({
      viewport: { width: device.width, height: device.height },
      screen: { width: device.width, height: device.height },
      hasTouch: device.touch, isMobile: device.touch, reducedMotion: 'no-preference',
    });
    const page = await context.newPage();
    try {
      await page.goto('/player/demo');
      await expect(page.locator('.lyric-line')).toHaveCount(8);
      if (device.name === 'phone') await page.locator('.cover-stage').tap();
      await expect(page.locator('.lyric-scroll')).toBeVisible();
      await expect.poll(() => page.locator('audio').evaluate(el => el.readyState)).toBeGreaterThan(0);
      // Wait for first layout/font/background measurements before sampling.
      await page.waitForTimeout(850);
      expectGradualChange(await sampleChange(page, 24));
      await page.getByLabel('沉浸式歌词全屏', { exact: true }).click();
      await expect(page.locator('.sky-app')).toHaveClass(/immersive/);
      await page.waitForTimeout(650);
      expectGradualChange(await sampleChange(page, 48, true));
      await expect(page.locator('.lyric-scroll')).toHaveCSS('mask-image', /linear-gradient/);
    } finally {
      await context.close();
    }
  });
}

test('reduced motion still follows lyrics without forced animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/player/demo');
  await expect(page.locator('.lyric-line')).toHaveCount(8);
  await expect.poll(() => page.locator('audio').evaluate(el => el.readyState)).toBeGreaterThan(0);
  const result = await sampleChange(page, 24);
  expect(Math.abs(result.samples.at(-1).top - result.target)).toBeLessThan(3);
  expect(result.duration).toBe('0s');
});
