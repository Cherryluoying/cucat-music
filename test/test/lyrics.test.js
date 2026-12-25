import test from 'node:test';
import assert from 'node:assert/strict';

test('Subtitle Edit Japanese/Chinese whitespace translations split without damaging ordinary spacing', () => {
  const rows = parseLyrics('[ti:uuid]\n[re:Subtitle Edit]\n[ve:1.0]\n[00:00.00]作词 : n-buna\n[00:01.62]美しい蝶の羽を見た 目睹了那美丽蝴蝶的羽翼\n[00:13.49]砂漠の砂丘を飲み干してみたい 就似饮尽沙漠中的沙丘般\n[00:38.56]ゆっくりゆっくりとあくびの軽さで 缓慢地挥舞羽翼 似哈欠般轻柔\n[02:34.63]私が歩いた道も、私の足も 无论是我所行之路 我的双足\n[03:34.02]恐る恐ると羽を広げながら 怀着忐忑 张开羽翼\n[03:39.02]  。');
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0], {
    time: 0,
    text: '作词 : n-buna',
    translation: ''
  });
  assert.equal(rows[1].text, '美しい蝶の羽を見た');
  assert.equal(rows[1].translation, '目睹了那美丽蝴蝶的羽翼');
  assert.equal(rows[3].translation, '缓慢地挥舞羽翼 似哈欠般轻柔');
  assert.equal(rows[4].translation, '无论是我所行之路 我的双足');
  assert.equal(rows[5].translation, '怀着忐忑 张开羽翼');
  assert.deepEqual(parseLyrics('[00:01]中文 歌词\n[00:02]美しい 蝶の羽'), [{
    time: 1,
    text: '中文 歌词',
    translation: ''
  }, {
    time: 2,
    text: '美しい 蝶の羽',
    translation: ''
  }, ]);
});
import {
  parseLyrics,
  activeLine,
  LyricBase,
  wordProgress
} from '../web/src/lib/lyrics.js';

test('LDDC verbatim LRC with original words, translation, and romanization words parses and toggles 译/音 cleanly', () => {
  const sample = [
    '[ti:Heat Waves (Japanese Version)]',
    '[ar:Lime]',
    '[offset:0]',
    '[tool:LDDC v0.9.1 https://github.com/chenmozhijin/LDDC]',
    '[00:01.103]Last  [00:01.454][00:01.455]night  [00:01.753]all  [00:01.930]I  [00:02.104][00:02.105]think  [00:02.465][00:02.466]about  [00:02.768][00:02.769]is  [00:02.913][00:02.914]you [00:03.977]',
    '[00:01.103]Last [00:01.455]night [00:01.754]all [00:01.931]I [00:02.106]think [00:02.466]about [00:02.769]is [00:02.914]you[00:03.978]',
    '[00:01.103]昨夜我的思绪全被你占据[00:03.970]',
    '[00:15.391]hi [00:15.556][00:15.557]ka [00:15.717][00:15.718]ri [00:15.893][00:15.894]da [00:16.045]su [00:16.180][00:16.181]ro [00:16.401]o [00:16.621]do [00:16.763]',
    '[00:15.391]光[00:15.718]り[00:15.894]だ[00:16.046]す[00:16.182]ロ[00:16.402]ー[00:16.622]ド[00:16.765]',
    '[00:15.391]开始发光的道路[00:16.760]',
  ].join('\n');

  const rows = parseLyrics(sample);
  assert.equal(rows.length, 2);

  assert.equal(rows[0].time, 1.103);
  assert.equal(rows[0].text, 'Last night all I think about is you');
  assert.equal(rows[0].translation, '昨夜我的思绪全被你占据');
  assert.equal(rows[0].isVerbatim, true);
  assert.equal(rows[0].words.length, 8);
  assert.equal(rows[0].romaWords.length, 8);

  assert.equal(rows[1].time, 15.391);
  assert.equal(rows[1].text, '光りだすロード');
  assert.equal(rows[1].translation, '开始发光的道路');
  assert.equal(rows[1].romanization, 'hi ka ri da su ro o do');
  assert.equal(rows[1].words.length, 7);
  assert.equal(rows[1].romaWords.length, 8);
  assert.equal(wordProgress(rows[1].words[0], 15.391), 0);
  assert.equal(wordProgress(rows[1].words[0], 15.718), 1);

  // Default mode is 'ts' (译)
  LyricBase.setMode('ts');
  assert.equal(LyricBase.subtitleText(rows[1]), '开始发光的道路');
  assert.equal(LyricBase.subtitleWords(rows[1]).length, 0);

  // Click '音' -> switches subtitle to romanization
  assert.equal(LyricBase.toggleMode('roma'), 'roma');
  assert.equal(LyricBase.subtitleText(rows[1]), 'hi ka ri da su ro o do');
  assert.equal(LyricBase.subtitleWords(rows[1]).length, 8);

  // Click '音' again -> hides subtitle (only shows original)
  assert.equal(LyricBase.toggleMode('roma'), 'none');
  assert.equal(LyricBase.subtitleText(rows[1]), '');

  // Click '译' -> shows translation again
  assert.equal(LyricBase.toggleMode('ts'), 'ts');
  assert.equal(LyricBase.subtitleText(rows[1]), '开始发光的道路');

  // Click '译' again -> hides subtitle (only shows original)
  assert.equal(LyricBase.toggleMode('ts'), 'none');
  assert.equal(LyricBase.subtitleText(rows[1]), '');
  LyricBase.setMode('ts');
});

test('empty LRC markers do not occupy rows or interrupt the active lyric', () => {
  const rows = parseLyrics('[00:00]\n[00:01]第一句\n[00:05]　 \n[00:10]\n[00:10]第二句\n[tr][00:10]译文\n[tr][00:10] \n[00:20]');
  assert.deepEqual(rows, [{
      time: 1,
      text: '第一句',
      translation: ''
    },
    {
      time: 10,
      text: '第二句',
      translation: '译文'
    },
  ]);
  assert.equal(activeLine(rows, 0), -1);
  assert.equal(activeLine(rows, 6), 0);
  assert.equal(activeLine(rows, 10), 1);
  assert.equal(activeLine(rows, 21), 1);
  assert.deepEqual(parseLyrics('[ar:歌手]\n[00:00]\n[00:10]　'), []);
});

test('empty SRT/TXT lines are omitted while text spacing and timestamps remain', () => {
  const rows = parseLyrics('1\n00:00:01,000 --> 00:00:02,000\n　\n\n2\n00:00:03,000 --> 00:00:04,000\nhello world');
  assert.deepEqual(rows, [{
    time: 3,
    text: 'hello world',
    translation: ''
  }]);
  assert.deepEqual(parseLyrics('\nhello world\n　\n第二句\n').map(line => line.text), ['hello world', '第二句']);
});

test('inline parenthesized translations render below the original without brackets', () => {
  const rows = parseLyrics('[00:01.619]美しい蝶の羽を見た (目睹了那美丽蝴蝶的羽翼)\n[00:08.414]名前も知らずに（可我却不知其名）');
  assert.deepEqual(rows, [{
      time: 1.619,
      text: '美しい蝶の羽を見た',
      translation: '目睹了那美丽蝴蝶的羽翼'
    },
    {
      time: 8.414,
      text: '名前も知らずに',
      translation: '可我却不知其名'
    },
  ]);
  assert.equal(rows[0].text.includes('('), false);
  assert.equal(rows[0].translation.includes(')'), false);
});