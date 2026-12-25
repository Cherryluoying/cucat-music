/**
 * Convert the gateway lyric model to the LyricLine model consumed by AMLL.
 * Gateway timestamps are seconds, while AMLL uses integer milliseconds.
 */
function asFiniteNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function mapRomanWords(words, romanWords) {
  const mapped = words.map(() => []);
  if (!words.length || !romanWords.length) return mapped.map(() => "");

  romanWords.forEach((romanWord, romanIndex) => {
    const romanStart = asFiniteNumber(romanWord.start ?? romanWord.startTime, NaN);
    const romanEnd = asFiniteNumber(romanWord.end ?? romanWord.endTime, NaN);
    let targetIndex = Math.min(
      Math.floor((romanIndex * words.length) / romanWords.length),
      words.length - 1,
    );
    let bestOverlap = 0;
    let nearestDistance = Number.POSITIVE_INFINITY;

    words.forEach((word, wordIndex) => {
      const wordStart = asFiniteNumber(word.start ?? word.startTime, NaN);
      const wordEnd = asFiniteNumber(word.end ?? word.endTime, NaN);
      if (!Number.isFinite(romanStart) || !Number.isFinite(romanEnd) ||
          !Number.isFinite(wordStart) || !Number.isFinite(wordEnd)) return;
      const overlap = Math.max(
        0,
        Math.min(wordEnd, romanEnd) - Math.max(wordStart, romanStart),
      );
      const distance = Math.abs(
        (wordStart + wordEnd) / 2 - (romanStart + romanEnd) / 2,
      );
      if (overlap > bestOverlap || (overlap === bestOverlap && distance < nearestDistance)) {
        bestOverlap = overlap;
        nearestDistance = distance;
        targetIndex = wordIndex;
      }
    });

    mapped[targetIndex].push(String(romanWord.text || romanWord.word || ""));
  });

  return mapped.map((parts) => parts.join(""));
}

function mapWord(word, line, nextStart, romanWord = "") {
  const start = asFiniteNumber(word.start ?? word.startTime, line.time ?? 0);
  const end = asFiniteNumber(
    word.end ?? word.endTime,
    line.endTime ?? nextStart ?? start + 0.5,
  );
  return {
    word: String(word.text ?? word.word ?? ""),
    startTime: Math.max(0, start * 1000),
    endTime: Math.max(start, end) * 1000,
    romanWord,
  };
}

function splitLatinCharacters(word) {
  const characters = Array.from(word.word);
  if (!/[A-Za-z]{2}/.test(word.word)) return [word];

  const parts = word.word.match(/[A-Za-z]+|[^A-Za-z]+/g) || [word.word];
  const characterDuration = (word.endTime - word.startTime) / Math.max(1, characters.length);
  let characterIndex = 0;
  const result = [];

  for (const part of parts) {
    if (/^[A-Za-z]+$/.test(part) && part.length > 1) {
      for (const character of Array.from(part)) {
        const startTime = word.startTime + characterIndex * characterDuration;
        const endTime = startTime + characterDuration;
        result.push({ ...word, word: character, startTime, endTime, romanWord: "" });
        characterIndex += 1;
        if (characterIndex < characters.length) {
          const boundary = word.startTime + characterIndex * characterDuration;
          result.push({ ...word, word: "\u200b", startTime: boundary, endTime: boundary, romanWord: "" });
        }
      }
      continue;
    }

    const startTime = word.startTime + characterIndex * characterDuration;
    const endTime = startTime + Array.from(part).length * characterDuration;
    result.push({ ...word, word: part, startTime, endTime, romanWord: "" });
    characterIndex += Array.from(part).length;
  }

  if (result.length) result[0].romanWord = word.romanWord;
  return result;
}

/**
 * @param {Array} rows Result of parseLyrics
 * @param {number} duration Track duration in seconds
 * @param {string} subtitleMode `ts`, `roma`, or `none`
 */
export function toAmlLyricLines(rows, duration = 0, subtitleMode = "ts") {
  const timedRows = rows.filter((line) => line.time != null && Number.isFinite(Number(line.time)));
  return timedRows.map((line, index) => {
    const nextStart = asFiniteNumber(
      timedRows[index + 1]?.time,
      asFiniteNumber(duration, 0),
    );
    const lineStart = Math.max(0, asFiniteNumber(line.time));
    const lineEnd = Math.max(
      lineStart,
      asFiniteNumber(line.endTime, nextStart > lineStart ? nextStart : lineStart + 0.5),
    );
    const sourceWords = Array.isArray(line.words) ? line.words : [];
    const romanWords = Array.isArray(line.romaWords) ? line.romaWords : [];
    const mappedRomanWords = mapRomanWords(sourceWords, romanWords);
    const words = sourceWords.length
      ? sourceWords.flatMap((word, wordIndex) => splitLatinCharacters(mapWord(
          word,
          line,
          lineEnd,
          subtitleMode === "roma"
            ? mappedRomanWords[wordIndex] || String(word.romanWord || "")
            : "",
        )))
      : splitLatinCharacters({
          word: String(line.text || ""),
          startTime: lineStart * 1000,
          endTime: lineEnd * 1000,
          romanWord: subtitleMode === "roma"
            ? romanWords.map((word) => String(word.text || word.word || "")).join("")
            : "",
        });

    return {
      words,
      startTime: lineStart * 1000,
      endTime: lineEnd * 1000,
      translatedLyric: subtitleMode === "ts" ? String(line.translation || "") : "",
      // Romanization is attached to words so AMLL can animate it with the
      // original word timing instead of rendering a duplicate subtitle row.
      romanLyric: "",
      isBG: false,
      isDuet: false,
    };
  });
}
