// Read-only metadata/header diagnostics. Never print tokens or signed download URLs.
import {
  config
} from '../src/config.js';
const meting = 'https://api.qijieya.cn/meting/';
for (const q of ['server=tencent&type=search&id=霍元甲&limit=3', 'server=netease&type=search&id=霍元甲&limit=3']) {
  try {
    const r = await fetch(meting + '?' + new URLSearchParams(q), {
      signal: AbortSignal.timeout(15000)
    });
    console.log('CHECK', q, r.status, (await r.text()).slice(0, 1800));
  } catch (e) {
    console.log(e.message);
  }
}
async function list(action, body) {
  const r = await fetch(`${config.openlistUrl}/api/fs/${action}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(config.openlistToken ? {
        Authorization: config.openlistToken
      } : {})
    },
    body: JSON.stringify({
      password: config.openlistPassword,
      ...body
    }),
    signal: AbortSignal.timeout(20000)
  });
  const result = await r.json();
  if (result.code !== 200) throw new Error(`OpenList ${result.code}: ${result.message}`);
  return result.data;
}
try {
  const root = await list('list', {
    path: '/',
    page: 1,
    per_page: 200
  });
  console.log('ROOT', root.content.map(f => ({
    name: f.name,
    dir: f.is_dir
  })).filter(f => f.dir));
  const va = root.content.find(f => f.is_dir && /V\.?A/i.test(f.name));
  if (va) {
    const items = await list('list', {
      path: `/${va.name}`,
      page: 1,
      per_page: 200
    });
    console.log('VA', items.content.slice(0, 12).map(f => ({
      name: f.name,
      size: f.size,
      dir: f.is_dir
    })));
    const song = items.content.find(f => !f.is_dir && /\.(flac|mp3|m4a|wav|ape|wma)$/i.test(f.name));
    if (song) {
      const file = await list('get', {
        path: `/${va.name}/${song.name}`
      });
      console.log('FILE', {
        name: song.name,
        provider: file.provider,
        host: file.raw_url ? new URL(file.raw_url).hostname : null,
        protocol: file.raw_url ? new URL(file.raw_url).protocol : null,
        headerNames: Object.keys(file.header || {}),
        hasSign: !!file.sign,
        nonAscii: /[^\x00-\x7f]/.test(file.raw_url || ''),
        urlNormalizes: file.raw_url !== new URL(file.raw_url).href
      });
      if (file.raw_url) {
        const r = await fetch(file.raw_url, {
          method: 'HEAD',
          signal: AbortSignal.timeout(15000)
        });
        console.log('DIRECT HEAD', {
          status: r.status,
          host: new URL(r.url).hostname,
          type: r.headers.get('content-type'),
          ranges: r.headers.get('accept-ranges'),
          length: r.headers.get('content-length')
        });
        await r.body?.cancel();
        for (const headers of [{
            Range: 'bytes=0-1023'
          }, {
            Range: 'bytes=0-1023',
            Referer: 'https://music.cucor.cn/'
          }]) {
          const range = await fetch(file.raw_url, {
            headers,
            signal: AbortSignal.timeout(15000)
          });
          const reader = range.body.getReader();
          const chunk = await reader.read();
          await reader.cancel();
          console.log('RANGE', {
            referer: !!headers.Referer,
            status: range.status,
            range: range.headers.get('content-range'),
            magic: Buffer.from(chunk.value || []).subarray(0, 16).toString('hex')
          });
        }
        const {
          chromium
        } = await import('@playwright/test');
        const browser = await chromium.launch({
          channel: 'msedge',
          headless: true
        });
        try {
          for (const noReferrer of [false, true]) {
            const page = await browser.newPage();
            await page.route('https://music.cucor.cn/diagnostic', route => route.fulfill({
              contentType: 'text/html',
              body: `${noReferrer ? '<meta name="referrer" content="no-referrer">' : ''}<audio preload="metadata"></audio>`
            }));
            await page.goto('https://music.cucor.cn/diagnostic');
            const result = await page.evaluate(async url => {
              const audio = document.querySelector('audio');
              return await new Promise(resolve => {
                const timer = setTimeout(() => resolve({
                  timeout: true,
                  network: audio.networkState,
                  ready: audio.readyState
                }), 15000);
                audio.onloadedmetadata = () => {
                  clearTimeout(timer);
                  resolve({
                    duration: audio.duration
                  });
                  audio.pause();
                  audio.removeAttribute('src');
                  audio.load();
                };
                audio.onerror = () => {
                  clearTimeout(timer);
                  resolve({
                    error: audio.error?.code,
                    message: audio.error?.message
                  });
                };
                audio.src = url;
              });
            }, file.raw_url);
            console.log('BROWSER', {
              noReferrer,
              ...result
            });
            await page.close();
          }
        } finally {
          await browser.close();
        }
      }
    }
  }
} catch (e) {
  console.log('OPENLIST', e.message);
}