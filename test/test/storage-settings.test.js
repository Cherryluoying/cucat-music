import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  Readable
} from 'node:stream';
import {
  execFile
} from 'node:child_process';
import {
  promisify
} from 'node:util';
import Fastify from 'fastify';
import {
  createStorageAdapter,
  readSmall,
  byteRange
} from '../src/storage-adapters.js';
import {
  createDeploymentSettings
} from '../src/deployment-settings.js';
import {
  resolveDataDirectory,
  stageDataDirectory,
  completeDataDirectoryMigration
} from '../src/data-location.js';
import {
  createLibrary,
  registerLibraryRoutes
} from '../src/library.js';
import {
  registerLibraryAdminRoutes
} from '../src/homepage.js';
import {
  fixtureConfig,
  fixtureStorage
} from './fixtures.js';

test('real startup migrates legacy environment, relocates SQLite/media and works after operational env variables are removed', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sky-startup-'));
  try {
    await fs.mkdir(path.join(root, 'src'));
    for (const file of ['config.js', 'store.js', 'runtime-config.js', 'deployment-settings.js', 'data-location.js', 'secrets.js']) await fs.copyFile(new URL('../src/' + file, import.meta.url), path.join(root, 'src', file));
    const initial = path.join(root, 'old-data'),
      destination = path.join(root, 'new-data');
    const baseEnv = {
      SystemRoot: process.env.SystemRoot || '',
      TEMP: os.tmpdir(),
      ADMIN_PASSWORD: 'fixture-admin-only',
      CONFIG_ENCRYPTION_KEY: 'fixture-encryption-only',
      ADMIN_ENTRY_KEY: 'fixture-entry-only'
    };
    const first = `import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
      process.argv[1] = path.resolve('src/server.js');
      const {config} = await import('./src/config.js');
      const {deploymentSettings,runtimeConfig} = await import('./src/runtime-config.js');
      const store = await import('./src/store.js');
      assert.equal(config.openlistToken,'fixture-private-token');
      assert.equal(runtimeConfig.dailyCleanupTime,'09:25');
      await deploymentSettings.update({ffmpegPath:'console-ffmpeg',trustProxy:true});
      assert.equal(config.trustProxy,false);
      store.saveTrack({id:'fixture-track',provider:'meting',source_key:'fixture',title:'fixture',artist:'fixture',album:'fixture',cover_url:'',official_url:'https://example.com',source_url:'https://example.com/a',lyrics:''});
      const audio = path.join(config.dataDir,'media','fixture.mp3');fs.writeFileSync(audio,'audio');store.setMediaStatus('fixture-track','ready',audio);
      store.setSettings({'library:playlists':'[{"id":"saved-playlist"}]'});
      await deploymentSettings.update({dataDir:process.env.FIXTURE_NEXT});
      assert.equal(store.getSetting('deployment:v1').includes('fixture-private-token'),false);`;
    const run = promisify(execFile);
    await run(process.execPath, ['--input-type=module', '-e', first], {
      cwd: root,
      env: {
        ...baseEnv,
        DATA_DIR: initial,
        OPENLIST_URL: 'https://openlist.example',
        OPENLIST_TOKEN: 'fixture-private-token',
        DAILY_CLEANUP_TIME: '09:25',
        FIXTURE_NEXT: destination
      }
    });
    const second = `import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
      process.argv[1] = path.resolve('src/server.js');
      const {config} = await import('./src/config.js');
      const {runtimeConfig} = await import('./src/runtime-config.js');
      const store = await import('./src/store.js');
      assert.equal(config.dataDir,process.env.FIXTURE_NEXT);
      assert.equal(config.openlistToken,'fixture-private-token');assert.equal(config.ffmpegPath,'console-ffmpeg');assert.equal(config.trustProxy,true);
      assert.equal(runtimeConfig.dailyCleanupTime,'09:25');
      assert.equal(store.getSetting('library:playlists'),'[{"id":"saved-playlist"}]');
      const track = store.getTrack('fixture-track');assert.equal(track.media_path,path.join(config.dataDir,'media','fixture.mp3'));assert.equal(fs.readFileSync(track.media_path,'utf8'),'audio');
      assert.equal(fs.existsSync(path.join(process.env.FIXTURE_OLD,'media','fixture.mp3')),true);`;
    await run(process.execPath, ['--input-type=module', '-e', second], {
      cwd: root,
      env: {
        ...baseEnv,
        FIXTURE_NEXT: destination,
        FIXTURE_OLD: initial
      }
    });
  } finally {
    await fs.rm(root, {
      recursive: true,
      force: true
    });
  }
});

