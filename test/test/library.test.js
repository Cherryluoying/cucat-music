import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  createLibrary,
  downloadUrl,
  normalizeLyrics,
  registerLibraryRoutes
} from '../src/library.js';
import {
  fixtureConfig,
  fixtureStorage,
  lyrics
} from './fixtures.js';
import {
  parseLyrics,
  activeLine
} from '../web/src/lib/lyrics.js';

test('nested mount containers expose child albums and direct singles with stable per-file metadata', async () => {
  const storage = fixtureStorage();
  const files = {
    '/': [{
      name: 'CloudA',
      is_dir: true
    }, {
      name: 'CloudB',
      is_dir: true
    }, {
      name: 'Root.mp3'
    }],
    '/CloudA': [{
      name: 'AlbumA',
      is_dir: true
    }, {
      name: 'Loose.mp3'
    }],
    '/CloudA/AlbumA': [{
      name: 'SongA.flac'
    }],
    '/CloudB': [{
      name: 'Albums',
      is_dir: true
    }, {
      name: 'LooseB.flac'
    }],
    '/CloudB/Albums': [{
      name: 'AlbumB',
      is_dir: true
    }],
    '/CloudB/Albums/AlbumB': [{
      name: 'SongB.flac'
    }],
  };
  storage.fetch = async (_url, options) => {
    const directory = JSON.parse(options.body).path;
    return Response.json({
      code: 200,
      data: {
        content: files[directory],
        total: files[directory].length
      }
    });
  };
  const library = createLibrary(fixtureConfig, storage);
  const before = await library.publicCatalog();
  const song = before.tracks.find(t => t.title === 'SongA');
  await library.customize(song.id, {
    lyrics: '[00:01]custom lyric'
  });
  await library.favorite(song.id, true);
  await library.saveDirectories({
    mountPoints: [{
      path: '/CloudA/',
      name: '网盘A挂载点'
    }, {
      path: '/CloudB',
      name: '网盘B挂载点'
    }]
  });
  const catalog = await library.publicCatalog();
  assert.deepEqual(catalog.albums.filter(a => !a.isSingles).map(a => a.title), ['AlbumA', 'AlbumB']);
  assert.equal(catalog.tracks.filter(t => t.isSingle).length, 3);
  assert.equal(catalog.tracks.find(t => t.title === 'Loose').album, '网盘A挂载点');
  assert.equal(catalog.tracks.find(t => t.id === song.id).lyrics, '[00:01]custom lyric');
  assert.equal(catalog.tracks.find(t => t.id === song.id).favorite, true);
  assert.equal(catalog.directories.length, 6);
  const restarted = await createLibrary(fixtureConfig, storage).publicCatalog();
  assert.deepEqual(restarted.directorySettings, catalog.directorySettings);
  for (const mountPoints of [
      [{
        path: '/CloudA/../other',
        name: 'bad'
      }],
      [{
        path: 'relative',
        name: 'bad'
      }],
      [{
        path: '/CloudA',
        name: ''
      }],
      [{
        path: '/CloudA',
        name: 'A'
      }, {
        path: '/CloudA/',
        name: 'dup'
      }]
    ]) {
    await assert.rejects(library.saveDirectories({
      mountPoints
    }));
  }
  assert.deepEqual((await library.publicCatalog()).directorySettings, catalog.directorySettings);
});

test('browser-observed duration persists without downloading or probing audio', async () => {
  const storage = fixtureStorage(),
    library = createLibrary(fixtureConfig, storage);
  const song = (await library.publicCatalog()).tracks[0];
  await library.customize(song.id, {
    lyrics: '[00:01]original'
  });
  assert.equal((await library.saveDuration(song.id, 245.7)).duration, 245.7);
  const restarted = (await createLibrary(fixtureConfig, storage).publicCatalog()).tracks.find(t => t.id === song.id);
  assert.equal(restarted.duration, 245.7);
  assert.equal(restarted.lyrics, '[00:01]original');
  assert.ok(storage.calls.every(call => call.url.endsWith('/api/fs/list')));
  for (const invalid of [0, -1, Infinity, null, '245', 86401]) await assert.rejects(library.saveDuration(song.id, invalid));
});

