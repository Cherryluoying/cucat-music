export const lyrics = '[00:00.000]窗外的麻雀\n[00:08.000]在电线杆上多嘴\n[00:16.000]你说这一句\n[00:24.000]很有夏天的感觉\n[00:32.000]手中的铅笔\n[00:40.000]在纸上来来回回\n[00:48.000]我用几行字形容\n[00:56.000]你是我的谁';
import { readFileSync } from 'node:fs';
const coverImage = readFileSync(new URL('../fonts/cover-default.png', import.meta.url));
export const fixtureConfig = {
  configEncryptionKey: 'fixture-only-not-a-production-secret',
  adminPassword: 'fixture-admin-password',
  adminSessionHours: 12,
  libraryEntryKey: 'fixture-key',
  openlistUrl: 'https://openlist.example',
  openlistRoot: '/',
  openlistToken: '',
  openlistPassword: '',
  metingApiUrl: 'https://meting.example/api',
  metingSource: 'tencent',
};
export function fixtureStorage() {
  const state = new Map(),
    calls = [];
  const files = {
    '/': [{
      name: '七里香',
      is_dir: true
    }, {
      name: '叶惠美',
      is_dir: true
    }],
    '/七里香': [{
      name: '周杰伦 - 七里香.flac',
      size: 180000000
    }, {
      name: '周杰伦 - 七里香.lrc'
    }, {
      name: '周杰伦 - 晴天.flac',
      size: 200000000
    }],
    '/叶惠美': [{
      name: '周杰伦 - 东风破.flac',
      size: 120000000
    }],
  };
  return {
    calls,
    state,
    getSetting: (key, fallback) => state.get(key) ?? fallback,
    setSettings: (values) => Object.entries(values).forEach(([key, value]) => state.set(key, value)),
    validate: async () => {},
    async fetch(url, options = {}) {
      calls.push({
        url: String(url),
        options
      });
      const parsed = new URL(url);
      if (parsed.hostname === 'openlist.example') {
        const body = JSON.parse(options.body);
        if (parsed.pathname.endsWith('/list')) return Response.json({
          code: 200,
          data: {
            content: files[body.path],
            total: files[body.path].length
          }
        });
        return Response.json({
          code: 200,
          data: {
            raw_url: body.path.endsWith('.lrc') ? 'https://lyrics.example/sidecar' : 'http://127.0.0.1:3219/audio.wav',
            provider: '189CloudPC'
          }
        });
      }
      if (parsed.hostname === 'lyrics.example') return new Response(lyrics);
      if (parsed.hostname === 'covers.example') return new Response(coverImage, { headers: { 'Content-Type': 'image/png' } });
      if (parsed.searchParams.get('type') === 'search') return Response.json([{
          id: '1',
          name: '七里香',
          artist: ['周杰伦'],
          album: '七里香',
          pic: 'https://covers.example/cover.jpg',
          lrc: 'https://lyrics.example/1'
        },
        {
          id: '2',
          name: '晴天',
          artist: ['周杰伦'],
          album: '叶惠美',
          pic: 'https://covers.example/cover.jpg',
          lrc: 'https://lyrics.example/2'
        },
        {
          id: '3',
          name: '东风破',
          artist: ['周杰伦'],
          album: '叶惠美',
          pic: 'https://covers.example/cover.jpg',
          lrc: 'https://lyrics.example/3'
        },
      ]);
      return new Response(lyrics);
    },
  };
}