test('operational settings import legacy values once, encrypt credentials, mask reads and activate proxy on restart', async () => {
  const storage = fixtureStorage(),
    config = {
      ...fixtureConfig,
      configEncryptionKey: 'test-only-long-encryption-key',
      openlistToken: 'private-token',
      openlistPassword: 'private-pass',
      ffmpegPath: '/old/ffmpeg',
      dataDir: '/data',
      trustProxy: false
    };
  const settings = createDeploymentSettings(config, storage);
  assert.equal(settings.publicValue().openlistTokenConfigured, true);
  assert.equal(settings.publicValue().openlistToken, '');
  assert.equal(JSON.stringify([...storage.state]).includes('private-token'), false);
  await settings.update({
    openlistToken: '',
    ffmpegPath: '/custom/ffmpeg',
    trustProxy: true
  });
  assert.equal(config.openlistToken, 'private-token');
  assert.equal(config.ffmpegPath, '/custom/ffmpeg');
  assert.equal(config.trustProxy, false);
  const restarted = {
    ...fixtureConfig,
    configEncryptionKey: config.configEncryptionKey
  };
  const next = createDeploymentSettings(restarted, storage);
  assert.equal(restarted.openlistToken, 'private-token');
  assert.equal(restarted.trustProxy, true);
  await next.update({
    clear_openlistPassword: true
  });
  assert.equal(restarted.openlistPassword, '');
  const before = storage.state.get('deployment:v1');
  await assert.rejects(next.update({
    storageType: 'webdav',
    webdavUrl: 'http://user:pass@nas/music'
  }), /无凭据/);
  assert.equal(storage.state.get('deployment:v1'), before);
});

