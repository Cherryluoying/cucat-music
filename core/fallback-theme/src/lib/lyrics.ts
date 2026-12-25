import { ref } from 'vue';
import { appearanceDefaults } from '../../../../shared/appearance.ts';

function attachHiddenProps(target, props) {
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(target, key, {
      value,
      enumerable: false,
      writable: true,
      configurable: true,
    });
  }
  return target;
}

function splitInlineTranslation(text) {
  const value = String(text || '').trim();
  const match = value.match(/^(.*?)[\s　]*[（(]([^()（）]+)[）)]\s*$/);
  if (match && match[1].trim() && match[2].trim()) return {
    text: match[1].trim(),
    translation: match[2].trim()
  };
  // Subtitle Edit exports can join Japanese and Chinese with whitespace. Only
  // split at a boundary whose original has kana and whose suffix has Han but
  // no kana, avoiding normal Chinese spacing and Japanese multi-word lines.
  for (const boundary of value.matchAll(/[	 \u3000]+/g)) {
    const original = value.slice(0, boundary.index).trim();
    const translation = value.slice(boundary.index + boundary[0].length).trim();
    if (/[\u3041-\u3096\u30a1-\u30fa]/.test(original) && /\p{Script=Han}/u.test(translation) && !/[\u3041-\u3096\u30a1-\u30fa]/.test(translation)) return {
      text: original,
      translation
    };
  }
  return {
    text: /^[\s。．.，,、…♪♫]+$/.test(value) ? '' : value,
    translation: ''
  };
}

const NL = String.fromCharCode(10);

function mergeTranslation(first, second) {
  const values = [first, second].map(value => String(value || '').trim()).filter(Boolean);
  return [...new Set(values)].join(NL);
}

function parseTimeTag(minStr, secStr, fracStr) {
  const frac = fracStr ? Number(`0.${fracStr}`) : 0;
  return Number(minStr) * 60 + Number(secStr) + frac;
}

/**
 * Parse a single LRC line into either:
 * - multi-timestamp compressed line: `[00:10.00][00:30.00]lyric`
 * - verbatim word-timed line: `[00:15.391]光[00:15.718]り...[00:16.765]` or `<00:15.391>word`
 * - single-timestamp line with optional end timestamp: `[00:01.103]昨夜我的思绪全被你占据[00:03.970]`
 */
function parseRawLrcLine(rawLine, offset) {
  const isTaggedTr = /\[tr\]/i.test(rawLine);
  const isTaggedRoma = /\[(?:roma|romaji)\]/i.test(rawLine);
  const cleanedLine = rawLine.replace(/\[(?:tr|roma|romaji)\]/gi, '');

  // Normalize `<mm:ss.xxx>` enhanced LRC word tags into `[mm:ss.xxx]` if line starts with `[mm:ss.xxx]`
  const normalizedLine = /^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(cleanedLine) && /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/.test(cleanedLine)
    ? cleanedLine.replace(/<(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)>/g, '[$1]')
    : cleanedLine;

  const tagRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const matches = [...normalizedLine.matchAll(tagRegex)];
  if (!matches.length) return { hasTimestamps: false, entries: [] };

  // Check if all timestamps are clustered at the very beginning of the line (compressed LRC)
  // vs interspersed with text (verbatim LRC or start+end timestamp).
  const leadingTimes = [];
  let cursor = 0;
  let idx = 0;
  while (idx < matches.length) {
    const m = matches[idx];
    if (normalizedLine.slice(cursor, m.index).trim() === '') {
      leadingTimes.push(parseTimeTag(m[1], m[2], m[3]) - offset);
      cursor = m.index + m[0].length;
      idx += 1;
    } else {
      break;
    }
  }

  // If all timestamps were at the start of the line:
  if (idx === matches.length) {
    const remainder = normalizedLine.slice(cursor);
    const parsed = splitInlineTranslation(remainder);
    if (!parsed.text) return { hasTimestamps: true, entries: [] };
    return {
      hasTimestamps: true,
      entries: leadingTimes.map((time) => ({
        time,
        endTime: null,
        text: parsed.text,
        translation: parsed.translation,
        words: [],
        isVerbatim: false,
        isTaggedTr,
        isTaggedRoma,
      })),
    };
  }

  // Otherwise, there are timestamps after text (either verbatim words or a single trailing end timestamp).
  const lineStartTime = leadingTimes.length ? leadingTimes[0] : (parseTimeTag(matches[0][1], matches[0][2], matches[0][3]) - offset);
  const words = [];
  let segStart = leadingTimes.length ? leadingTimes[leadingTimes.length - 1] : lineStartTime;
  let segTextStart = cursor;

  for (let i = idx; i < matches.length; i += 1) {
    const m = matches[i];
    const stampTime = parseTimeTag(m[1], m[2], m[3]) - offset;
    const piece = normalizedLine.slice(segTextStart, m.index);
    if (piece !== '') {
      words.push({
        text: piece,
        start: segStart,
        end: Math.max(segStart, stampTime),
      });
    }
    segStart = stampTime;
    segTextStart = m.index + m[0].length;
  }

  const trailingPiece = normalizedLine.slice(segTextStart);
  if (trailingPiece.trim() !== '') {
    words.push({
      text: trailingPiece,
      start: segStart,
      end: segStart + 0.5,
    });
  }

  const joinedRaw = words.map((w) => w.text).join('');
  const trimmedText = joinedRaw.trim();
  if (!trimmedText || /^[\s。．.，,、…♪♫]+$/.test(trimmedText)) {
    return { hasTimestamps: true, entries: [] };
  }

  const isVerbatim = words.length > 1;
  const lineEndTime = words.length ? words[words.length - 1].end : null;

  if (!isVerbatim) {
    const parsed = splitInlineTranslation(trimmedText);
    if (!parsed.text) return { hasTimestamps: true, entries: [] };
    return {
      hasTimestamps: true,
      entries: [{
        time: lineStartTime,
        endTime: lineEndTime,
        text: parsed.text,
        translation: parsed.translation,
        words: [],
        isVerbatim: false,
        isTaggedTr,
        isTaggedRoma,
      }],
    };
  }

  return {
    hasTimestamps: true,
    entries: [{
      time: lineStartTime,
      endTime: lineEndTime,
      text: trimmedText,
      rawVerbatimText: joinedRaw,
      translation: '',
      words,
      isVerbatim: true,
      isTaggedTr,
      isTaggedRoma,
    }],
  };
}

