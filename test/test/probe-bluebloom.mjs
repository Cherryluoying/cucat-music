import { chromium } from "playwright";

function toneWav(seconds = 3, freq = 440, rate = 44100) {
  const samples = seconds * rate;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 12000);
    data.writeInt16LE(v, i * 2);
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

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("pageerror:", e.message));

await page.addInitScript(() => {
  window.__probe = { analyses: 0, maxAmp: 0, ctxStates: new Set(), acts: 0 };
  const AC = window.AudioContext || window.webkitAudioContext;
  const OrigAnalyser = AC.prototype.createAnalyser;
  AC.prototype.createAnalyser = function () {
    window.__probe.acts++;
    window.__probe.ctxStates.add(this.state);
    const node = OrigAnalyser.apply(this, arguments);
    const orig = node.getByteFrequencyData.bind(node);
    node.getByteFrequencyData = (arr) => {
      orig(arr);
      window.__probe.analyses++;
      let m = 0;
      for (let i = 0; i < arr.length; i++) if (arr[i] > m) m = arr[i];
      if (m > window.__probe.maxAmp) window.__probe.maxAmp = m;
      window.__probe.lastMax = m;
      window.__probe.ctxStates.add(this.state);
    };
    return node;
  };
});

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
await page.click(".visual-play").catch(() => console.log("no play button"));
await page.waitForTimeout(2200);

const probe = await page.evaluate(() => ({
  ...window.__probe,
  ctxStates: [...window.__probe.ctxStates],
  canvases: [...document.querySelectorAll("canvas")].map((c) => c.className),
}));
console.log(theme, JSON.stringify(probe));
await browser.close();

