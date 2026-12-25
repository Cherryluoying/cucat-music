import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  createLibrary,
  registerLibraryRoutes
} from '../src/library.js';
import {
  fixtureConfig,
  fixtureStorage
} from './fixtures.js';
import {
  insertNext
} from '../web/src/lib/queue.js';

test('durable snapshot responds during a single background scan and survives restart without scanning', async () => {
  const storage = fixtureStorage();
  const first = createLibrary(fixtureConfig, storage);
  const initial = await first.publicCatalog();
  storage.calls.length = 0;
  const restarted = createLibrary(fixtureConfig, storage);
  assert.equal((await restarted.publicCatalog()).updatedAt, initial.updatedAt);
  assert.equal(storage.calls.length, 0);
  let release;
  const gate = new Promise(resolve => {
    release = resolve;
  });
  const fetch = storage.fetch;
  let requests = 0;
  storage.fetch = async (...args) => {
    requests++;
    await gate;
    return fetch(...args);
  };
  const background = createLibrary(fixtureConfig, storage);
  const [a, b] = await Promise.all([background.publicCatalog(true, true), background.publicCatalog(true, true)]);
  assert.equal(a.updatedAt, initial.updatedAt);
  assert.equal(b.updatedAt, initial.updatedAt);
  assert.equal(background.catalogState().refreshing, true);
  assert.equal(requests, 1);
  release();
  await background.refreshCatalog();
  assert.equal(background.catalogState().refreshing, false);
  assert.equal(requests, 3);
});

test('catalog omits lyric/image bodies, artwork is authenticated, ETag invalidates on edits and gzip works', async () => {
  const app = Fastify();
  const storage = fixtureStorage();
  const library = await registerLibraryRoutes(app, fixtureConfig, storage, '/unused');
  const track = (await library.publicCatalog()).tracks[0];
  await library.customize(track.id, {
    lyrics: '[00:01]' + '歌词'.repeat(10000),
    cover: 'data:image/png;base64,AAAA'
  });
  try {
    const entry = await app.inject('/listen?key=fixture-key');
    const cookie = entry.headers['set-cookie'].split(';')[0];
    const result = await app.inject({
      url: '/internal/library/catalog',
      headers: {
        cookie
      }
    });
    const song = result.json().tracks.find(t => t.id === track.id);
    assert.equal('lyrics' in song, false);
    assert.equal(result.body.includes('data:image/'), false);
    assert.ok(result.body.length < 8000);
    assert.equal((await app.inject(song.coverUrl)).statusCode, 404);
    assert.equal((await app.inject({
      url: song.coverUrl,
      headers: {
        cookie
      }
    })).headers['content-type'], 'image/png');
    const notModified = await app.inject({
      url: '/internal/library/catalog',
      headers: {
        cookie,
        'if-none-match': result.headers.etag
      }
    });
    assert.equal(notModified.statusCode, 304);
    await library.favorite(track.id, true);
    const changed = await app.inject({
      url: '/internal/library/catalog',
      headers: {
        cookie,
        'if-none-match': result.headers.etag
      }
    });
    assert.equal(changed.statusCode, 200);
    assert.notEqual(changed.headers.etag, result.headers.etag);
    const compressed = await app.inject({
      url: '/internal/library/catalog',
      headers: {
        cookie,
        'accept-encoding': 'gzip'
      }
    });
    assert.equal(compressed.headers['content-encoding'], 'gzip');
  } finally {
    await app.close();
  }
});

test('play next reorders one song after the current one, avoids duplicates and preserves the rest', () => {
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(id => ({
    id
  }));
  assert.deepEqual(insertNext([a, b, c], a, c), [a, c, b]);
  assert.deepEqual(insertNext([a, b, c], a, d), [a, d, b, c]);
  assert.deepEqual(insertNext([b, c], a, d), [d, b, c]);
  assert.deepEqual(insertNext([a, b, c], a, a), [a, b, c]);
});