test('album catalog, stable IDs and persistent favorites without audio downloads', async () => {
  const storage = fixtureStorage(),
    library = createLibrary(fixtureConfig, storage);
  const catalog = await library.publicCatalog();
  assert.equal(catalog.albums.length, 2);
  assert.equal(catalog.tracks.length, 3);
  const track = catalog.tracks.find(t => t.title === '七里香');
  assert.equal(track.artist, '周杰伦');
  assert.equal(track.album, '七里香');
  await library.favorite(track.id, true);
  assert.equal((await createLibrary(fixtureConfig, storage).publicCatalog()).tracks.find(t => t.id === track.id).favorite, true);
  assert.ok(storage.calls.every(c => c.url.endsWith('/api/fs/list')));
});
test('fresh cloud track returns its same-origin stream without fetching audio', async () => {
  const storage = fixtureStorage(),
    library = createLibrary(fixtureConfig, storage);
  const track = (await library.publicCatalog()).tracks[0];
  assert.equal(await library.play(track.id), `/internal/library/stream/${track.id}`);
  assert.equal(storage.calls.at(-1).url, 'https://openlist.example/api/fs/get');
  assert.equal(storage.calls.some(c => c.url.includes('audio.wav')), false);
});

test('local OpenList API keeps authenticated requests private and browser cover links public', async () => {
  const storage = fixtureStorage(),
    calls = [];
  storage.fetch = async (url, options) => {
    calls.push(String(url));
    assert.equal(new URL(url).origin, 'http://127.0.0.1:5244');
    assert.equal(options.headers.Authorization, 'fixture-token');
    const body = JSON.parse(options.body);
    assert.equal(body.password, 'fixture-password');
    if (String(url).endsWith('/list')) return Response.json({
      code: 200,
      data: {
        total: 2,
        content: [{
          name: 'Artist - Song.flac'
        }, {
          name: 'cover.jpg',
          sign: 'fixture-sign'
        }, ]
      }
    });
    assert.equal(body.path, '/Artist - Song.flac');
    return Response.json({
      code: 200,
      data: {
        raw_url: 'https://cloud.example/song.flac'
      }
    });
  };
  const library = createLibrary({
    ...fixtureConfig,
    openlistApiUrl: 'http://127.0.0.1:5244/',
    openlistToken: 'fixture-token',
    openlistPassword: 'fixture-password'
  }, storage);
  const catalog = await library.publicCatalog();
  assert.equal(catalog.albums[0].coverUrl, 'https://openlist.example/d/cover.jpg?sign=fixture-sign');
  assert.equal(catalog.tracks[0].coverUrl, catalog.albums[0].coverUrl);
  assert.equal(JSON.stringify(catalog).includes('127.0.0.1'), false);
  assert.equal(JSON.stringify(catalog).includes('fixture-token'), false);
  assert.equal(await library.play(catalog.tracks[0].id), `/internal/library/stream/${catalog.tracks[0].id}`);
  assert.deepEqual(calls, ['http://127.0.0.1:5244/api/fs/list', 'http://127.0.0.1:5244/api/fs/get']);
});

test('catalog connection errors expose useful causes instead of fetch failed', async () => {
  for (const [code, message] of [
      ['ENOTFOUND', /DNS/],
      ['CERT_HAS_EXPIRED', /TLS/],
      ['ECONNREFUSED', /连接被拒绝/],
      ['UND_ERR_CONNECT_TIMEOUT', /超时/]
    ]) {
    const storage = fixtureStorage();
    storage.fetch = async () => {
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('network'), {
          code
        })
      });
    };
    const app = Fastify();
    await registerLibraryRoutes(app, fixtureConfig, storage, '/unused');
    try {
      const entry = await app.inject('/listen?key=fixture-key');
      const cookie = entry.headers['set-cookie'].split(';')[0];
      const response = await app.inject({
        url: '/internal/library/catalog?refresh=1',
        headers: {
          cookie
        }
      });
      assert.equal(response.statusCode, 502);
      assert.match(response.json().error, message);
      assert.ok(response.json().error.includes(code));
    } finally {
      await app.close();
    }
  }
});

