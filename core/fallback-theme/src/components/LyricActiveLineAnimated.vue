<script setup lang="ts">
/**
 * 逐字高亮 —— 自适应版本
 *
 * Chromium/Blink (Chrome/Edge):
 *   Web Animations API 驱动 clip-path，完美 60fps。
 *
 * WebKit/JSC (Safari/iOS):
 *   RAF 循环直接写 style.clipPath，回避 Safari 的 fill:forwards bug。
 */
import { ref, watch, onBeforeUnmount, nextTick, onMounted } from "vue";

const props = defineProps({
  line: { type: Object, required: true },
  position: { type: Number, default: 0 },
  playing: { type: Boolean, default: false },
  subtitleText: { type: String, default: "" },
  subtitleWords: { type: Array, default: () => [] },
});

// 检测是否是 Safari/WebKit（iOS Safari、macOS Safari、其他 WebKit）
const isSafari = typeof navigator !== 'undefined' && /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

function isCJK(text) {
  return /[一-鿿぀-ヿ가-힯]/.test(text);
}

// 静态 word 数据
const words = ref([]);
const subWords = ref([]);

// DOM refs
const overlayRefs = ref([]);
const subOverlayRefs = ref([]);

function initWords() {
  const makeWord = w => ({
    text: w.text,
    start: w.start ?? 0,
    end: w.end ?? 0,
    cjk: isCJK(w.text),
  });
  words.value = (props.line.words?.length ? props.line.words : []).map(makeWord);
  subWords.value = (props.subtitleWords?.length ? props.subtitleWords : []).map(makeWord);
  overlayRefs.value = new Array(words.value.length).fill(null);
  subOverlayRefs.value = new Array(subWords.value.length).fill(null);
}

// 设置 clip-path（兼容写法）
function setClip(el, rightPct) {
  if (!el) return;
  const v = `inset(0 ${rightPct.toFixed(3)}% 0 0)`;
  el.style.webkitClipPath = v;
  el.style.clipPath = v;
}

// ========== Chromium 方案：Web Animations API ==========
const animations = new Map();

function launchWebAnim(el, word, pos) {
  if (!el || !word.end || word.end <= word.start) {
    if (el) setClip(el, 0);
    return;
  }

  const totalMs = (word.end - word.start) * 1000;
  const elapsedMs = Math.max(0, (pos - word.start) * 1000);
  const remainMs = Math.max(0, totalMs - elapsedMs);
  const startFrac = elapsedMs / totalMs;
  const startRight = (1 - startFrac) * 100;

  const old = animations.get(el);
  if (old) old.cancel();

  const anim = el.animate(
    [
      { clipPath: `inset(0 ${startRight.toFixed(2)}% 0 0)` },
      { clipPath: 'inset(0 0% 0 0)' },
    ],
    { duration: remainMs, easing: 'linear', fill: 'forwards' }
  );
  animations.set(el, anim);
  anim.onfinish = () => animations.delete(el);
}

function updateChromium() {
  const pos = props.position;

  const process = (wordList, overlayList) => {
    wordList.forEach((word, i) => {
      const el = overlayList[i];
      if (!el) return;

      if (pos < word.start) {
        const a = animations.get(el);
        if (a) { a.cancel(); animations.delete(el); }
        setClip(el, 100);
      } else if (!word.end || word.end <= word.start || pos >= word.end) {
        const a = animations.get(el);
        if (a) { a.cancel(); animations.delete(el); }
        setClip(el, 0);
      } else {
        // 进入 active 状态，启动动画（只启动一次）
        if (!animations.has(el)) {
          launchWebAnim(el, word, pos);
        }
      }
    });
  };

  process(words.value, overlayRefs.value);
  process(subWords.value, subOverlayRefs.value);
}

// ========== Safari 方案：RAF 循环 ==========
let rafId = null;
let isLooping = false;
let positionBase = props.position;
let positionAt = performance.now();

