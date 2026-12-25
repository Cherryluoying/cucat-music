import test from 'node:test';
import assert from 'node:assert/strict';
import { collectArtists, splitArtistNames } from '../shared/artists.js';

test('artist extraction keeps Latin aliases with their Han artist and includes every mount', () => {
  assert.deepEqual(splitArtistNames('潘玮柏 G.E.M.邓紫棋 艾热 AIR'), [
    '潘玮柏',
    'G.E.M.邓紫棋',
    '艾热 AIR',
  ]);
  assert.deepEqual(splitArtistNames('Taylor Swift'), ['Taylor Swift']);
  assert.deepEqual(
    collectArtists([
      { artist: '潘玮柏 G.E.M.邓紫棋 艾热 AIR' },
      { artist: '周杰伦' },
    ]).map(({ name }) => name),
    ['潘玮柏', 'G.E.M.邓紫棋', '艾热 AIR', '周杰伦']
  );
});