test('failed child directory keeps healthy albums and recovers on refresh', async () => {
  const storage = fixtureStorage(),
    fetcher = storage.fetch;
  let broken = true;
  storage.fetch = (url, options) => {
    if (broken && JSON.parse(options.body).path === '/叶惠美') return Promise.resolve(Response.json({
      code: 500,
      message: 'mount offline'
    }));
    return fetcher(url, options);
  };
  const library = createLibrary(fixtureConfig, storage);
  const partial = await library.publicCatalog();
  assert.equal(partial.albums.length, 1);
  assert.equal(partial.tracks.length, 2);
  assert.equal(partial.stale, true);
  assert.match(partial.warnings[0], /叶惠美.*mount offline/);
  broken = false;
  const recovered = await library.publicCatalog(true);
  assert.equal(recovered.tracks.length, 3);
  assert.equal(recovered.stale, false);
  assert.deepEqual(recovered.warnings, []);
  broken = true;
  const cached = await library.publicCatalog(true);
  assert.equal(cached.tracks.length, 3);
  assert.match(cached.warnings[0], /已保留上次目录/);
});

test('catalog snapshot survives root outage and restart but is scoped to storage', async () => {
  const storage = fixtureStorage(),
    fetcher = storage.fetch;
  const library = createLibrary(fixtureConfig, storage);
  const initial = await library.publicCatalog();
  await library.favorite(initial.tracks[0].id, true);
  storage.fetch = async () => {
    throw new TypeError('fetch failed');
  };
  const restarted = createLibrary(fixtureConfig, storage);
  const offline = await restarted.publicCatalog(true);
  assert.deepEqual(offline.tracks.map(t => t.id), initial.tracks.map(t => t.id));
  assert.equal(offline.tracks[0].favorite, true);
  assert.equal(offline.stale, true);
  assert.match(offline.warnings[0], /正在显示上次目录/);
  await assert.rejects(createLibrary({
    ...fixtureConfig,
    openlistRoot: '/different'
  }, storage).publicCatalog(), /网络连接失败/);
  await assert.rejects(createLibrary({
    ...fixtureConfig,
    openlistUrl: 'https://other.example'
  }, storage).publicCatalog(), /网络连接失败/);
  storage.fetch = fetcher;
  const recovered = await createLibrary(fixtureConfig, storage).publicCatalog(true);
  assert.equal(recovered.stale, false);
  assert.deepEqual(recovered.warnings, []);
});

test('concurrent refreshes share a scan and successful removals are not restored from cache', async () => {
  const storage = fixtureStorage(),
    fetcher = storage.fetch;
  let calls = 0,
    empty = false;
  storage.fetch = async (url, options) => {
    calls++;
    if (empty && JSON.parse(options.body).path === '/') return Response.json({
      code: 200,
      data: {
        content: [],
        total: 0
      }
    });
    return fetcher(url, options);
  };
  const library = createLibrary(fixtureConfig, storage);
  await library.publicCatalog();
  calls = 0;
  empty = true;
  const results = await Promise.all([library.publicCatalog(true), library.publicCatalog(true), library.publicCatalog(true)]);
  assert.equal(calls, 1);
  assert.ok(results.every(result => result.tracks.length === 0 && !result.stale));
});
test('Meting/sidecar lyrics and custom uploads retain priority', async () => {
  const storage = fixtureStorage(),
    library = createLibrary(fixtureConfig, storage);
  const track = (await library.publicCatalog()).tracks.find(t => t.title === '七里香');
  await library.customize(track.id, {
    lyrics: '[00:01]custom',
    cover: 'data:image/png;base64,AAAA',
    albumCover: true
  });
  const result = await library.metadata(track.id);
  assert.equal(result.lyrics, '[00:01]custom');
  assert.equal(result.coverUrl, 'data:image/png;base64,AAAA');
  await library.customize(track.id, {
    lyrics: null
  });
  assert.equal((await library.metadata(track.id)).lyrics, lyrics);
  const updated = await library.metadata(track.id, {
    candidateId: '1'
  });
  assert.equal(updated.lyrics, lyrics);
  assert.equal((await library.publicCatalog()).albums.find(a => a.id === track.albumId).coverUrl, 'data:image/png;base64,AAAA');
  await assert.rejects(() => library.customize(track.id, {
    cover: 'data:image/svg+xml;base64,AAAA'
  }));
});

