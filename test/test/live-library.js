// Explicit, read-only upstream check: node test/live-library.js. Never fetches audio.
import {
  createLibrary
} from '../src/library.js';
import {
  config
} from '../src/config.js';
const metadataOnly = process.argv.includes('--metadata-only');
const sourceArg = process.argv.find(arg => arg.startsWith('--source='))?.slice('--source='.length);
const apiArg = process.argv.find(arg => arg.startsWith('--api='))?.slice('--api='.length);
const state = new Map();
const library = createLibrary({
  ...config,
  metingApiUrl: apiArg || config.metingApiUrl,
  metingSource: sourceArg || config.metingSource,
}, {
  getSetting: (key, fallback) => state.get(key) ?? fallback,
  setSettings: values => Object.entries(values).forEach(([key, value]) => state.set(key, value)),
  fetch: (url, options) => {
    if (metadataOnly && String(url).startsWith(config.openlistUrl + '/api/fs/')) return Promise.resolve(Response.json({
      code: 200,
      data: {
        content: [{
          name: '周杰伦 - 霍元甲.mp3'
        }, {
          name: '周杰伦 - 七里香.mp3'
        }, {
          name: '陈奕迅 - 十年.mp3'
        }, ],
        total: 3
      }
    }));
    return fetch(url, options);
  }
});
if (sourceArg) await library.saveSettings({
  metingApiUrl: apiArg || config.metingApiUrl,
  metingSource: sourceArg
});
const catalog = await library.publicCatalog();
console.log(JSON.stringify({
  albums: catalog.albums.length,
  tracks: catalog.tracks.length,
  source: library.settings().metingSource
}));
for (const track of metadataOnly ? catalog.tracks : [catalog.tracks.find(item => item.title === '七里香') || catalog.tracks[0]]) {
  if (!metadataOnly) console.log(JSON.stringify({
    title: track.title,
    audioHost: new URL(await library.play(track.id)).hostname
  }));
  try {
    const metadata = await library.metadata(track.id);
    console.log(JSON.stringify({
      title: track.title,
      artist: metadata.artist,
      lyricLength: metadata.lyrics.length,
      timed: /\[\d+:\d+/.test(metadata.lyrics),
      error: metadata.metadataError,
      coverHost: metadata.coverUrl ? new URL(metadata.coverUrl).hostname : null
    }));
    if (!metadata.lyrics) process.exitCode = 1;
    if (metadata.coverUrl) {
      const response = await fetch(metadata.coverUrl, {
        signal: AbortSignal.timeout(12000)
      });
      const reader = response.body.getReader(),
        chunk = await reader.read();
      await reader.cancel();
      const head = Buffer.from(chunk.value || []).subarray(0, 120);
      console.log(JSON.stringify({
        coverStatus: response.status,
        coverType: response.headers.get('content-type'),
        magic: head.subarray(0, 12).toString('hex'),
        ...(response.headers.get('content-type')?.includes('text') ? {
          text: head.toString('utf8')
        } : {})
      }));
    }
  } catch (error) {
    console.error(`Meting: ${error.message}`);
    process.exitCode = 1;
  }
}