function renderPosition() {
  if (!props.playing) return props.position;
  return positionBase + Math.max(0, (performance.now() - positionAt) / 1000);
}

function renderFrameSafari() {
  rafId = null;
  const pos = renderPosition();
  let hasActive = false;

  const processWords = (wordList, overlayList) => {
    for (let i = 0; i < wordList.length; i++) {
      const word = wordList[i];
      const el = overlayList[i];
      if (!el) continue;

      if (pos < word.start) {
        setClip(el, 100);
      } else if (!word.end || word.end <= word.start || pos >= word.end) {
        setClip(el, 0);
      } else {
        const progress = (pos - word.start) / (word.end - word.start);
        setClip(el, (1 - progress) * 100);
        hasActive = true;
      }
    }
  };

  processWords(words.value, overlayRefs.value);
  processWords(subWords.value, subOverlayRefs.value);

  if (hasActive && isLooping) {
    rafId = requestAnimationFrame(renderFrameSafari);
  }
}

function startLoopSafari() {
  isLooping = true;
  if (!rafId) {
    rafId = requestAnimationFrame(renderFrameSafari);
  }
}

function stopLoopSafari() {
  isLooping = false;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

// ========== 统一接口 ==========
function update() {
  if (isSafari) {
    if (!rafId) startLoopSafari();
    return;
  }
  updateChromium();
}

function cleanup() {
  stopLoopSafari();
  animations.forEach(a => a.cancel());
  animations.clear();
}

// position 变化时更新
let posRafId = null;
watch(() => props.position, () => {
  positionBase = props.position;
  positionAt = performance.now();
  if (!posRafId) {
    posRafId = requestAnimationFrame(() => {
      update();
      posRafId = null;
    });
  }
});

// 行切换时重置
watch(() => props.line.text, () => {
  if (posRafId) { cancelAnimationFrame(posRafId); posRafId = null; }
  cleanup();
  initWords();
  nextTick(() => {
    // 初始化所有 overlay 为隐藏
    overlayRefs.value.forEach(el => setClip(el, 100));
    subOverlayRefs.value.forEach(el => setClip(el, 100));
    update();
  });
}, { immediate: true });

watch(
  () => [props.subtitleText, props.subtitleWords?.length || 0],
  () => {
    if (posRafId) { cancelAnimationFrame(posRafId); posRafId = null; }
    cleanup();
    initWords();
    nextTick(() => {
      overlayRefs.value.forEach(el => setClip(el, 100));
      subOverlayRefs.value.forEach(el => setClip(el, 100));
      update();
    });
  },
  { deep: true }
);

onBeforeUnmount(() => {
  if (posRafId) cancelAnimationFrame(posRafId);
  cleanup();
});
</script>

<template>
  <span class="lyric-copy">
    <!-- 原文逐字 -->
    <span class="lyric-original">
      <template v-if="words.length">
        <span
          v-for="(word, wi) in words"
          :key="wi"
          class="lyric-word"
          :class="{ cjk: word.cjk }"
        >{{ word.text }}<span
            :ref="el => overlayRefs[wi] = el"
            class="lyric-word-overlay"
            aria-hidden="true"
          >{{ word.text }}</span>
        </span>
      </template>
      <template v-else>{{ line.text }}</template>
    </span>
    <!-- 字幕逐字 -->
    <span v-if="subtitleText" class="lyric-translation">
      <template v-if="subWords.length">
        <span
          v-for="(word, wi) in subWords"
          :key="wi"
          class="lyric-word"
          :class="{ cjk: word.cjk }"
        >{{ word.text }}<span
            :ref="el => subOverlayRefs[wi] = el"
            class="lyric-word-overlay"
            aria-hidden="true"
          >{{ word.text }}</span>
        </span>
      </template>
      <template v-else>{{ subtitleText }}</template>
    </span>
  </span>
</template>
