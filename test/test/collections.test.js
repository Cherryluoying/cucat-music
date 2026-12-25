import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  createLibrary,
  registerLibraryRoutes
} from '../src/library.js';
import {
  registerLibraryAdminRoutes
} from '../src/homepage.js';
import {
  createArtworkCache
} from '../src/artwork-cache.js';
import {
  fixtureConfig,
  fixtureStorage
} from './fixtures.js';

test('playlists persist, retain order and concurrent additions, and deleting collections preserves songs', async () => {
  const storage = fixtureStorage(),
    library = createLibrary(fixtureConfig, storage);
  const {
    tracks
  } = await library.publicCatalog();
  const list = library.savePlaylist(null, {
    name: '夜晚',
    description: '慢慢听'
  });
  await Promise.all(tracks.map(t => library.playlistTrack(list.id, t.id)));
  await library.playlistTrack(list.id, tracks[0].id);
  assert.deepEqual(library.playlists()[0].trackIds, tracks.map(t => t.id));
  const restarted = createLibrary(fixtureConfig, storage);
  assert.equal((await restarted.publicCatalog(false, true)).playlists[0].name, '夜晚');
  restarted.savePlaylist(list.id, {
    name: '收藏',
    description: '改名之后'
  });
  assert.equal(restarted.playlists()[0].description, '改名之后');
  await assert.rejects(restarted.playlistTrack(list.id, 'missing'), /歌曲不存在/);
  assert.throws(() => restarted.savePlaylist(list.id, {
    name: ' '
  }), /歌单名称/);
  assert.equal(restarted.playlists()[0].name, '收藏');
  await restarted.playlistTrack(list.id, tracks[1].id, true);
  assert.deepEqual(restarted.playlists()[0].trackIds, [tracks[0].id, tracks[2].id]);
  restarted.deletePlaylist(list.id);
  assert.equal(restarted.playlists().length, 0);
  assert.equal((await restarted.publicCatalog()).tracks.length, tracks.length);
});

test('collection routes require library session and request header, artist uploads require admin', async () => {
  const app = Fastify(),
    storage = fixtureStorage();
  const library = await registerLibraryRoutes(app, fixtureConfig, storage, '/unused');
  await registerLibraryAdminRoutes(app, library, (req, reply, done) => {
    if (req.headers['x-admin-request'] !== '1') return reply.code(403).send();
    done();
  });
  try {
    assert.equal((await app.inject({
      method: 'POST',
      url: '/internal/library/playlists',
      payload: {
        name: 'test'
      }
    })).statusCode, 404);
    const entry = await app.inject('/listen?key=fixture-key');
    const cookie = entry.headers['set-cookie'].split(';')[0],
      headers = {
        cookie,
        'x-library-request': '1'
      };
    assert.equal((await app.inject({
      method: 'POST',
      url: '/internal/library/playlists',
      headers: {
        cookie
      },
      payload: {
        name: 'test'
      }
    })).statusCode, 403);
    const created = await app.inject({
      method: 'POST',
      url: '/internal/library/playlists',
      headers,
      payload: {
        name: 'test'
      }
    });
    assert.equal(created.statusCode, 200);
    const id = created.json().id,
      track = (await library.publicCatalog()).tracks[0];
    await library.customize(track.id, {
      lyrics: '[00:01.00]管理员歌词'
    });
    const lyrics = await app.inject({
      url: `/internal/library/lyrics/${track.id}`,
      headers
    });
    assert.equal(lyrics.statusCode, 200);
    assert.equal(lyrics.json().lyrics, '[00:01.00]管理员歌词');
    assert.equal((await app.inject({
      method: 'PUT',
      url: `/internal/library/custom/${track.id}`,
      headers,
      payload: {
        lyrics: '[00:01.00]游客不应修改'
      }
    })).statusCode, 403);
    const corrected = await app.inject({
      method: 'PUT',
      url: `/internal/admin/library/tracks/${track.id}`,
      headers: {
        'x-admin-request': '1'
      },
      payload: {
        artist: '潘玮柏 / G.E.M.邓紫棋 / 艾热 AIR'
      }
    });
    assert.equal(corrected.statusCode, 200);
    assert.equal(corrected.json().artist, '潘玮柏 / G.E.M.邓紫棋 / 艾热 AIR');
    const added = await app.inject({
      method: 'POST',
      url: `/internal/library/playlists/${id}/tracks/${track.id}`,
      headers
    });
    assert.deepEqual(added.json().trackIds, [track.id]);
    assert.equal((await app.inject({
      method: 'PUT',
      url: '/internal/admin/library/artists',
      headers,
      payload: {
        name: '周杰伦',
        avatar: null
      }
    })).statusCode, 403);
    const avatar = 'data:image/png;base64,AAAA';
    const saved = await app.inject({
      method: 'PUT',
      url: '/internal/admin/library/artists',
      headers: {
        'x-admin-request': '1'
      },
      payload: {
        name: '周杰伦',
        avatar
      }
    });
    assert.equal(saved.statusCode, 200);
    const catalog = (await app.inject({
      url: '/internal/library/catalog',
      headers
    })).json();
    assert.equal(JSON.stringify(catalog).includes('data:image'), false);
    assert.equal(catalog.artists[0].name, '周杰伦');
    assert.equal((await app.inject(catalog.artists[0].avatar)).statusCode, 404);
    const image = await app.inject({
      url: catalog.artists[0].avatar,
      headers
    });
    assert.equal(image.headers['content-type'], 'image/png');
    const again = createLibrary(fixtureConfig, storage);
    assert.equal(again.artists()[0].avatar, avatar);
    again.saveArtist({
      name: '周杰伦',
      avatar: null
    });
    assert.equal(again.artists().length, 0);
    assert.equal((await app.inject({
      method: 'DELETE',
      url: `/internal/library/playlists/${id}`,
      headers
    })).json().ok, true);
  } finally {
    await app.close();
  }
});

