<script setup lang="ts">
/**
 * 当前播放行的逐字高亮渲染（Apple Music 擦除动画版）。
 * CSS clip-path 驱动擦除动画，只需提供 --word-progress CSS 变量。
 */
import { ref, watch, onBeforeUnmount } from "vue";

const props = defineProps({
  line: { type: Object, required: true },
  position: { type: Number, default: 0 },
  subtitleText: { type: String, default: "" },
  subtitleWords: { type: Array, default: () => [] },
});

const wordStates = ref([]);
const subtitleWordStates = ref([]);

function wordProgress(word, pos) {
  if (!word || !word.start) return 0;
  if (pos < word.start) return 0;
  if (word.end && pos >= word.end) return 1;
  if (!word.end || word.end <= word.start) return 1;
  return Math.max(0, Math.min(1, (pos - word.start) / (word.end - word.start)));
}

function checkWordState(word, pos) {
  if (!word || !word.start) return 'pending';
  if (pos < word.start) return 'pending';
  if (word.end && pos >= word.end) return 'done';
  return 'active';
}

// 检测是否为 CJK 字符（中日韩文字，不需要额外间距）
function isCJK(text) {
  return /[一-鿿぀-ゟ゠-ヿ가-힯]/.test(text);
}

function updateStates() {
  const pos = props.position;

  if (props.line.words && props.line.words.length) {
    wordStates.value = props.line.words.map(word => {
      const state = checkWordState(word, pos);
      return {
        text: word.text,
        progress: wordProgress(word, pos),
        isDone: state === 'done',
        isActive: state === 'active',
        isCJK: isCJK(word.text),
      };
    });
  } else {
    wordStates.value = [];
  }

  if (props.subtitleWords.length) {
    subtitleWordStates.value = props.subtitleWords.map(word => {
      const state = checkWordState(word, pos);
      return {
        text: word.text,
        progress: wordProgress(word, pos),
        isDone: state === 'done',
        isActive: state === 'active',
        isCJK: isCJK(word.text),
      };
    });
  } else {
    subtitleWordStates.value = [];
  }
}

let rafId = null;
function scheduleUpdate() {
  if (!rafId) {
    rafId = requestAnimationFrame(() => {
      updateStates();
      rafId = null;
    });
  }
}

watch(() => props.position, scheduleUpdate);

watch(() => props.line.text, () => {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  wordStates.value = [];
  subtitleWordStates.value = [];
  updateStates();
}, { immediate: true });

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId);
});
</script>

<template>
  <span class="lyric-copy">
    <!-- 原文逐字 -->
    <span class="lyric-original">
      <template v-if="wordStates.length">
        <span
          v-for="(state, wi) in wordStates"
          :key="wi"
          class="lyric-word"
          :class="{
            'word-done': state.isDone,
            'word-active': state.isActive,
            'cjk': state.isCJK,
          }"
          :data-text="state.text"
          :style="{ '--word-progress': state.progress }"
        >{{ state.text }}</span>
      </template>
      <template v-else>{{ line.text }}</template>
    </span>
    <!-- 字幕逐字（译/音） -->
    <span v-if="subtitleText" class="lyric-translation">
      <template v-if="subtitleWordStates.length">
        <span
          v-for="(state, wi) in subtitleWordStates"
          :key="wi"
          class="lyric-word"
          :class="{
            'word-done': state.isDone,
            'word-active': state.isActive,
            'cjk': state.isCJK,
          }"
          :data-text="state.text"
          :style="{ '--word-progress': state.progress }"
        >{{ state.text }}</span>
      </template>
      <template v-else>{{ subtitleText }}</template>
    </span>
  </span>
</template>
