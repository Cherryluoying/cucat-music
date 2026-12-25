import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { runIsolated, fixture } from "./management-fixture.mjs";

if (!process.argv[2]) runIsolated("management.browser.mjs");
else {
  const app = await fixture();
  const origin = await app.listen({host:"127.0.0.1",port:0});
  let browser;
  try {
    browser = await chromium.launch({channel:"msedge",headless:true});
    const page = await browser.newPage({viewport:{width:1280,height:840}});
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on("pageerror",error => { console.error(error); errors.push(error.message); });
    page.on("response",response => {
      if (response.status() >= 400 && response.url().includes("/internal/")) console.error(response.status(),response.url());
    });
    const button = name => page.getByRole("button",{name,exact:true});
    const nav = async name => {
      await page.getByRole("link",{name,exact:true}).click();
      await page.locator("header h2").getByText(name,{exact:true}).waitFor();
    };
    await page.goto(origin+"/manage");
    for (const input of await page.locator("input[type=password]").all()) await input.fill("temporary-password");
    await button("创建管理员账户").click();
    await button("进入后台").click();
    await nav("用户管理");
    await page.getByLabel("用户名",{exact:true}).fill("listener");
    await page.getByLabel("初始密码").fill("test-password");
    await button("创建用户").click();
    await page.locator(".record").getByText("listener",{exact:true}).waitFor();
    await nav("文章管理");
    await page.getByLabel("标题",{exact:true}).fill("新文章");
    await page.getByLabel("正文").fill("测试正文");
    await page.getByLabel("发布到音乐库").check();
    await button("保存并发布").click();
    await page.locator(".record").click();
    await button("删除文章").waitFor();
    await nav("歌曲管理");
    await page.locator(".record").first().click();
    await page.getByLabel("歌曲名称").fill("测试曲目");
    await button("保存歌曲").click();
    await page.locator(".notice").waitFor();
    await nav("歌词管理");
    await page.locator(".record").first().click();
    await page.locator("textarea").fill("test");
    await button("保存歌词").click();
    await page.locator(".notice").waitFor();
    for (const section of ["歌单编辑","日推歌单","日推排期","排行榜"]) {
      await nav(section);
      await page.getByLabel("名称",{exact:true}).fill(section);
      await button("添加").first().click();
      if (section !== "歌单编辑") await page.getByLabel("发布到音乐库").check();
      await page.locator(".save").click();
      await page.locator(".record").first().waitFor();
    }
    await nav("轮播图编辑");
    await button("添加轮播图").click();
    await button("保存轮播图").click();
    await page.locator(".notice").waitFor();
    await page.goto(origin+"/listen?key=test-library-key");
    await page.getByText("今日推荐 · 日推排期").waitFor();
    await page.getByText("排行榜 · 排行榜").waitFor();
    await button("音乐专栏").click();
    await page.locator("dialog .entry").click();
    await button("登录后发表评论").click();
    await page.locator("dialog input").first().fill("listener");
    await page.locator("dialog input[type=password]").fill("test-password");
    await button("登录").click();
    await button("保存昵称").waitFor();
    await button("返回评论").click();
    await page.locator("dialog textarea").fill("测试留言");
    await button("发表评论").click();
    await page.locator("dialog .entry").getByText("测试留言").waitFor();
    await page.goto(origin+"/manage#comments");
    await button("隐藏").click();
    await button("恢复显示").waitFor();
    await page.setViewportSize({width:390,height:844});
    const select = page.getByLabel("切换管理页面");
    for (const key of ["users","articles","comments","tracks","lyrics","playlists","daily","daily-playlists","rankings","banners"]) {
      await select.selectOption(key);
      await page.locator("header .admin-kicker").getByText("CUCAT MUSIC / "+key.toUpperCase(),{exact:true}).waitFor();
      await page.locator(key === "banners" ? ".banner-editor" : "fieldset:not([disabled])").first().waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),key + " overflow");
    }
    assert.deepEqual(errors,[]);
    console.log("Admin desktop, library publication, feedback moderation and mobile navigation passed");
  } finally { await browser?.close(); await app.close(); }
}