test('remote covers become local resources, share one download, persist bytes across restart and rematch changes resource', async () => {
  const storage = fixtureStorage(),
    library = createLibrary(fixtureConfig, storage);
  const track = (await library.publicCatalog()).tracks[0];
  const metadata = await library.metadata(track.id);
  assert.equal(metadata.coverUrl, 'https://covers.example/cover.jpg');
  const publicData = await library.publicCatalog(false, true);
  assert.match(publicData.tracks[0].coverUrl, /^\/internal\/library\/artwork\//);
  assert.match(library.playerTrack(metadata).coverUrl, /^\/internal\/library\/artwork\//);
  storage.calls.length = 0;
  const [a, b] = await Promise.all([library.artwork('track', track.id), library.artwork('album', track.albumId)]);
  assert.equal(a.type, 'image/png');
  assert.deepEqual(a.body, b.body);
  assert.equal(storage.calls.length, 1);
  const restarted = createLibrary(fixtureConfig, storage);
  await restarted.artwork('track', track.id);
  await restarted.metadata(track.id);
  assert.equal(storage.calls.length, 1);
  const before = (await restarted.publicCatalog(false, true)).tracks[0].coverUrl;
  await restarted.customize(track.id, {
    cover: 'https://covers.example/new.jpg'
  });
  const after = (await restarted.publicCatalog(false, true)).tracks[0].coverUrl;
  assert.notEqual(before, after);
  await restarted.artwork('track', track.id);
  assert.equal(storage.calls.length, 2);
});

test('artwork cache validates every redirect and remembers bad upstreams without saving non-images', async () => {
  const state = new Map(),
    checked = [];
  let calls = 0;
  const options = {
    read: key => state.get(key),
    write: (key, value) => state.set(key, value),
    validate: async url => {
      checked.push(url);
      if (url.includes('127.0.0.1')) throw new Error('private');
    },
    fetcher: async () => {
      calls++;
      return new Response(null, {
        status: 302,
        headers: {
          location: 'https://127.0.0.1/secret'
        }
      });
    },
  };
  const cache = createArtworkCache(options);
  await assert.rejects(cache('https://cover.example/one'), /private/);
  assert.equal(checked.length, 2);
  await assert.rejects(createArtworkCache(options)('https://cover.example/one'), /暂不可用/);
  assert.equal(calls, 1);
  const invalid = createArtworkCache({
    ...options,
    fetcher: async () => new Response('<html>error</html>')
  });
  await assert.rejects(invalid('https://cover.example/bad'), /有效图片/);
  assert.ok([...state.values()].every(v => !v.base64));
});