test('local, SMB and NFS mount adapters list albums and serve exact ranges without escaping the root', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sky-storage-'));
  try {
    const music = path.join(root, 'music');
    await fs.mkdir(path.join(music, '专辑'), {
      recursive: true
    });
    await fs.writeFile(path.join(music, '专辑', '歌手 - 歌曲.flac'), '0123456789');
    await fs.writeFile(path.join(root, 'outside'), 'secret');
    for (const type of ['local', 'smb', 'nfs']) {
      const adapter = createStorageAdapter({
        storageType: type,
        localRoot: music
      });
      assert.equal((await adapter.list('/'))[0].name, '专辑');
      const partial = await adapter.read('/专辑/歌手 - 歌曲.flac', {
        range: 'bytes=2-5'
      });
      assert.equal(partial.status, 206);
      assert.equal(partial.length, 4);
      assert.equal(partial.size, 10);
      assert.equal((await readSmall(partial.stream)).toString(), '2345');
      const suffix = await adapter.read('/专辑/歌手 - 歌曲.flac', {
        range: 'bytes=-3'
      });
      assert.equal((await readSmall(suffix.stream)).toString(), '789');
      await assert.rejects(adapter.read('/../outside'), /路径无效/);
      await assert.rejects(adapter.read('/专辑/歌手 - 歌曲.flac', {
        range: 'bytes=99-'
      }), e => e.statusCode === 416);
    }
    assert.throws(() => byteRange('bytes=1-2,3-4', 10), e => e.statusCode === 416);
    // Junctions work on Windows without developer-mode symlink privileges.
    await fs.symlink(root, path.join(music, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
    const adapter = createStorageAdapter({
      storageType: 'local',
      localRoot: music
    });
    assert.equal((await adapter.list('/')).some(f => f.name === 'escape'), false);
    await assert.rejects(adapter.read('/escape/outside'), /音乐目录内/);
  } finally {
    await fs.rm(root, {
      recursive: true,
      force: true
    });
  }
});

test('WebDAV parses namespace variants, reads ranges and never forwards credentials across origins', async () => {
  const requests = [];
  const xml = '<?xml version="1.0"?><D:multistatus xmlns:D="DAV:"><D:response><D:href>/music/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response><D:response><D:href>/music/%E4%B8%93%E8%BE%91/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response><D:response><D:href>/music/song.flac</D:href><D:propstat><D:prop><D:resourcetype/><D:getcontentlength>10</D:getcontentlength></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>';
  const config = {
    storageType: 'webdav',
    webdavUrl: 'http://nas.example/music',
    webdavUser: 'user',
    webdavPassword: 'secret'
  };
  const adapter = createStorageAdapter(config, {
    fetcher: async (url, options) => {
      requests.push({
        url,
        options
      });
      if (options.method === 'PROPFIND') return new Response(xml, {
        status: 207
      });
      return new Response('2345', {
        status: 206,
        headers: {
          'Content-Range': 'bytes 2-5/10',
          'Content-Length': '4'
        }
      });
    }
  });
  assert.deepEqual(await adapter.list('/'), [{
    name: '专辑',
    is_dir: true,
    size: 0
  }, {
    name: 'song.flac',
    is_dir: false,
    size: 10
  }]);
  const file = await adapter.read('/song.flac', {
    range: 'bytes=2-5'
  });
  assert.equal((await readSmall(file.stream)).toString(), '2345');
  assert.equal(file.size, 10);
  assert.equal(file.start, 2);
  assert.equal(requests[1].options.headers.Range, 'bytes=2-5');
  assert.equal(requests[0].options.headers.Authorization, 'Basic ' + Buffer.from('user:secret').toString('base64'));
  let calls = 0;
  const redirected = createStorageAdapter(config, {
    fetcher: async () => {
      calls++;
      return new Response(null, {
        status: 302,
        headers: {
          location: 'https://elsewhere.example/file'
        }
      });
    }
  });
  await assert.rejects(redirected.read('/song.flac'), /超出配置目录/);
  assert.equal(calls, 1);
});

test('FTP uses configured root, TLS and REST offset, clips requested bytes and closes sessions', async () => {
  const sessions = [];
  const adapter = createStorageAdapter({
    storageType: 'ftp',
    ftpHost: 'nas',
    ftpRoot: '/music',
    ftpUser: 'user',
    ftpPassword: 'private',
    ftpSecure: true
  }, {
    ftpClient: () => {
      const session = {
        closed: false,
        access: async value => {
          session.options = value;
        },
        close: () => {
          session.closed = true;
        },
        list: async directory => {
          session.directory = directory;
          return [{
            name: '专辑',
            isDirectory: true,
            size: 0
          }, {
            name: 'link',
            isSymbolicLink: true
          }];
        },
        size: async () => 10,
        downloadTo: async (target, file, start) => {
          session.file = file;
          session.start = start;
          target.end(Buffer.from('0123456789').subarray(start));
        }
      };
      sessions.push(session);
      return session;
    }
  });
  assert.deepEqual(await adapter.list('/'), [{
    name: '专辑',
    is_dir: true,
    size: 0
  }]);
  assert.equal(sessions[0].directory, '/music/');
  assert.equal(sessions[0].closed, true);
  const partial = await adapter.read('/song.flac', {
    range: 'bytes=3-5'
  });
  assert.equal((await readSmall(partial.stream)).toString(), '345');
  assert.equal(sessions[1].file, '/music/song.flac');
  assert.equal(sessions[1].start, 3);
  assert.equal(sessions[1].options.secure, true);
  assert.equal(sessions[1].closed, true);
});

test('data directory migration preserves original files, remembers legacy location and refuses existing destinations', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sky-location-'));
  try {
    const old = path.join(root, 'old'),
      next = path.join(root, 'new');
    await fs.mkdir(old);
    await fs.writeFile(path.join(old, 'tracks.sqlite'), 'database');
    resolveDataDirectory(root, old);
    assert.equal(resolveDataDirectory(root, path.join(root, 'default')).dataDir, old);
    stageDataDirectory(root, old, next);
    const migrated = resolveDataDirectory(root, old);
    assert.equal(migrated.dataDir, next);
    assert.equal(migrated.previousDataDir, old);
    assert.equal(await fs.readFile(path.join(next, 'tracks.sqlite'), 'utf8'), 'database');
    assert.equal(await fs.readFile(path.join(old, 'tracks.sqlite'), 'utf8'), 'database');
    assert.equal(resolveDataDirectory(root, old).previousDataDir, old);
    completeDataDirectoryMigration(root);
    assert.equal(resolveDataDirectory(root, old).previousDataDir, undefined);
    assert.throws(() => stageDataDirectory(root, next, old), /尚不存在/);
    assert.throws(() => stageDataDirectory(root, next, path.join(next, 'nested')), /互相包含/);
    stageDataDirectory(root, next, path.join(root, 'failed'));
    await fs.mkdir(path.join(root, 'failed'));
    assert.equal(resolveDataDirectory(root, next).dataDir, next);
    assert.match(resolveDataDirectory(root, next).dataMigrationError, /继续使用原目录/);
  } finally {
    await fs.rm(root, {
      recursive: true,
      force: true
    });
  }
});