test('automatic lyrics and cover matching are persisted and skipped on later opens', async () => {
  const storage = fixtureStorage(),
    library = createLibrary(fixtureConfig, storage);
  const track = (await library.publicCatalog()).tracks.find(t => t.title === '七里香');
  await library.metadata(track.id);
  const afterLyrics = storage.calls.length;
  await library.metadata(track.id);
  assert.equal(storage.calls.length, afterLyrics);

  const coverTrack = (await library.publicCatalog()).tracks.find(t => t.title === '晴天');
  await library.metadata(coverTrack.id, {
    coverOnly: true
  });
  const afterCover = storage.calls.length;
  await library.metadata(coverTrack.id, {
    coverOnly: true
  });
  assert.equal(storage.calls.length, afterCover);
  assert.equal((await library.publicCatalog()).albums.find(a => a.id === coverTrack.albumId).metadataNeedsRefresh, false);
});

test('Meting search candidate covers use the same-origin artwork proxy', async () => {
  const storage = fixtureStorage();
  const library = createLibrary(fixtureConfig, storage);
  const track = (await library.publicCatalog()).tracks.find(item => item.title === '七里香');
  const [candidate] = await library.matches(track.id, '周杰伦 七里香');

  assert.match(candidate.coverProxyUrl, /^\/internal\/library\/remote-artwork\?url=/);
  const image = await library.remoteArtwork('https://covers.example/cover.jpg');
  assert.equal(image.type, 'image/png');
  assert.ok(image.body.length > 0);
});

test('supported lyric matching and lyric retrieval use LDDC without Meting search fallback', async () => {
  const storage = fixtureStorage();
  const upstreamRequests = [];
  const lddcLyrics = '[00:01.000]LDDC lyric';
  storage.fetch = async (url, options = {}) => {
    const parsed = new URL(url);
    if (parsed.hostname === 'openlist.example') return fixtureStorage().fetch(url, options);
    upstreamRequests.push({ url: parsed, options });
    if (parsed.hostname === 'api.cucor.cn' && parsed.pathname === '/music/api/search') {
      const payload = JSON.parse(options.body);
      assert.equal(payload.source, 'NE');
      return Response.json({ results: [{
        id: 'lddc-ne-1',
        title: '晴天',
        artist: '周杰伦',
        album: '七里香',
        source: 'NE'
      }] });
    }
    if (parsed.hostname === 'api.cucor.cn' && parsed.pathname === '/music/api/lyrics') {
      const payload = JSON.parse(options.body);
      assert.equal(payload.song_id, 'lddc-ne-1');
      assert.equal(payload.source, 'NE');
      return new Response(lddcLyrics);
    }
    throw new Error(`Unexpected lyric matching request: ${parsed.href}`);
  };
  const library = createLibrary({
    ...fixtureConfig,
    lddcApiUrl: 'https://api.cucor.cn/music/',
    metingSource: 'netease'
  }, storage);
  const track = (await library.publicCatalog()).tracks.find((item) => item.title === '晴天');

  const updated = await library.metadata(track.id);
  assert.equal(updated.lyrics, lddcLyrics);
  assert.equal(upstreamRequests.length, 2);
  assert.equal(upstreamRequests[0].url.pathname, '/music/api/search');
  assert.equal(upstreamRequests[1].url.pathname, '/music/api/lyrics');
  assert.ok(upstreamRequests.every(({ url }) => url.hostname === 'api.cucor.cn'));
});

