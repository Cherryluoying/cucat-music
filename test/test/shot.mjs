import { chromium } from "playwright";

function toneWav(seconds = 6, freq = 440, rate = 44100) {
  const samples = seconds * rate;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    // 混合多个频率，模拟真实音乐频谱
    const t = i / rate;
    const v = Math.round(
      (Math.sin(2 * Math.PI * 110 * t) * 6000 +
        Math.sin(2 * Math.PI * 440 * t) * 4000 +
        Math.sin(2 * Math.PI * 1200 * t) * 3000 +
        Math.sin(2 * Math.PI * 3000 * t) * 1500) / 1.4
    );
    data.writeInt16LE(Math.max(-32000, Math.min(32000, v)), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write("RIFF"); head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write("data", 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const wav = toneWav();
const theme = process.argv[2] || "blue-bloom";
const tag = process.argv[3] || theme;

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("pageerror:", e.message));
await page.route("**/audio-tone.wav", (r) => r.fulfill({ status: 200, contentType: "audio/wav", body: wav }));
await page.route("**/api/v1/tracks/demo", (r) =>
  r.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ id: "demo", title: "七里香", artist: "周杰伦", album: "七里香",
      coverUrl: "/cover-default.png", lyrics: "", audioUrl: "/audio-tone.wav" }),
  })
);
await page.addInitScript((t) => localStorage.setItem("sky:theme", JSON.stringify(t)), theme);
await page.goto("http://127.0.0.1:3219/player/demo");
await page.waitForTimeout(1200);
await page.click(".visual-play").catch(() => {});
await page.waitForTimeout(2000);
await page.screenshot({ path: `test-results/shot-${tag}.png` });
await page.waitForTimeout(700);
await page.screenshot({ path: `test-results/shot-${tag}-b.png` });
await browser.close();
console.log("saved test-results/shot-" + tag + ".png");
