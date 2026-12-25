import { chromium } from "playwright";

const theme = process.argv[2] || "blue-bloom";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("PAGEERROR:", e.message, "\n", (e.stack || "").split("\n").slice(0, 4).join("\n")));
page.on("console", (m) => {
  if (m.type() === "error") console.log("CONSOLE.ERROR:", m.text());
});
await page.addInitScript((t) => localStorage.setItem("sky:theme", JSON.stringify(t)), theme);
await page.goto("http://127.0.0.1:3219/player/demo");
await page.waitForTimeout(2500);
const html = await page.evaluate(() => {
  const app = document.querySelector("#app") || document.body;
  return { textLen: app.innerText.trim().length, className: document.querySelector(".sky-app")?.className || "(no sky-app)" };
});
console.log("DOM:", JSON.stringify(html));
await browser.close();