test('changing the provider does not invalidate other songs or an album', async () => {
  const storage = fixtureStorage(),
    library = createLibrary(fixtureConfig, storage);
  const catalog = await library.publicCatalog();
  const first = catalog.tracks.find(t => t.title === '七里香');
  const second = catalog.tracks.find(t => t.title === '晴天');
  await library.metadata(first.id);
  const beforeSwitch = storage.calls.length;
  await library.saveSettings({
    metingApiUrl: fixtureConfig.metingApiUrl,
    metingSource: 'netease'
  });
  // A cached song remains untouched after a global source change.
  await library.metadata(first.id);
  assert.equal(storage.calls.length, beforeSwitch);
  // An untouched song is still eligible for its own automatic attempt.
  await library.metadata(second.id);
  assert.ok(storage.calls.length > beforeSwitch);
  const beforeManual = storage.calls.length;
  // Explicitly rematching only the first song may use the new provider.
  await library.metadata(first.id, {
    candidateId: '1'
  });
  assert.ok(storage.calls.length > beforeManual);
  assert.equal((await library.publicCatalog()).albums.find(a => a.id === first.albumId).metadataNeedsRefresh, false);
});
test('sidecar lyrics work when Meting is unavailable', async () => {
  const storage = fixtureStorage(),
    fetcher = storage.fetch;
  storage.fetch = (url, options) => {
    if (String(url).includes('meting.example')) throw new Error('offline');
    return fetcher(url, options);
  };
  const library = createLibrary(fixtureConfig, storage);
  const track = (await library.publicCatalog()).tracks.find(t => t.title === '七里香');
  assert.equal((await library.metadata(track.id)).lyrics, lyrics);
});

test('Moeyao single/lrc API uses public search IDs without fetching Meting audio', async () => {
  const storage = fixtureStorage(),
    fetcher = storage.fetch,
    remote = [];
  storage.fetch = async (url, options) => {
    const parsed = new URL(url);
    remote.push(parsed);
    if (parsed.hostname === 'c.y.qq.com') return Response.json({
      code: 0,
      data: {
        song: {
          list: [{
            songmid: '0039MnYb0qxYhV',
            songname: '晴天',
            singer: [{
              name: '周杰伦'
            }],
            albumname: '叶惠美'
          }, ]
        }
      }
    });
    if (parsed.hostname === 'api.moeyao.cn') {
      if (parsed.searchParams.get('type') === 'single') return Response.json({
        name: '晴天',
        artist: '周杰伦',
        cover: 'https://covers.example/cover.jpg',
        lrc: 'https://lyrics.example/1'
      });
      assert.equal(parsed.searchParams.get('type'), 'lrc');
      return new Response(lyrics);
    }
    return fetcher(url, options);
  };
  const library = createLibrary({
    ...fixtureConfig,
    metingApiUrl: 'https://api.moeyao.cn/meting/'
  }, storage);
  await library.saveSettings({
    metingApiUrl: 'https://api.moeyao.cn/meting/',
    metingSource: 'tencent'
  });
  const track = (await library.publicCatalog()).tracks.find(t => t.title === '晴天');
  const metadata = await library.metadata(track.id);
  assert.equal(metadata.lyrics, lyrics);
  assert.equal(new URL(metadata.coverUrl).searchParams.get('type'), 'cover');
  assert.equal(new URL(metadata.coverUrl).searchParams.get('id'), '0039MnYb0qxYhV');
  assert.equal((await library.matches(track.id, '0039MnYb0qxYhV'))[0].title, '晴天');
  assert.ok(remote.every(url => !['url', 'song'].includes(url.searchParams.get('type'))));
});
test('Qijie migration refreshes lyrics after cover hydration and uses QQ album IDs', async () => {
  const storage = fixtureStorage(),
    fetcher = storage.fetch;
  let lyricRequests = 0;
  storage.state.set('library:settings', JSON.stringify({
    metingApiUrl: 'https://api.moeyao.cn/meting/',
    metingSource: 'tencent'
  }));
  storage.fetch = async (url, options) => {
    const parsed = new URL(url);
    if (parsed.hostname === 'api.qijieya.cn') {
      if (parsed.searchParams.get('type') === 'search') return Response.json([]);
      assert.equal(parsed.searchParams.get('type'), 'lrc');
      lyricRequests += 1;
      return new Response('[00:01]新接口歌词');
    }
    if (parsed.hostname === 'c.y.qq.com') return Response.json({
      code: 0,
      data: {
        song: {
          list: [{
            songmid: '0039MnYb0qxYhV',
            songname: '晴天',
            singer: [{
              name: '周杰伦'
            }],
            albummid: 'album-id',
            albumname: '叶惠美'
          }, ]
        }
      }
    });
    return fetcher(url, options);
  };
  const library = createLibrary(fixtureConfig, storage);
  const track = (await library.publicCatalog()).tracks.find(t => t.title === '晴天');
  storage.state.set(`library:track:${track.id}`, JSON.stringify({
    lyrics: '[00:00]旧缓存',
    metadataChecked: true
  }));
  assert.equal(library.settings().metingApiUrl, 'https://api.qijieya.cn/meting/');
  assert.equal(library.settings().metingSource, 'kugou');
  await library.saveSettings({
    metingApiUrl: 'https://api.qijieya.cn/meting/',
    metingSource: 'tencent'
  });
  assert.equal(library.settings().metingSource, 'tencent');
  const cover = await library.metadata(track.id, {
    coverOnly: true
  });
  assert.equal(new URL(cover.coverUrl).searchParams.get('type'), 'pic');
  assert.equal(new URL(cover.coverUrl).searchParams.get('id'), 'album-id');
  assert.equal(new URL(cover.coverUrl).searchParams.get('cover'), '1000');
  assert.equal(lyricRequests, 0);
  assert.equal((await library.metadata(track.id)).lyrics, '[00:01]新接口歌词');
  assert.equal(lyricRequests, 1);
  await library.metadata(track.id);
  assert.equal(lyricRequests, 1);
  await library.customize(track.id, {
    lyrics: '[00:02]上传的歌词'
  });
  assert.equal((await library.metadata(track.id)).lyrics, '[00:02]上传的歌词');
});

