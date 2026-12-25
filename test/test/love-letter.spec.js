import { test, expect } from "@playwright/test";

test("love-letter keeps lyric focus single-layered during a line change", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sky:theme", JSON.stringify("love-letter"));
    const Proto = window.AnalyserNode?.prototype;
    if (Proto) {
      Proto.getByteFrequencyData = function (array) {
        for (let i = 0; i < array.length; i += 1) {
          const v =
            55 +
            Math.sin(i * 0.43) * 42 +
            Math.cos(i * 1.17) * 38 +
            ((i * 37) % 53);
          array[i] = Math.max(0, Math.min(255, Math.round(v)));
        }
      };
    }
  });
  await page.goto("/player/demo");

  const player = page.locator(".love-letter-player");
  await expect(player).toBeVisible();
  await expect(player.locator(".letter-overview")).toBeVisible();
  await expect(player.locator(".letter-overview .core-audio-visualizer")).toBeVisible();
  await expect(player.locator(".letter-lyric-line")).toHaveCount(0);

  // Title and artist characters in the overview red-box area have independent floating animation
  const titleChars = player.locator(".letter-overview-heading h1 .letter-title-character");
  const artistChars = player.locator(".letter-overview-heading p .letter-title-character");
  await expect(titleChars.first()).toBeVisible();
  await expect(artistChars.first()).toBeVisible();
  const charAnim = await titleChars.first().evaluate((node) => getComputedStyle(node).animationName);
  expect(charAnim).toBe("love-letter-title-float");

  // Overview preview lyric is centered
  await player.locator('button[aria-label="播放"]').click({ force: true });
  await page.waitForTimeout(180);
  const overviewBox = await player.locator(".letter-overview-preview").boundingBox();
  const overviewOrigBox = await player.locator(".letter-overview-preview .lyric-original").boundingBox();
  expect(
    Math.abs(
      overviewOrigBox.x + overviewOrigBox.width / 2 - (overviewBox.x + overviewBox.width / 2)
    )
  ).toBeLessThan(2);
  await player.screenshot({ path: "test-results/love-letter-overview.png" });

  // Character must not shift horizontally when toggling between overview and scrolling lyrics
  const charBefore = await player.locator(".letter-character img").boundingBox();
  await player.locator(".letter-overview").click({ position: { x: 20, y: 20 } });
  await expect(player.locator(".letter-lyric-line")).toHaveCount(8);
  const charAfter = await player.locator(".letter-character img").boundingBox();
  expect(Math.abs(charAfter.x - charBefore.x)).toBeLessThan(1);
  expect(Math.abs(charAfter.width - charBefore.width)).toBeLessThan(1);

  // Vertical spine Chinese characters in .letter-title-text and .letter-artist-text must stack vertically and never overlap
  const spineTitleChars = player.locator(".letter-title-text .letter-spine-char");
  const spineArtistChars = player.locator(".letter-artist-text .letter-spine-char");
  await expect(spineTitleChars).toHaveCount(3);
  await expect(spineArtistChars).toHaveCount(3);
  const titleBoxes = await spineTitleChars.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { y: r.y, height: r.height };
    })
  );
  for (let i = 1; i < titleBoxes.length; i += 1) {
    expect(titleBoxes[i].y).toBeGreaterThanOrEqual(titleBoxes[i - 1].y + titleBoxes[i - 1].height - 1);
  }

  await expect(player.locator(".letter-layer-foreground")).toHaveCount(0);
  await expect(player.locator(".letter-glass-band")).toHaveCount(0);

  const audio = page.locator("audio");
  await expect.poll(() => audio.evaluate((node) => node.readyState)).toBeGreaterThan(0);
  await audio.evaluate((node) => {
    let fakeTime = 24;
    Object.defineProperty(node, "currentTime", {
      configurable: true,
      get: () => fakeTime,
      set: (val) => {
        fakeTime = Number(val) || 0;
      },
    });
    node.dispatchEvent(new Event("timeupdate"));
  });

  const current = player.locator(".letter-lyric-line.current");
  await expect(current).toContainText("很有夏天的感觉");
  await expect
    .poll(() => current.locator(".lyric-copy").evaluate((node) => getComputedStyle(node).animationName))
    .toBe("love-letter-focus-in");
  await expect
    .poll(() => current.evaluate((node) => getComputedStyle(node).filter))
    .toBe("none");

  const nearby = player.locator(".letter-lyric-line").filter({ hasText: "窗外的麻雀" });
  await expect
    .poll(() => nearby.evaluate((node) => getComputedStyle(node).transform))
    .not.toBe("none");

  await page.waitForTimeout(450);
  const focus = await player.locator(".letter-lyrics").boundingBox();
  const activeLine = await current.boundingBox();
  expect(Math.abs(activeLine.y + activeLine.height / 2 - (focus.y + focus.height * 0.54))).toBeLessThan(4);
  await player.screenshot({ path: "test-results/love-letter-detail.png" });

  // Clicking another lyric line while scrolling/browsing seeks to that line's time instead of closing detail view
  const scrollEl = player.locator(".letter-lyric-scroll");
  await scrollEl.dispatchEvent("wheel", { deltaY: 120 });
  await expect
    .poll(() =>
      player
        .locator(".letter-lyric-line.current .lyric-timestamp")
        .evaluate((el) => Number(getComputedStyle(el).opacity))
    )
    .toBeGreaterThan(0.3);
  const otherTsOpacity = await player
    .locator(".letter-lyric-line:not(.current) .lyric-timestamp")
    .first()
    .evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(otherTsOpacity).toBe(0);

  await nearby.click();
  await expect(player.locator(".letter-detail")).toBeVisible();
  await expect(player.locator(".letter-lyric-line.current")).toContainText("窗外的麻雀");

  // Click blank space to return to overview
  await player.locator(".letter-detail").click({ position: { x: 12, y: 12 } });
  await expect(player.locator(".letter-overview")).toBeVisible();

  // In fullscreen/immersive mode, clicking the lyric area still toggles between overview and scrolling lyrics
  await player.locator('button[aria-label="沉浸式歌词全屏"]').click({ force: true });
  await expect(player).toHaveClass(/immersive/);
  await expect(player.locator(".letter-overview")).toBeVisible();
  await player.locator(".letter-overview").click({ position: { x: 20, y: 20 } });
  await expect(player.locator(".letter-detail")).toBeVisible();
  await player.locator(".letter-detail").click({ position: { x: 12, y: 12 } });
  await expect(player.locator(".letter-overview")).toBeVisible();
});

