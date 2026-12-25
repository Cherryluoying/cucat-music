import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  createLibrary
} from '../src/library.js';
import {
  registerLibraryAdminRoutes
} from '../src/homepage.js';
import {
  fixtureConfig,
  fixtureStorage
} from './fixtures.js';
test('homepage configuration, album artwork and descriptions persist and validate before writing', async () => {
  const storage = fixtureStorage(),
    library = createLibrary(fixtureConfig, storage);
  const catalog = await library.publicCatalog(),
    album = catalog.albums[0],
    track = catalog.tracks[0];
  const home = {
    ...catalog.homepage,
    singleSelection: 'custom',
    singleTrackIds: [track.id],
    recommendedTrackIds: [track.id],
    showArtists: true,
    featuredArtist: {
      name: '主页艺人',
      avatar: 'https://covers.example/artist.jpg'
    },
    banners: [{
      targetType: 'album',
      targetId: album.id,
      title: '轮播标题',
      image: 'https://covers.example/banner.jpg'
    }]
  };
  await library.saveHomepage(home);
  await library.customizeAlbum(album.id, {
    cover: 'https://covers.example/custom.jpg',
    description: '专辑介绍',
    releaseDate: '2004-08-03'
  });
  const saved = await createLibrary(fixtureConfig, storage).publicCatalog();
  assert.equal(saved.homepage.banners[0].title, '轮播标题');
  assert.deepEqual(saved.homepage.singleTrackIds, [track.id]);
  assert.equal(saved.homepage.featuredArtist.name, '主页艺人');
  assert.equal(saved.homepage.featuredArtist.avatar, 'https://covers.example/artist.jpg');
  assert.equal(saved.albums[0].description, '专辑介绍');
  assert.equal(saved.tracks.find(t => t.albumId === album.id).coverUrl, 'https://covers.example/custom.jpg');
  await assert.rejects(() => library.saveHomepage({
    ...home,
    banners: [{
      targetType: 'track',
      targetId: 'missing'
    }]
  }));
  await assert.rejects(() => library.saveHomepage({
    ...home,
    banners: [{
      ...home.banners[0],
      image: 'javascript:alert(1)'
    }]
  }));
  await assert.rejects(() => library.customizeAlbum(album.id, {
    cover: 'data:image/svg+xml;base64,AAAA'
  }));
  assert.equal((await library.publicCatalog()).homepage.banners[0].title, '轮播标题');
  await library.customizeAlbum(album.id, {
    cover: null
  });
  assert.equal((await library.publicCatalog()).albums[0].coverUrl, '');
});
test('homepage management is behind the supplied admin session gate', async () => {
  const app = Fastify(),
    library = createLibrary(fixtureConfig, fixtureStorage());
  await registerLibraryAdminRoutes(app, library, (req, reply, done) => {
    if (req.headers.authorization !== 'fixture-admin') return reply.code(404).send();
    done();
  });
  try {
    assert.equal((await app.inject('/internal/admin/library/catalog')).statusCode, 404);
    assert.equal((await app.inject({
      method: 'PUT',
      url: '/internal/admin/library/homepage',
      payload: {}
    })).statusCode, 404);
    const response = await app.inject({
      url: '/internal/admin/library/catalog',
      headers: {
        authorization: 'fixture-admin'
      }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'no-store, private');
  } finally {
    await app.close();
  }
});