test('Meting search HTTP 500, HTML and timeout fall back to native search', async () => {
  for (const failure of ['500', 'html', 'timeout']) {
    const storage = fixtureStorage(),
      fetcher = storage.fetch;
    let nativeCalls = 0;
    storage.fetch = async (url, options) => {
      const parsed = new URL(url);
      if (parsed.hostname === 'api.qijieya.cn') {
        if (parsed.searchParams.get('type') === 'search') {
          if (failure === 'timeout') throw new DOMException('timeout', 'TimeoutError');
          return new Response('<html>upstream error</html>', {
            status: failure === '500' ? 500 : 200
          });
        }
        assert.equal(parsed.searchParams.get('type'), 'lrc');
        return new Response('[00:01]恢复的歌词');
      }
      if (parsed.hostname === 'c.y.qq.com') {
        nativeCalls++;
        return Response.json({
          code: 0,
          data: {
            song: {
              list: [{
                songmid: '0039MnYb0qxYhV',
                songname: '晴天',
                singer: [{
                  name: '周杰伦'
                }],
                albummid: 'album-id'
              }]
            }
          }
        });
      }
      return fetcher(url, options);
    };
    const library = createLibrary({
      ...fixtureConfig,
      metingApiUrl: 'https://api.qijieya.cn/meting/'
    }, storage);
    await library.saveSettings({
      metingApiUrl: 'https://api.qijieya.cn/meting/',
      metingSource: 'tencent'
    });
    const track = (await library.publicCatalog()).tracks.find(t => t.title === '晴天');
    const result = await library.metadata(track.id);
    assert.equal(result.lyrics, '[00:01]恢复的歌词', failure);
    assert.equal(result.metadataError, '');
    assert.equal(nativeCalls, 1);
  }
});