function hasKana(str) {
  return /[\u3041-\u3096\u30a1-\u30fa]/.test(str);
}

function hasHan(str) {
  return /\p{Script=Han}/u.test(str);
}

function hasCjkOrKana(str) {
  return hasKana(str) || hasHan(str);
}

function classifyTimestampGroup(group) {
  const time = group[0].time;
  const explicitTr = group.filter((item) => item.isTaggedTr);
  const explicitRoma = group.filter((item) => item.isTaggedRoma);
  const rest = group.filter((item) => !item.isTaggedTr && !item.isTaggedRoma);

  let origEntry = null;
  let romaEntry = explicitRoma[0] || null;
  const transTexts = [];

  if (rest.length === 1) {
    origEntry = rest[0];
  } else if (rest.length === 2) {
    const [first, second] = rest;
    if (first.isVerbatim && second.isVerbatim) {
      // Two verbatim lines at the same timestamp (LDDC standard order: [roma, orig])
      if (hasCjkOrKana(first.text) && !hasCjkOrKana(second.text)) {
        origEntry = first;
        if (!romaEntry) romaEntry = second;
      } else if (!hasCjkOrKana(first.text) && !hasCjkOrKana(second.text)) {
        // Repeated English verbatim lines are duplicate originals, not romanization.
        origEntry = first;
      } else {
        if (!romaEntry) romaEntry = first;
        origEntry = second;
      }
    } else if (first.isVerbatim && !second.isVerbatim) {
      origEntry = first;
      transTexts.push(second.text);
    } else if (!first.isVerbatim && second.isVerbatim) {
      if (!romaEntry && !hasCjkOrKana(first.text) && hasCjkOrKana(second.text)) {
        romaEntry = first;
        origEntry = second;
      } else {
        origEntry = second;
        transTexts.push(first.text);
      }
    } else {
      origEntry = first;
      if (second.text && second.text !== first.text) {
        transTexts.push(second.text);
      }
    }
  } else if (rest.length >= 3) {
    // 3+ lines at the same timestamp (LDDC standard order: [roma, orig, ts])
    const verbatimItems = rest.filter((item) => item.isVerbatim);
    const plainItems = rest.filter((item) => !item.isVerbatim);

    if (verbatimItems.length >= 2) {
      const [v0, v1, ...vExtra] = verbatimItems;
      if (hasCjkOrKana(v0.text) && !hasCjkOrKana(v1.text)) {
        origEntry = v0;
        if (!romaEntry) romaEntry = v1;
      } else if (!hasCjkOrKana(v0.text) && !hasCjkOrKana(v1.text)) {
        // Some enhanced LRC exports repeat the same English line with word timing.
        origEntry = v0;
      } else {
        if (!romaEntry) romaEntry = v0;
        origEntry = v1;
      }
      for (const extra of vExtra) transTexts.push(extra.text);
      for (const plain of plainItems) transTexts.push(plain.text);
    } else if (verbatimItems.length === 1) {
      origEntry = verbatimItems[0];
      for (const plain of plainItems) {
        if (!romaEntry && !hasCjkOrKana(plain.text) && hasCjkOrKana(origEntry.text)) {
          romaEntry = plain;
        } else {
          transTexts.push(plain.text);
        }
      }
    } else {
      // All plain lines: check if first is romaji and second is CJK/Kana
      if (!hasCjkOrKana(rest[0].text) && hasCjkOrKana(rest[1].text)) {
        if (!romaEntry) romaEntry = rest[0];
        origEntry = rest[1];
        for (const item of rest.slice(2)) transTexts.push(item.text);
      } else {
        origEntry = rest[0];
        for (const item of rest.slice(1)) {
          if (!romaEntry && !hasCjkOrKana(item.text) && hasCjkOrKana(origEntry.text)) {
            romaEntry = item;
          } else {
            transTexts.push(item.text);
          }
        }
      }
    }
  }

  if (!origEntry) {
    origEntry = romaEntry || explicitTr[0];
  }

  let translation = origEntry?.translation || '';
  for (const item of rest) {
    if (item !== origEntry && item.translation) {
      translation = mergeTranslation(translation, item.translation);
    }
  }
  for (const t of transTexts) {
    if (t && t !== origEntry.text) {
      translation = mergeTranslation(translation, t);
    }
  }
  for (const trItem of explicitTr) {
    if (trItem.text) {
      translation = mergeTranslation(translation, trItem.text);
    }
  }

  const row = {
    time,
    text: origEntry.text,
    translation,
  };

  const romaText = romaEntry && romaEntry !== origEntry ? romaEntry.text : '';
  const romaWords = romaEntry && romaEntry !== origEntry ? (romaEntry.words || []) : [];

  return attachHiddenProps(row, {
    endTime: origEntry.endTime || romaEntry?.endTime || null,
    words: origEntry.words || [],
    isVerbatim: Boolean(origEntry.isVerbatim),
    romanization: romaText,
    romaWords,
  });
}

