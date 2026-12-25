import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {
  registerLibraryRoutes
} from '../src/library.js';
import {
  fixtureConfig,
  fixtureStorage,
  lyrics
} from './fixtures.js';
import {
  registerLibraryAdminRoutes
} from '../src/homepage.js';
const app = Fastify();
const root = path.resolve('dist/player');
await app.register(fastifyStatic, {
  root,
  wildcard: false
});
const library = await registerLibraryRoutes(app, fixtureConfig, fixtureStorage(), root);
const adminRoot = path.resolve('dist/admin');
await app.register(fastifyStatic, {
  root: adminRoot,
  prefix: '/manage-assets/',
  decorateReply: false
});
app.get('/manage', (_request, reply) => reply.sendFile('manage.html', adminRoot));
app.get('/internal/admin/session', () => ({
  authenticated: true
}));
app.get('/internal/admin/config', () => ({
  config: {},
  stats: {}
}));
app.get('/internal/admin/logs', () => ({
  items: [],
  total: 0
}));
await registerLibraryAdminRoutes(app, library, (request, reply, done) => {
  if (request.headers['x-admin-request'] !== '1') return reply.code(404).send({
    error: 'Not Found'
  });
  done();
});
app.get('/player/demo', (_req, reply) => reply.sendFile('index.html'));
app.get('/api/v1/tracks/demo', () => ({
  id: 'demo',
  title: '七里香',
  artist: '周杰伦',
  album: '七里香',
  coverUrl: '/cover-default.png',
  lyrics,
  audioUrl: '/audio.wav'
}));
// A silent PCM fixture tests the real HTMLMediaElement clock without cloud traffic.
const dataSize = 8000 * 2 * 65,
  wave = Buffer.alloc(44 + dataSize);
wave.write('RIFF');
wave.writeUInt32LE(36 + dataSize, 4);
wave.write('WAVEfmt ', 8);
wave.writeUInt32LE(16, 16);
wave.writeUInt16LE(1, 20);
wave.writeUInt16LE(1, 22);
wave.writeUInt32LE(8000, 24);
wave.writeUInt32LE(16000, 28);
wave.writeUInt16LE(2, 32);
wave.writeUInt16LE(16, 34);
wave.write('data', 36);
wave.writeUInt32LE(dataSize, 40);
// A real local/NAS fixture verifies the same HTTP range stream used in deployment.
const nasFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-ui-nas-'));
const nasAlbum = path.join(nasFixture, '本地专辑');
fs.mkdirSync(nasAlbum);
fs.writeFileSync(path.join(nasAlbum, '测试歌手 - 本地歌曲.wav'), wave);
fs.writeFileSync(path.join(nasAlbum, '测试歌手 - 本地歌曲.lrc'), lyrics);
fs.copyFileSync(path.join(root, 'cover-default.png'), path.join(nasAlbum, 'cover.png'));
app.get('/fixture/storage-path', () => ({
  path: nasFixture
}));
app.addHook('onClose', async () => fs.rmSync(nasFixture, {
  recursive: true,
  force: true
}));
app.get('/audio.wav', (request, reply) => {
  // WoPan rejects browser playback when a Referer is sent.
  if (request.headers.referer) return reply.code(400).send('Unexpected Referer');
  reply.type('audio/wav').header('Accept-Ranges', 'bytes');
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || '');
  if (!range) return reply.send(wave);
  const start = Number(range[1]),
    end = Math.min(wave.length - 1, range[2] ? Number(range[2]) : wave.length - 1);
  if (start > end) return reply.code(416).header('Content-Range', `bytes */${wave.length}`).send();
  return reply.code(206).header('Content-Range', `bytes ${start}-${end}/${wave.length}`).send(wave.subarray(start, end + 1));
});
app.get('/fixture-cover.jpg', (_request, reply) => reply.type('image/png').send(fs.createReadStream(path.join(root, 'cover-default.png'))));
await app.listen({
  host: '127.0.0.1',
  port: Number(process.env.PW_PORT) || 3219
});