test('Kugou uses matching artist, timed lyrics and HTTPS album images without QQ or audio', async () => {
  const storage = fixtureStorage(),
    fetcher = storage.fetch,
    calls = [];
  const hash = '9218d81686c6ac681bc7ca621958ad6d';
  let coverUnavailable = false;
  storage.fetch = async (url, options) => {
    const parsed = new URL(url);
    calls.push(parsed);
    if (parsed.hostname === 'api.qijieya.cn') {
      assert.equal(parsed.searchParams.get('server'), 'kugou');
      if (parsed.searchParams.get('type') === 'search') return Response.json([{
          name: '晴天',
          artist: '其他歌手',
          lrc: `https://api.qijieya.cn/meting/?server=kugou&type=lrc&id=${'a'.repeat(32)}`
        },
        {
          name: '晴天',
          artist: '周杰伦',
          pic: 'https://api.qijieya.cn/broken-pic',
          lrc: `https://api.qijieya.cn/meting/?server=kugou&type=lrc&id=${hash}`
        },
      ]);
      assert.equal(parsed.searchParams.get('id'), hash);
      assert.equal(parsed.searchParams.get('type'), 'lrc');
      return new Response('[00:01]酷狗歌词');
    }
    if (parsed.hostname === 'm.kugou.com') {
      assert.equal(parsed.searchParams.get('hash'), hash);
      return coverUnavailable ? new Response('', {
        status: 500
      }) : Response.json({
        album_img: 'http://imge.kugou.com/stdmusic/{size}/album.jpg',
        url: 'https://audio.invalid/do-not-fetch'
      });
    }
    return fetcher(url, options);
  };
  storage.state.set('library:settings', JSON.stringify({
    metingApiUrl: 'https://api.qijieya.cn/meting/',
    metingSource: 'tencent',
    endpointVersion: 2
  }));
  const library = createLibrary(fixtureConfig, storage);
  const track = (await library.publicCatalog()).tracks.find(t => t.title === '晴天');
  assert.equal(library.settings().metingSource, 'kugou');
  coverUnavailable = true;
  const noCover = await library.metadata(track.id);
  assert.equal(noCover.lyrics, '[00:01]酷狗歌词');
  assert.equal(noCover.coverUrl, '');
  assert.ok(noCover.coverError);
  assert.equal(noCover.metadataNeedsRefresh, false);
  coverUnavailable = false;
  const result = await library.metadata(track.id, {
    coverOnly: true,
    force: true
  });
  assert.equal(result.coverUrl, 'https://imge.kugou.com/stdmusic/400/album.jpg');
  assert.equal(result.lyrics, '[00:01]酷狗歌词');
  assert.equal(result.metadataNeedsRefresh, false);
  await library.customize(track.id, {
    lyrics: '[00:02]自定义歌词',
    cover: 'data:image/png;base64,AAAA'
  });
  const custom = await library.metadata(track.id);
  assert.equal(custom.lyrics, '[00:02]自定义歌词');
  assert.equal(custom.coverUrl, 'data:image/png;base64,AAAA');
  assert.ok(calls.every(url => !['c.y.qq.com', 'audio.invalid'].includes(url.hostname)));
});

test('upstream outage preserves cached/custom lyrics and retries after recovery', async () => {
  const storage = fixtureStorage(),
    fetcher = storage.fetch;
  let outage = true,
    lyricOutage = false;
  storage.fetch = (url, options) => {
    const parsed = new URL(url);
    if (outage && ['meting.example', 'c.y.qq.com'].includes(parsed.hostname)) return Promise.resolve(new Response('', {
      status: 500
    }));
    if (lyricOutage && parsed.hostname === 'lyrics.example') return Promise.resolve(new Response('', {
      status: 500
    }));
    return fetcher(url, options);
  };
  const app = Fastify();
  const library = await registerLibraryRoutes(app, fixtureConfig, storage, '/unused');
  try {
    const track = (await library.publicCatalog()).tracks.find(t => t.title === '晴天');
    storage.state.set(`library:track:${track.id}`, JSON.stringify({
      lyrics: '[00:00]旧缓存',
      lyricSource: 'old'
    }));
    const entry = await app.inject('/listen?key=fixture-key'),
      cookie = entry.headers['set-cookie'].split(';')[0];
    const login = await app.inject({
      method: 'POST',
      url: '/internal/library/admin-login',
      headers: {
        cookie,
        'x-library-request': '1'
      },
      payload: {
        password: fixtureConfig.adminPassword
      }
    });
    assert.equal(login.statusCode, 200);
    const adminCookie = `${cookie}; ${login.headers['set-cookie'].split(';')[0]}`;
    const request = await app.inject({
      method: 'POST',
      url: `/internal/library/metadata/${track.id}`,
      headers: {
        cookie: adminCookie,
        'x-library-request': '1'
      },
      payload: {}
    });
    assert.equal(request.statusCode, 200);
    assert.equal(request.json().lyrics, '[00:00]旧缓存');
    assert.equal(request.json().metadataUnavailable, true);
    assert.match(request.json().metadataError, /meting.example.*500/);
    await library.customize(track.id, {
      lyrics: '[00:02]上传版本'
    });
    assert.equal((await library.metadata(track.id)).lyrics, '[00:02]上传版本');
    await library.customize(track.id, {
      lyrics: null
    });
    outage = false;
    lyricOutage = true;
    const failedLyrics = await library.metadata(track.id);
    assert.equal(failedLyrics.lyrics, '[00:00]旧缓存');
    assert.match(failedLyrics.metadataError, /lyrics.example.*500/);
    lyricOutage = false;
    // Automatic matching is cached after the failed attempt; recovery is
    // explicitly requested with a rematch.
    assert.equal((await library.metadata(track.id)).lyrics, '[00:00]旧缓存');
    assert.equal((await library.metadata(track.id, {
      force: true
    })).lyrics, lyrics);
  } finally {
    await app.close();
  }
});

