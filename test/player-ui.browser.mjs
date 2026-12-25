import assert from "node:assert/strict";
import { basename } from "node:path";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const server = await createServer({ server: { host: "127.0.0.1", port: 5291, open: false }, logLevel: "error" });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "msedge", headless: true,
    args: ["--enable-unsafe-swiftshader","--use-angle=swiftshader"] });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => { errors.push(e.message); console.error(e); });
  page.on("console", msg => {
    if (msg.type() === "error" || /Vue warn|PixiJS Warning|INVALID_OPERATION/.test(msg.text())) {
      errors.push(msg.text().slice(0,350));
      console.error(errors.at(-1));
    }
  });
  page.setDefaultTimeout(12000);
  await page.route("**/api/**", route => route.fulfill({ json: route.request().url().includes("tracks/")
    ? { id:"fixture", title:"测试曲目", artist:"测试", lyrics:"[00:00.00]测试", duration:120 }
    : { appearance:{} } }));
  await page.route("**/internal/**", route => route.fulfill({ json: {} }));
  const origin = server.resolvedUrls.local[0];
  await page.goto(origin+"player/fixture");
  await page.locator(".main-miniplayer__track-meta strong").filter({hasText:"测试曲目"}).waitFor();
  assert.equal(await page.locator(".cucat-app").evaluate(el => getComputedStyle(el).colorScheme), "light");
  assert.equal(await page.locator(".cucat-app").evaluate(el => getComputedStyle(el).getPropertyValue("--cucat-text").trim()), "#1c2940");
  await page.locator('.player-header [aria-label="打开设置"]').click({ force:true });
  await page.locator(".settings-tabs button").filter({hasText:"主题"}).click();
  await page.getByLabel("全局主题").selectOption("cucat.ink");
  await page.getByLabel("迷你播放器").selectOption("core.dock");
  await page.locator(".radio-option").filter({ hasText:"点阵频谱" }).click();
  await page.locator('canvas[data-mode="spectrum-dots"]').waitFor();
  await page.reload();
  await page.locator('[data-global-theme="cucat.ink"] [data-mini-player="core.dock"]').waitFor();
  await page.locator('canvas[data-mode="spectrum-dots"]').waitFor();
  await page.locator(".main-miniplayer__transport [aria-label='播放列表']").click();
  await page.locator(".queue-panel").waitFor();
  const result = await page.evaluate(async () => {
    const { PixiAudioVisualizer } = await import("/base/ui-api/visualizer.ts");
    const { visualizationSetting, visualizationMode } = await import("/base/ui-api/modes.ts");
    const visualizer = new PixiAudioVisualizer();
    const host = document.createElement("div");
    document.body.append(host);
    const spectrum = Float32Array.from({length: 1024}, (_,i) => 110 + 96*Math.sin(i*.65));
    const timeDomain = Float32Array.from({length: 2048}, (_,i) => 128 + 96*Math.sin(i*.017));
    const frame = { playing:true, timestamp:0, spectrum, timeDomain, rms:.5, progress:.1 };
    const checks = [];
    for (const gpu of [true,false]) {
      const original = HTMLCanvasElement.prototype.getContext;
      if (!gpu) HTMLCanvasElement.prototype.getContext = function(type, ...rest) {
        return type === "webgl2" ? null : original.call(this,type,...rest);
      };
      const instance = await visualizer.create(host,{mode:"spectrum-bars",color:"#000000"});
      HTMLCanvasElement.prototype.getContext = original;
      instance.resize(320,80,1.5);
      const canvas = host.querySelector("canvas");
      if (canvas.dataset.engine !== (gpu ? "pixi-webgl2" : "canvas2d")) throw Error(canvas.dataset.engine);
      for (const mode of visualizer.modes) {
        instance.configure({mode,color:"rgba(0,0,0,.9)",barCount:32});
        instance.update(frame);
        const {width:w,height:h} = canvas;
        let pixels;
        if (gpu) {
          const gl = canvas.getContext("webgl2");
          pixels = new Uint8Array(w*h*4);
          gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
          if (gl.getError()) throw Error(mode+" WebGL error");
        } else pixels = canvas.getContext("2d").getImageData(0,0,w,h).data;
        let active = 0;
        for (let i=3;i<pixels.length;i+=4) if (pixels[i]>25) {
          active++;
          if (pixels[i-1] || pixels[i-2] || pixels[i-3]) throw Error(mode+" tint");
        }
        if (!active || active === w*h || w !== 480 || h !== 120) throw Error(mode+" "+canvas.dataset.engine+" "+active+" "+w+"x"+h);
        checks.push([canvas.dataset.engine,mode,active]);
      }
      if (gpu) {
        canvas.dispatchEvent(new Event("webglcontextlost", {cancelable:true}));
        instance.update(frame);
        if (!host.querySelector('canvas[data-engine="canvas2d"]')) throw Error("Context loss fallback failed");
      }
      instance.dispose();
      instance.dispose();
      if (host.children.length) throw Error("canvas not released");
    }
    host.remove();
    return { checks, settings: visualizationSetting.options.slice(1).map(o=>visualizationMode(o.value)), modes:visualizer.modes };
  });
  assert.deepEqual(result.settings.sort(), result.modes.sort());
  console.table(result.checks);
  await page.locator('.queue-panel [aria-label="关闭播放列表"]').click();
  await page.locator('.player-header [aria-label="打开设置"]').click({ force:true });
  await page.locator(".settings-tabs button").filter({hasText:"主题"}).click();
  await page.evaluate(async () => {
    const { playerUi } = await import("/core/player/ui-registry.ts");
    const { GlobalThemeBase } = await import("/base/sdk/index.ts");
    const controller = new AbortController();
    window.unloadUI = () => controller.abort();
    const context = { signal:controller.signal, pluginId:"test.ui", pluginVersion:"1.0" };
    const api = {permissions:["ui.global-theme","ui.mini-player","playback.read","queue.read","audio.visualizer","audio.analyze"]};
    const services = playerUi.services(api,context);
    services.registerGlobalTheme(new GlobalThemeBase("test.theme","Test",{
      colorScheme:"light", variables:{"--cucat-accent":"#008080","--other":"red"}
    }));
    services.registerMiniPlayer({ id:"test.mini", title:"Test",
      async mount(host, initial, scopedApi) {
        if (scopedApi !== api || initial.viewProps || !initial.queue.entries.length) throw Error("wrong snapshot");
        host.dataset.testMini = initial.track.title;
        return { update(next) { host.dataset.testMini = next.track.title; }, dispose() { window.miniDisposed = true; } };
      }
    });
    services.registerMiniPlayer({ id:"test.crash",title:"Error",async mount(){ throw Error("expected fallback"); } });
    services.registerAudioVisualizer({ id:"test.vis",title:"Test",engine:"canvas2d",modes:["spectrum-dots"],
      async create(host) {
        return { update(frame) { host.dataset.frame = String(frame.spectrum instanceof Float32Array); },
          resize(){}, dispose(){window.visDisposed = true;} };
      }
    });
  });
  await page.getByLabel("全局主题").selectOption("test.theme");
  await page.getByLabel("迷你播放器").selectOption("test.mini");
  await page.getByLabel("可视化渲染器").selectOption("test.vis");
  await page.locator('[data-frame=true]').waitFor({state:"attached"});
  await page.locator('[data-test-mini="测试曲目"]').waitFor({state:"attached"});
  assert.deepEqual(await page.locator(".cucat-app").evaluate(el=>[el.style.getPropertyValue("--cucat-accent"),el.style.getPropertyValue("--other")]),["#008080",""]);
  await page.getByLabel("迷你播放器").selectOption("test.crash");
  await page.locator(".main-miniplayer").waitFor();
  await page.evaluate(()=>window.unloadUI());
  await page.locator('[data-global-theme="cucat.default"] [data-mini-player="core.glass"]').waitFor();
  await page.locator('canvas[data-mode="spectrum-dots"]').waitFor();
  assert.ok(await page.evaluate(()=>window.miniDisposed && window.visDisposed));
  await page.locator(".theme-choice").filter({hasText:"蓝花回声"}).click();
  await page.locator('.progress-visualizer canvas[data-mode="wave-packet"]').waitFor({state:"attached"});
  await page.locator(".theme-choice").filter({hasText:"情书"}).click();
  await page.locator('.letter-overview-visualizer canvas[data-mode="envelope-upper"]').waitFor({state:"attached"});
  await page.goto(origin+"manage");
  await page.locator("#app > *").first().waitFor({state:"attached"});
  assert.equal(await page.locator("[data-global-theme],.cucat-app").count(),0);
  if (process.argv.includes("--built")) {
    await page.route("**/player/fixture",route=>route.fulfill({path:"dist/player/core/fallback-theme/index.html"}));
    await page.route("**/assets/*",route=>route.fulfill({path:"dist/player/assets/"+basename(new URL(route.request().url()).pathname)}));
    await page.evaluate(()=>localStorage.setItem("sky:theme",JSON.stringify("default")));
    await page.goto(origin+"player/fixture");
    await page.locator('canvas[data-mode="spectrum-dots"][data-engine="pixi-webgl2"]').waitFor();
    await page.locator('.player-header [aria-label="打开设置"]').click({ force:true });
    await page.locator(".settings-tabs button").filter({hasText:"主题"}).click();
    await page.locator(".theme-choice").filter({hasText:"蓝花回声"}).click();
    await page.locator('.progress-visualizer canvas[data-mode="wave-packet"]').waitFor({state:"attached"});
    await page.locator(".theme-choice").filter({hasText:"情书"}).click();
    await page.locator('.letter-overview-visualizer canvas[data-mode="envelope-upper"]').waitFor({state:"attached"});
    console.log("Production themes passed");
  }
  assert.deepEqual(errors,[]);
  console.log("Player UI passed");
} finally {
  await browser?.close();
  await server.close();
}
