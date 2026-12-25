import test from 'node:test';
import assert from 'node:assert/strict';
import { toAmlLyricLines } from '../web/src/lib/amll-lyrics.js';
import { parseLyrics } from '../web/src/lib/lyrics.js';

test('AMLL lyric mapping preserves translations, romanization and word timings', () => {
  const parsed = parseLyrics([
    '[00:01.000]hello [00:01.500]world[00:02.000]',
    '[tr][00:01.000]你好世界',
    '[roma][00:01.000]he [00:01.500]lo[00:02.000]',
  ].join('\n'));

  const translated = toAmlLyricLines(parsed, 10, 'ts');
  assert.equal(translated.length, 1);
  assert.equal(translated[0].translatedLyric, '你好世界');
  assert.equal(translated[0].words.map(({ word }) => word).join('').replace(/\u200b/g, ''), 'hello world');
  assert.equal(translated[0].words.filter(({ word }) => /^[A-Za-z]$/.test(word)).length, 10);
  assert.equal(translated[0].words.every(({ startTime, endTime }) => endTime >= startTime), true);
  assert.equal(translated[0].words.every(({ romanWord }) => romanWord === ''), true);

  const romanized = toAmlLyricLines(parsed, 10, 'roma');
  assert.equal(romanized[0].translatedLyric, '');
  assert.equal(romanized[0].words.map(({ romanWord }) => romanWord).join(''), 'he lo');
  assert.equal(romanized[0].romanLyric, '');
});

test('AMLL mapping gives the last lyric a finite end time and skips untimed rows', () => {
  const lines = parseLyrics('[00:04.25]last line');
  const mapped = toAmlLyricLines(lines, 9, 'none');
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].startTime, 4250);
  assert.equal(mapped[0].endTime, 9000);
  assert.equal(mapped[0].words.map(({ word }) => word).join('').replace(/\u200b/g, ''), 'last line');
  assert.equal(mapped[0].words[0].startTime, 4250);
  assert.equal(mapped[0].words.at(-1).endTime, 9000);
  assert.deepEqual(toAmlLyricLines(parseLyrics('plain lyric'), 9), []);
});