test('hidden route/session and actual redirect do not expose library anonymously', async () => {
  const app = Fastify();
  await registerLibraryRoutes(app, fixtureConfig, fixtureStorage(), '/unused');
  try {
    assert.equal((await app.inject('/listen')).statusCode, 404);
    assert.equal((await app.inject('/internal/library/catalog')).statusCode, 404);
    const entry = await app.inject('/listen?key=fixture-key');
    assert.equal(entry.statusCode, 302);
    assert.equal(entry.headers.location, '/listen');
    const cookie = entry.headers['set-cookie'].split(';')[0];
    const result = await app.inject({
      url: '/internal/library/catalog',
      headers: {
        cookie
      }
    });
    const id = result.json().tracks[0].id;
    const guestMetadata = await app.inject({
      method: 'POST',
      url: `/internal/library/metadata/${id}`,
      headers: {
        cookie,
        'x-library-request': '1'
      },
      payload: {}
    });
    assert.equal(guestMetadata.statusCode, 403);
    const wrongLogin = await app.inject({
      method: 'POST',
      url: '/internal/library/admin-login',
      headers: {
        cookie,
        'x-library-request': '1'
      },
      payload: {
        password: 'wrong-password'
      }
    });
    assert.equal(wrongLogin.statusCode, 401);
    const redirect = await app.inject({
      url: `/internal/library/play/${id}`,
      headers: {
        cookie
      }
    });
    assert.equal(redirect.statusCode, 302);
    assert.equal(redirect.headers.location, `/internal/library/stream/${id}`);
    assert.equal(redirect.headers['cache-control'], 'no-store, private');
    assert.equal(redirect.headers['referrer-policy'], 'no-referrer');
    const forbidden = await app.inject({
      method: 'PUT',
      url: `/internal/library/favorites/${id}`,
      headers: {
        cookie
      },
      payload: {
        favorite: true
      }
    });
    assert.equal(forbidden.statusCode, 403);
  } finally {
    await app.close();
  }
});
test('download path encoding and bilingual offset-aware timeline', () => {
  assert.ok(downloadUrl('https://openlist.example', '/专辑/歌 #1.flac', 'a=b').includes('%23'));
  const rows = parseLyrics(normalizeLyrics({
    lyric: '[offset:100]\n[00:01.200][00:05.000]原文',
    tlyric: '[00:01.200]译文'
  }));
  assert.equal(rows.length, 2);
  assert.ok(Math.abs(rows[0].time - 1.1) < .0001);
  assert.equal(rows[0].translation, '译文');
  assert.equal(activeLine(rows, 0), -1);
  assert.equal(activeLine(rows, 6), 1);
  assert.equal(activeLine(rows, 2), 0);
  assert.equal(parseLyrics('1\n00:00:01,500 --> 00:00:03,000\n字幕')[0].time, 1.5);
  assert.equal(parseLyrics('没有时间标签')[0].time, null);
});
