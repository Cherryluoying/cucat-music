// Explicit read-only metadata probe. Does not fetch audio or use cloud credentials.
const endpoints = [
  ['qijie-qq', 'https://api.qijieya.cn/meting/', 'tencent'],
  ['qijie-netease', 'https://api.qijieya.cn/meting/', 'netease'],
  ['qijie-kuwo', 'https://api.qijieya.cn/meting/', 'kuwo'],
  ['qijie-kugou', 'https://api.qijieya.cn/meting/', 'kugou'],
  ['injahow', 'https://api.injahow.cn/meting/', 'tencent'],
];
if (process.argv.includes('--covers')) {
  for (const keyword of ['陈奕迅 十年', '周杰伦 霍元甲', '周杰伦 七里香']) {
    try {
      const search = await fetch('https://api.qijieya.cn/meting/?' + new URLSearchParams({
        server: 'kugou',
        type: 'search',
        id: keyword
      }), {
        signal: AbortSignal.timeout(12000)
      });
      const rows = await search.json(),
        hash = new URL(rows[0].lrc).searchParams.get('id');
      const response = await fetch('https://m.kugou.com/app/i/getSongInfo.php?' + new URLSearchParams({
        cmd: 'playInfo',
        hash
      }), {
        signal: AbortSignal.timeout(12000)
      });
      const info = await response.json();
      const cover = info.album_img?.replace('{size}', '400').replace(/^http:/, 'https:');
      const img = await fetch(cover, {
        signal: AbortSignal.timeout(12000)
      });
      const reader = img.body.getReader(),
        first = await reader.read();
      await reader.cancel();
      console.log(JSON.stringify({
        keyword,
        title: info.songName,
        artist: info.singerName,
        host: new URL(cover).hostname,
        status: img.status,
        type: img.headers.get('content-type'),
        magic: Buffer.from(first.value || []).subarray(0, 8).toString('hex')
      }));
    } catch (error) {
      console.log(keyword, error.message);
    }
  }
  process.exit();
}
if (process.argv.includes('--services')) {
  const queries = [
    ['vkeys-qq', 'https://api.vkeys.cn/v2/music/tencent/search?word=周杰伦%20七里香'],
    ['vkeys-kugou', 'https://api.vkeys.cn/v2/music/kugou/search?word=周杰伦%20七里香'],
    ['kugou-info', 'https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=9218d81686c6ac681bc7ca621958ad6d'],
    ['kugou-web', 'https://wwwapi.kugou.com/yy/index.php?r=play/getdata&hash=9218d81686c6ac681bc7ca621958ad6d'],
    ['imeto-kugou', 'https://api.i-meto.com/meting/api?server=kugou&type=search&id=周杰伦%20七里香'],
  ];
  for (const [name, url] of queries) {
    try {
      const r = await fetch(url, {
          signal: AbortSignal.timeout(12000)
        }),
        body = await r.text();
      let data;
      try {
        data = JSON.parse(body);
      } catch {
        data = {
          text: body.slice(0, 300)
        };
      }
      console.log(name, r.status, JSON.stringify(data, (key, value) => /(?:url|token)/i.test(key) && !/img|pic|cover|image/i.test(key) ? undefined : value).slice(0, 3500));
    } catch (error) {
      console.log(name, error.message);
    }
  }
  process.exit();
}
for (let i = 0; i < endpoints.length; i += 2) {
  await Promise.all(endpoints.slice(i, i + 2).map(async ([name, base, server]) => {
    const url = new URL(base);
    for (const [key, value] of Object.entries({
        server,
        type: 'search',
        id: '周杰伦 七里香',
        keyword: '周杰伦 七里香'
      })) url.searchParams.set(key, value);
    const start = Date.now();
    try {
      const response = await fetch(url, {
          signal: AbortSignal.timeout(15000)
        }),
        text = await response.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = {
          nonJson: true
        };
      }
      const rows = Array.isArray(data) ? data : data.data;
      console.log(JSON.stringify({
        name,
        status: response.status,
        ms: Date.now() - start,
        result: Array.isArray(rows) ? rows.slice(0, 3).map(r => ({
          ...r,
          url: undefined
        })) : data
      }));
    } catch (error) {
      console.log(JSON.stringify({
        name,
        error: error.message
      }));
    }
  }));
}