export function parseLyrics(input) {
  const raw = String(input || "").replace(/^\uFEFF/, "").replace(/\r?\n/g, NL);
  if (/\d+:\d{2}:\d{2}[,.]\d+\s*-->/.test(raw)) {
    return [...raw.matchAll(/(\d+):(\d{2}):(\d{2})[,.](\d+)\s*-->[^\n]+\n([\s\S]*?)(?=\n\s*\n|$)/g)]
      .map((m) => {
        const line = splitInlineTranslation(m[5]);
        return attachHiddenProps({
          time: +m[1] * 3600 + +m[2] * 60 + +m[3] + Number(`0.${m[4]}`),
          ...line
        }, {
          endTime: null,
          words: [],
          isVerbatim: false,
          romanization: '',
          romaWords: [],
        });
      }).filter(line => line.text).sort((a, b) => a.time - b.time);
  }
  const offset = Number(/\[offset:([+-]?\d+)\]/i.exec(raw)?.[1] || 0) / 1000;
  const entries = [];
  let hasTimestamps = false;

  for (const line of raw.split(NL)) {
    if (/^\s*\[(?:ti|ar|al|by|offset|tool|re|ve|length):/i.test(line)) continue;
    const parsed = parseRawLrcLine(line, offset);
    hasTimestamps ||= parsed.hasTimestamps;
    entries.push(...parsed.entries);
  }

  const originals = entries.filter((e) => !e.isTaggedTr);
  const explicitTranslations = entries.filter((e) => e.isTaggedTr);

  if (!originals.length) {
    return hasTimestamps
      ? []
      : raw
          .split(NL)
          .map(splitInlineTranslation)
          .filter(line => line.text && !/^\[[a-z]+:/i.test(line.text))
          .map((line) =>
            attachHiddenProps({
              time: null,
              ...line
            }, {
              endTime: null,
              words: [],
              isVerbatim: false,
              romanization: '',
              romaWords: [],
            })
          );
  }

  // Group entries by millisecond timestamp (allowing 2ms tolerance for LDDC formattime_sub1 boundaries on start if any)
  const groups = new Map();
  for (const entry of originals) {
    const key = Math.round(entry.time * 1000);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  for (const tr of explicitTranslations) {
    const key = Math.round(tr.time * 1000);
    if (groups.has(key)) {
      groups.get(key).push(tr);
    }
  }

  const result = [];
  for (const group of groups.values()) {
    result.push(classifyTimestampGroup(group));
  }
  result.sort((a, b) => a.time - b.time);

  // Fill in missing endTime from the next line's time
  for (let i = 0; i < result.length; i += 1) {
    if (result[i].endTime == null && result[i + 1]?.time != null) {
      result[i].endTime = result[i + 1].time;
    }
  }
  return result;
}

export function activeLine(rows, seconds) {
  let low = 0,
    high = rows.length - 1,
    result = -1;
  if (!rows.length || rows[0].time === null) return -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (rows[mid].time <= seconds) {
      result = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return result;
}

export function getSubtitleAvailability(lines, mode = 'ts') {
  const hasTranslation = lines.some((line) => Boolean(line.translation?.trim()));
  const hasRomanization = lines.some((line) => Boolean(
    line.romanization?.trim() || line.romaWords?.length,
  ));
  let effectiveMode = 'none';
  if (mode === 'none') effectiveMode = 'none';
  else if (mode === 'ts' && hasTranslation) effectiveMode = 'ts';
  else if (mode === 'roma' && hasRomanization) effectiveMode = 'roma';
  else if (hasTranslation) effectiveMode = 'ts';
  else if (hasRomanization) effectiveMode = 'roma';
  return { hasTranslation, hasRomanization, mode: effectiveMode };
}

export function wordProgress(word, seconds) {
  if (!word || !Number.isFinite(seconds)) return 0;
  const start = Number(word.start);
  const end = Number(word.end);
  if (!Number.isFinite(start)) return 0;
  if (seconds <= start) return 0;
  if (!Number.isFinite(end) || end <= start || seconds >= end) return 1;
  return Math.max(0, Math.min(1, (seconds - start) / (end - start)));
}

/**
 * 全局基础歌词类（LyricBase）
 * 统一管理全主题（默认、蓝花回声、情书、Apple Music 流体歌词等）的「译 / 音」显示模式、
 * 逐字歌词进度计算与副行内容提取。
 *
 * 模式说明：
 * - 'ts': 在原文下方显示译文（默认）
 * - 'roma': 在原文下方显示罗马音（若有逐字罗马音则支持逐字高亮）
 * - 'none': 只显示原文（再次点击当前激活的「译」或「音」按钮时进入该状态）
 */
const globalSubtitleMode = ref('ts');
const appleMusicSubtitleMode = ref('ts');

export class LyricBase {
  static get modeRef() {
    return globalSubtitleMode;
  }

  static get mode() {
    return globalSubtitleMode.value;
  }

  static setMode(nextMode) {
    if (['ts', 'roma', 'none'].includes(nextMode)) {
      globalSubtitleMode.value = nextMode;
    }
    return globalSubtitleMode.value;
  }

  static toggleMode(targetMode) {
    if (targetMode !== 'ts' && targetMode !== 'roma') return globalSubtitleMode.value;
    globalSubtitleMode.value = globalSubtitleMode.value === targetMode ? 'none' : targetMode;
    return globalSubtitleMode.value;
  }

  static subtitleText(line, mode = globalSubtitleMode.value) {
    if (!line || mode === 'none') return '';
    if (mode === 'roma') return line.romanization || '';
    return line.translation || '';
  }

  static subtitleWords(line, mode = globalSubtitleMode.value) {
    if (!line || mode !== 'roma') return [];
    return Array.isArray(line.romaWords) && line.romaWords.length ? line.romaWords : [];
  }

  static wordProgress(word, seconds) {
    return wordProgress(word, seconds);
  }
}

export function useLyricSubtitleMode(scope = 'default') {
  const mode = scope === 'apple-music' ? appleMusicSubtitleMode : globalSubtitleMode;
  return {
    subtitleMode: mode,
    toggleSubtitleMode: (nextMode) => {
      if (nextMode === 'ts' || nextMode === 'roma')
        mode.value = mode.value === nextMode ? 'none' : nextMode;
      return mode.value;
    },
    setSubtitleMode: (nextMode) => {
      if (['ts', 'roma', 'none'].includes(nextMode)) mode.value = nextMode;
      return mode.value;
    },
    getSubtitleText: (line) => LyricBase.subtitleText(line, mode.value),
    getSubtitleWords: (line) => LyricBase.subtitleWords(line, mode.value),
    wordProgress,
  };
}

export { appearanceDefaults };
export const fmt = (seconds) => Number.isFinite(seconds) ? `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, "0")}` : "0:00";