test("love-letter supports font weight and padding adjustments, and default theme background settings work", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("sky:theme", JSON.stringify("love-letter"));
  });
  await page.goto("/player/demo");

  const player = page.locator(".love-letter-player");
  await player.locator(".letter-overview").click({ position: { x: 20, y: 20 } });
  const detail = player.locator(".letter-detail");
  await expect(detail).toBeVisible();

  const padBefore = await detail.evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));

  // Open settings and adjust padding & font weights
  await player.locator('button[aria-label="设置"]').click();
  const dialog = page.locator(".settings-panel");
  await expect(dialog).toBeVisible();

  const padInput = dialog.locator("label", { hasText: "全屏上下留白" }).locator("input");
  await padInput.fill("40");
  await padInput.dispatchEvent("change");

  const currWeightSelect = dialog.locator("label", { hasText: "当前句字重" }).locator("select");
  await currWeightSelect.selectOption("800");
  const otherWeightSelect = dialog.locator("label", { hasText: "其他句字重" }).locator("select");
  await otherWeightSelect.selectOption("600");

  const padAfter = await detail.evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
  expect(padAfter).toBeGreaterThan(padBefore + 40);

  const currWeight = await player
    .locator(".letter-lyric-line.current .lyric-original")
    .evaluate((el) => getComputedStyle(el).fontWeight);
  const otherWeight = await player
    .locator(".letter-lyric-line:not(.current) .lyric-original")
    .first()
    .evaluate((el) => getComputedStyle(el).fontWeight);
  expect(currWeight).toBe("800");
  expect(otherWeight).toBe("600");

  // Switch to default theme and verify backgroundBlur, backgroundBrightness, backgroundColor
  await dialog.locator(".settings-tabs button", { hasText: "主题" }).click();
  await dialog.locator(".theme-choice", { hasText: "默认" }).click();

  const blurSlider = dialog.locator("label", { hasText: "背景模糊度" }).locator('input[type="range"]');
  await blurSlider.fill("40");
  await blurSlider.dispatchEvent("input");

  const brightSlider = dialog.locator("label", { hasText: "背景亮度" }).locator('input[type="range"]');
  await brightSlider.fill("0.5");
  await brightSlider.dispatchEvent("input");

  const colorInput = dialog.locator("label", { hasText: "背景颜色" }).locator('input[type="color"]');
  await colorInput.fill("#ff3366");
  await colorInput.dispatchEvent("input");

  const filterValue = await page
    .locator(".player-sheet .blur-cover")
    .evaluate((el) => getComputedStyle(el).filter);
  expect(filterValue).toContain("blur(40px)");
  expect(filterValue).toContain("brightness(0.5)");

  const bgColorVar = await page
    .locator(".sky-app")
    .evaluate((el) => getComputedStyle(el).getPropertyValue("--theme-bg-color").trim());
  expect(bgColorVar).toBe("#ff3366");

  const lyricOffsetSlider = dialog.locator("label", { hasText: "歌词左右位置" }).locator('input[type="range"]');
  await lyricOffsetSlider.fill("15");
  await lyricOffsetSlider.dispatchEvent("input");

  const lyricOffsetVar = await page
    .locator(".lyrics-stage")
    .evaluate((el) => getComputedStyle(el).getPropertyValue("--lyric-offset-x").trim());
  expect(lyricOffsetVar).toBe("15%");
});