test('local library authenticates streamed audio and covers, reads sidecar lyrics and scopes snapshots by backend', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sky-library-')),
    app = Fastify();
  try {
    const album = path.join(root, '专辑');
    await fs.mkdir(album);
    await fs.writeFile(path.join(album, '歌手 - 歌曲.flac'), '0123456789');
    await fs.writeFile(path.join(album, '歌手 - 歌曲.lrc'), '[00:00]本地歌词');
    await fs.writeFile(path.join(album, 'cover.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const storage = fixtureStorage(),
      config = {
        ...fixtureConfig,
        storageType: 'local',
        localRoot: root
      };
    const library = await registerLibraryRoutes(app, config, storage, '/unused');
    await registerLibraryAdminRoutes(app, library, (req, reply, done) => {
      if (req.headers['x-admin-request'] !== '1') return reply.code(404).send();
      done();
    });
    const catalog = await library.publicCatalog();
    assert.equal(catalog.albums[0].title, '专辑');
    assert.equal(catalog.tracks.length, 1);
    const track = catalog.tracks[0];
    assert.match((await library.metadata(track.id)).lyrics, /本地歌词/);
    const entry = await app.inject('/listen?key=fixture-key'),
      cookie = entry.headers['set-cookie'].split(';')[0];
    assert.equal((await app.inject('/internal/library/stream/' + track.id)).statusCode, 404);
    const response = await app.inject({
      url: '/internal/library/stream/' + track.id,
      headers: {
        cookie,
        range: 'bytes=2-5'
      }
    });
    assert.equal(response.statusCode, 206);
    assert.equal(response.body, '2345');
    assert.equal(response.headers['content-range'], 'bytes 2-5/10');
    const image = await app.inject({
      url: catalog.albums[0].coverUrl,
      headers: {
        cookie
      }
    });
    assert.equal(image.headers['content-type'], 'image/png');
    assert.equal((await app.inject({
      url: '/internal/library/play/' + track.id,
      headers: {
        cookie
      }
    })).headers.location, '/internal/library/stream/' + track.id);
    const changed = await library.saveDeployment({
      storageType: 'openlist'
    });
    assert.equal(changed.storageType, 'openlist');
    const cloud = await library.publicCatalog();
    assert.equal(cloud.tracks.length, 3);
    assert.notEqual(cloud.tracks[0].id, track.id);
    await library.saveDeployment({
      storageType: 'local',
      localRoot: root
    });
    assert.equal((await library.publicCatalog()).tracks[0].id, track.id);
    const defaults = {
      fontSize: 36,
      otherFontSize: 22,
      lineSpacing: 32
    };
    assert.equal((await app.inject({
      method: 'PUT',
      url: '/internal/admin/library/appearance',
      payload: defaults
    })).statusCode, 404);
    const saved = await app.inject({
      method: 'PUT',
      url: '/internal/admin/library/appearance',
      headers: {
        'x-admin-request': '1'
      },
      payload: defaults
    });
    assert.equal(saved.statusCode, 200);
    const playerDefaults = (await app.inject('/api/v1/player-settings')).json();
    assert.equal(playerDefaults.appearance.fontSize, 36);
    assert.equal(JSON.stringify(playerDefaults).includes(root), false);
    assert.equal(createLibrary(config, storage).appearanceDefaults().fontSize, 36);
  } finally {
    await app.close();
    await fs.rm(root, {
      recursive: true,
      force: true
    });
  }
});
