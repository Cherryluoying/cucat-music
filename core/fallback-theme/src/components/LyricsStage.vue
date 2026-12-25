<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { LyricPlayer } from "@applemusic-like-lyrics/vue";
import { LayoutReason } from "@applemusic-like-lyrics/core";
import "@applemusic-like-lyrics/core/style.css";
import { activeLine, fmt, getSubtitleAvailability, LyricBase, parseLyrics, useLyricSubtitleMode } from "../lib/lyrics.ts";
import { toAmlLyricLines } from "../lib/amll-lyrics.ts";
import Artwork from "../../../../shared/ui/components/Artwork.vue";
import AudioVisualizer from "../../../../shared/audio/components/AudioVisualizer.vue";
import { visualizationMode } from "../../../../base/ui-api/modes.ts";
import LyricActiveLine from "./LyricActiveLineAnimated.vue";
const props = defineProps({
  track: Object,
  position: Number,
  playing: Boolean,
  appearance: Object,
  font: String,
  immersive: Boolean,
  loading: Boolean,
  lightEffects: Boolean,
  showCover: { type: Boolean, default: true },
  coverScale: { type: Number, default: 1 },
  lyricOffsetX: { type: Number, default: 0 },
  coverOffsetX: { type: Number, default: 0 },
  albumFrameStyle: { type: String, default: "filmstrip" },
  values: { type: [Array, Float32Array], default: () => [] },
  timeDomain: Float32Array,
  rms: Number,
  visualizer: Object,
  visualizationType: { type: String, default: "none" },
  experimentalAnimation: { type: Boolean, default: false },
  lyricBlur: { type: Boolean, default: false },
  themeId: { type: String, default: "default" },
});
const emit = defineEmits(["seek", "settings", "artist"]);
const stage = ref(null),
  scroll = ref(null),
  amllRef = ref(null),
  viewportHeight = ref(400),
  stageHeight = ref(600),
  mobileLyrics = ref(false);
const touchLine = ref(-1),
  touchInput = ref(false);

// 使用歌词字幕模式（译/音切换）
const {
  subtitleMode,
  setSubtitleMode,
  wordProgress,
} = useLyricSubtitleMode(props.themeId);

const lines = computed(() => parseLyrics(props.track?.lyrics));
const subtitleAvailability = computed(() => getSubtitleAvailability(lines.value, subtitleMode.value));
const hasTranslation = computed(() => subtitleAvailability.value.hasTranslation);
const hasRomanization = computed(() => subtitleAvailability.value.hasRomanization);
const availableSubtitleMode = computed(() => subtitleAvailability.value.mode);
function toggleTrackSubtitle(mode) {
  setSubtitleMode(availableSubtitleMode.value === mode ? "none" : mode);
}
function getSubtitleText(line) {
  return LyricBase.subtitleText(line, availableSubtitleMode.value);
}
function getSubtitleWords(line) {
  return LyricBase.subtitleWords(line, availableSubtitleMode.value);
}
const amllLines = computed(() => toAmlLyricLines(
  lines.value,
  props.track?.duration,
  availableSubtitleMode.value,
));
const amllPosition = computed(() => Math.max(
  0,
  Math.round((props.position + props.appearance.offset) * 1000),
));

// 性能关键：active 用 ref 而不是 computed，只在值真正变化时才更新
// 避免 position 每帧变化导致整个列表重新 diff
const active = ref(0);
const previousActive = ref(-1);
watch(
  () => activeLine(lines.value, props.position + props.appearance.offset),
  (newActive) => {
    if (newActive !== active.value) {
      active.value = newActive;
    }
  },
  { immediate: true }
);
const sizes = computed(() => {
  const a = props.appearance;
  // 全屏（沉浸）与普通页各用一套字号，互不覆盖
  const currentRaw = props.immersive ? a.immersiveFontSize ?? a.fontSize : a.fontSize;
  const otherRaw = props.immersive
    ? a.immersiveOtherFontSize ?? a.otherFontSize
    : a.otherFontSize;
  const current = Math.max(12, Math.min(120, Number(currentRaw) || 28));
  const other = Math.max(
    12,
    Math.min(120, Number(otherRaw) || Math.round(current * 0.72))
  );
  return { current, other, base: Math.max(current, other) };
});
// AMLL 0.7 normally supplies fixed scale targets (100 / 97). Feed the theme's
// two sizes into the same line spring so text metrics stay stable during playback.
const scaledLines = new WeakSet();
function applyDefaultLineSizes() {
  const player = amllRef.value?.lyricPlayer;
  if (props.themeId !== "default" || !player) return;
  for (const group of player.currentLyricGroups) {
    const line = group.mainLine;
    if (scaledLines.has(line)) continue;
    const setTransform = line.setTransform.bind(line);
    line.setTransform = (_scale, ...args) => {
      const { current, other, base } = sizes.value;
      setTransform(100 * (group.isActive ? current : other) / base, ...args);
    };
    scaledLines.add(line);
  }
  player.calcLayout(LayoutReason.ConfigChange);
}
watch([() => amllRef.value?.lyricPlayer, amllLines, sizes], applyDefaultLineSizes, { flush: "post" });
const style = computed(() => ({
  "--lyric-size": `${sizes.value.current}px`,
  "--other-lyric-size": `${sizes.value.other}px`,
  "--lyric-base-size": `${sizes.value.base}px`,
  "--current-line-scale": sizes.value.current / sizes.value.base,
  "--other-line-scale": sizes.value.other / sizes.value.base,
  "--line-spacing": `${props.appearance.lineSpacing / 2}px`,
  "--letter-spacing": `${props.appearance.letterSpacing}px`,
  "--translation-spacing": `${props.appearance.translationSpacing}px`,
  "--translation-size": `${
    (sizes.value.base * props.appearance.translationSizePercent) / 100
  }px`,
  "--current-weight": Number(props.appearance.currentWeight) || 700,
  "--other-weight": Number(props.appearance.otherWeight) || 400,
  // OPPO Sans contains a single face for Latin/CJK glyphs, so those glyphs
  // do not always receive browser-synthesized bold. A small stroke keeps the
  // configured weight visible consistently while font-weight remains the
  // source of truth for fonts that provide real weight variants.
  "--current-stroke": `${Math.max(0, Math.min(1.2, ((Number(props.appearance.currentWeight) || 700) - 400) * 0.003))}px`,
  "--other-stroke": `${Math.max(0, Math.min(1.2, ((Number(props.appearance.otherWeight) || 400) - 400) * 0.003))}px`,
  "--lyric-font": props.font,
  "--immersive-padding": `${
    (stageHeight.value * props.appearance.fullScreenPaddingPercent) / 100
  }px`,
  "--cover-scale": String(Math.max(0.5, Math.min(1.5, Number(props.coverScale) || 1))),
  "--lyric-offset-x": `${Math.max(-35, Math.min(35, Number(props.lyricOffsetX) || 0))}%`,
  "--cover-offset-x": `${Math.max(-35, Math.min(35, Number(props.coverOffsetX) || 0))}%`,
}));
const browsing = ref(false);
let timer,
  previousLineTimer,
  frame,
  observer,
  touchTimer,
  suppressTouchTimer,
  touchStartY = 0,
  touchMoved = false,
  suppressTouchClick = false,
  suppressPanelToggle = false,
  motion,
  hasCentered = false,
  disposed = false;
function pauseFollow() {
  browsing.value = true;
  cancelAnimationFrame(frame);
  motion = null;
  scheduleResume();
}
function scheduleResume() {
  clearTimeout(timer);
  timer = setTimeout(resumeFollow, 3000);
}

function resumeFollow() {
  if (!browsing.value) return;
  browsing.value = false;
  clearTimeout(timer);
  const player = amllRef.value?.lyricPlayer;
  if (player) {
    player.resetScroll();
    player.setCurrentTime(amllPosition.value, true);
  }
  center();
}
async function center(immediate = false, layoutChange = false) {
  if (browsing.value || disposed) return;
  if (amllLines.value.length) return;
  await nextTick();
  const viewport = scroll.value;
  const line = viewport?.querySelector(`[data-line="${Math.max(0, active.value)}"]`);
  if (!viewport || !line || !viewport.clientHeight || browsing.value || disposed) return;
  const start = viewport.scrollTop,
    target = line.offsetTop + line.offsetHeight / 2 - viewport.clientHeight / 2,
    at = performance.now();
  const firstLayout = !hasCentered;
  hasCentered = true;
  if (
    immediate ||
    firstLayout ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    cancelAnimationFrame(frame);
    motion = null;
    viewport.scrollTop = target;
    return;
  }
  // Safari's dynamic toolbar can resize the viewport during a lyric change.
  // Retarget the running animation instead of snapping or starting it over.
  if (layoutChange && motion?.viewport === viewport) {
    motion.target = target;
    return;
  }
  cancelAnimationFrame(frame);
  const css = getComputedStyle(viewport);
  // CSS minifiers may rewrite 440ms as .44s; both units are valid.
  const duration = css.getPropertyValue("--lyric-motion-duration").trim();
  motion = {
    viewport,
    start,
    target,
    at,
    duration: parseFloat(duration) * (duration.endsWith("ms") ? 1 : 1000) || 440,
  };
  function animate(now) {
    const fraction = Math.min(1, (now - motion.at) / motion.duration);
    // All devices use the existing desktop ease-out curve.
    const eased = 1 - (1 - fraction) ** 3;
    viewport.scrollTop = motion.start + (motion.target - motion.start) * eased;
    if (fraction < 1) frame = requestAnimationFrame(animate);
    else motion = null;
  }
  frame = requestAnimationFrame(animate);
}
async function refreshAmlLayout() {
  await nextTick();
  const player = amllRef.value?.lyricPlayer;
  if (!player) return;
  player.rebuildLyricView(amllPosition.value);
  applyDefaultLineSizes();
}
function seek(line) {
  if (line.time !== null) {
    emit("seek", Math.max(0, line.time - props.appearance.offset));
    pauseFollow();
  }
}
function isDefaultMobile() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(max-width: 1100px)").matches ||
    window.matchMedia("(pointer: coarse)").matches ||
    Number(navigator.maxTouchPoints || 0) > 0
  );
}
function recordInput(event) {
  const touch =
    event.type === "touchstart" ||
    event.pointerType === "touch" ||
    (event.pointerType === undefined && Number(navigator.maxTouchPoints || 0) > 0);
  touchInput.value = touch;
}
function handleLineClick(line) {
  if (suppressTouchClick) {
    suppressTouchClick = false;
    clearTimeout(suppressTouchTimer);
    return;
  }
  if (props.themeId === "default" && isDefaultMobile()) {
    if (!browsing.value) {
      mobileLyrics.value = false;
      clearTimeout(timer);
      return;
    }
  }
  seek(line);
}
function handleAmlLineClick(event) {
  if (suppressTouchClick || (isDefaultMobile() && !browsing.value)) return;
  const startTime = event?.line?.getLine?.()?.startTime;
  if (Number.isFinite(startTime)) {
    // AMLL emits line-click before the native click finishes bubbling to the
    // panel. Seeking resumes follow immediately, so guard that same click
    // from being interpreted as a request to return to the cover.
    suppressPanelToggle = true;
    queueMicrotask(() => {
      suppressPanelToggle = false;
    });
    seek({ time: startTime / 1000 });
  }
}
function handlePanelClick(event) {
  if (suppressPanelToggle) return;
  if (suppressTouchClick) {
    suppressTouchClick = false;
    clearTimeout(suppressTouchTimer);
    return;
  }
  if (
    props.themeId === "default" &&
    isDefaultMobile() &&
    !browsing.value
  ) {
    mobileLyrics.value = false;
  }
}
function toggleMobileLyrics() {
  if (props.immersive) return;
  mobileLyrics.value = !mobileLyrics.value;
}
function startPointer(event, index) {
  touchInput.value = event.pointerType === "touch";
  if (!touchInput.value) return;
  clearTimeout(touchTimer);
  touchLine.value = index;
}
function releaseTouchFocus(event) {
  if (event.pointerType !== "touch") return;
  const target = event.currentTarget;
  clearTimeout(touchTimer);
  touchTimer = setTimeout(() => {
    target?.blur?.();
    touchLine.value = -1;
  }, 700);
  if (browsing.value) {
    clearTimeout(timer);
    timer = setTimeout(resumeFollow, 3000);
  }
}

function startTouchBrowse(event) {
  clearTimeout(timer);
  clearTimeout(suppressTouchTimer);
  touchStartY = event.touches[0]?.clientY ?? 0;
  touchMoved = false;
  suppressTouchClick = false;
}

function beginLyricPointerAction() {
  // A fresh press after a drag is an intentional lyric selection.
  suppressTouchClick = false;
  clearTimeout(suppressTouchTimer);
}

function moveTouchBrowse(event) {
  if (
    !touchMoved &&
    Math.abs((event.touches[0]?.clientY ?? touchStartY) - touchStartY) > 6
  ) {
    touchMoved = true;
    suppressTouchClick = true;
    clearTimeout(suppressTouchTimer);
    pauseFollow();
    clearTimeout(timer);
  }
}

function endTouchBrowse() {
  if (touchMoved) {
    // The browser may dispatch a click after a touch scroll. It must not seek
    // the row where the finger happened to be released.
    suppressTouchTimer = setTimeout(() => {
      suppressTouchClick = false;
    }, 800);
    scheduleResume();
  }
  touchStartY = 0;
  touchMoved = false;
  onScroll();
}

function onScroll() {
  if (!browsing.value || touchMoved) return;
  scheduleResume();
}
watch(active, (nextActive, oldActive) => {
  if (oldActive >= 0 && nextActive !== oldActive) {
    previousActive.value = oldActive;
    clearTimeout(previousLineTimer);
    previousLineTimer = setTimeout(() => {
      previousActive.value = -1;
    }, 440);
  }
  center();
});
watch(
  () => props.track?.id,
  () => {
    mobileLyrics.value = false;
    resumeFollow();
  }
);
watch(
  [() => props.appearance, () => props.font, () => props.immersive, lines],
  () => center(),
  { deep: true }
);
watch(mobileLyrics, (visible) => {
  if (visible) refreshAmlLayout();
  else center(true);
});
watch(
  () => props.immersive,
  (immersive) => {
    if (immersive) {
      // Full-screen playback is always a lyric view, including landscape
      // mobile layouts where the cover button is visually hidden.
      mobileLyrics.value = true;
      refreshAmlLayout();
    }
  }
);
onMounted(() => {
  observer = new ResizeObserver(() => {
    const height = scroll.value?.clientHeight || 400,
      total = stage.value?.clientHeight || 600;
    if (height === viewportHeight.value && total === stageHeight.value) return;
    viewportHeight.value = height;
    stageHeight.value = total;
    center(false, true);
  });
  if (scroll.value) observer.observe(scroll.value);
  if (stage.value) observer.observe(stage.value);
  center(true);
});
onBeforeUnmount(() => {
  disposed = true;
  observer?.disconnect();
  clearTimeout(timer);
  clearTimeout(touchTimer);
  clearTimeout(suppressTouchTimer);
  clearTimeout(previousLineTimer);
  cancelAnimationFrame(frame);
});

console.log(
  "%c  Powered by Cucat  ",
  "background: linear-gradient(271deg, #f9c655, #ffa2a2, #ffd3d3d4);" +
    "color:#ffffff;font-size:20px;font-weight:1000;" +
    "padding:10px 10px;border-radius:6px;"
);
</script>
<template>
  <section
    ref="stage"
    class="lyrics-stage"
    :class="{
      'mobile-lyrics': mobileLyrics,
      'touch-input': touchInput,
      'browsing-lyrics': browsing,
      'hide-cover': !showCover,
      'default-mobile': themeId === 'default',
    }"
    :style="style"
    @pointerdown.capture="recordInput"
    @touchstart.capture="recordInput"
  >
    <button
      v-if="showCover"
      class="cover-stage"
      :class="`cover-style-${albumFrameStyle}`"
      aria-label="切换封面与歌词"
      @click="toggleMobileLyrics"
    >
      <Artwork
        v-if="albumFrameStyle === 'filmstrip'"
        :cover="track.coverUrl"
        :title="track.title"
        :playing="playing"
        record
      />
      <Artwork
        v-else
        :cover="track.coverUrl"
        :title="track.title"
        :playing="playing"
      /><span class="mobile-cover-caption"
        ><strong>{{ track.title }}</strong
        ><small
          ><span
            class="lyric-artist-link"
            role="button"
            tabindex="0"
            @click.stop="emit('artist', track.artist)"
            @keydown.enter.stop="emit('artist', track.artist)"
            >{{ track.artist }}</span
          >
          · {{ track.album }}</small
        ><em>轻触封面 · 查看歌词</em></span
      >
    </button>
    <div class="lyrics-panel" @click="handlePanelClick">
      <div class="song-metadata">
        <h1>{{ track.title }}</h1>
        <p>
          <button class="lyric-artist-link" @click="emit('artist', track.artist)">
            {{ track.artist }}</button
          ><template v-if="track.album"> · {{ track.album }}</template>
        </p>
      </div>
      <!--
      <button class="mobile-back" @click="mobileLyrics = false">返回封面</button>
      -->
      <div
        v-if="visualizationType !== 'none'"
        class="lyrics-visualizer"
        aria-hidden="true"
      >
        <AudioVisualizer
          :values="values"
          :playing="playing"
          :time-domain="timeDomain"
          :rms="rms"
          :provider="visualizer"
          :mode="visualizationMode(visualizationType)"
          :progress="track?.duration ? Math.min(1, position / track.duration) : 0"
          :height="visualizationType === 'spectrum-ring' ? 100 : 44"
          color="rgba(255, 255, 255, .72)"
          :bar-count="visualizationType === 'spectrum-horizontal' ? 10 : 40"
        />
      </div>
      <div v-if="!immersive && (hasTranslation || hasRomanization)" class="lyric-subtitle-controls">
        <div class="subtitle-capsule">
          <button
            v-if="hasTranslation"
            class="subtitle-toggle-btn"
            :class="{ active: availableSubtitleMode === 'ts' }"
            @click.stop="toggleTrackSubtitle('ts')"
            title="显示/隐藏翻译"
          >
            译</button
          ><button
            v-if="hasRomanization"
            class="subtitle-toggle-btn"
            :class="{ active: availableSubtitleMode === 'roma' }"
            @click.stop="toggleTrackSubtitle('roma')"
            title="显示/隐藏罗马音"
          >
            音
          </button>
        </div>
      </div>
      <div
        ref="scroll"
        class="lyric-scroll"
        role="region"
        aria-label="同步歌词"
        @wheel.passive="pauseFollow"
        @touchstart.capture.passive="startTouchBrowse"
        @touchmove.capture.passive="moveTouchBrowse"
        @touchend.capture.passive="endTouchBrowse"
        @touchcancel.capture.passive="endTouchBrowse"
        @pointerdown.capture="beginLyricPointerAction"
        @scroll.passive="onScroll"
        @mouseleave="!touchInput && resumeFollow()"
      >
        <LyricPlayer
          v-if="amllLines.length"
          ref="amllRef"
          :key="props.themeId === 'default' && isDefaultMobile() ? (mobileLyrics ? 'mobile-lyrics' : 'mobile-cover') : props.themeId"
          class="amll-lyrics"
          :style="{
            '--amll-lp-font-size': `${themeId === 'default' ? sizes.base : sizes.current}px`,
            '--amll-other-scale': themeId === 'default' ? 1 : sizes.other / sizes.current / 0.97,
            '--amll-lyric-font': font,
            '--amll-other-weight': String(appearance.otherWeight || 400),
            '--amll-current-weight': String(appearance.currentWeight || 700),
            '--amll-letter-spacing': `${appearance.letterSpacing}px`,
            '--amll-line-padding-y': `${appearance.lineSpacing / 2}px`,
            '--amll-translation-scale': `${Number(appearance.translationSizePercent || 80) / 100}`,
            '--amll-translation-spacing': `${Number(appearance.translationSpacing || 0)}px`,
          }"
          :lyric-lines="amllLines"
          :current-time="amllPosition"
          :playing="playing"
          align-anchor="center"
          :enable-spring="true"
          :enable-blur="lyricBlur"
          :enable-scale="true"
          @line-click="handleAmlLineClick"
        />
        <div
          v-else-if="lines.length"
          class="lyric-lines"
          :style="{ paddingBlock: `${viewportHeight / 2}px` }"
        >
          <button
            v-for="(line, index) in lines"
            :key="index"
            class="lyric-line"
            :class="{
              current: index === active,
              'previous-current': index === previousActive,
              untimed: line.time === null,
              'touch-timestamp': index === touchLine,
            }"
            :data-line="index"
            :style="{
              '--line-opacity':
                index === active
                  ? 1
                  : Math.abs(index - active) === 1
                  ? 0.58
                  : Math.abs(index - active) === 2
                  ? 0.45
                  : 0.38,
            }"
            :aria-current="index === active ? 'true' : undefined"
            :aria-label="
              line.time === null ? line.text : `${line.text}，跳转到 ${fmt(line.time)}`
            "
            @click.stop="handleLineClick(line)"
            @pointerdown="startPointer($event, index)"
            @pointerup="releaseTouchFocus"
            @pointercancel="releaseTouchFocus"
            @lostpointercapture="releaseTouchFocus"
            @contextmenu.prevent
          >
            <!-- 新版逐字动画只在默认主题的尝鲜开关打开时启用。 -->
            <LyricActiveLine
              v-if="index === active && experimentalAnimation"
              :line="line"
              :position="position"
              :playing="playing"
              :subtitle-text="getSubtitleText(line)"
              :subtitle-words="getSubtitleWords(line)"
            />
            <!-- 普通歌词行保留原有缩放与切换动画。 -->
            <span
              v-else
              v-memo="[
                line.text,
                getSubtitleText(line),
                viewportHeight,
                touchLine === index,
                index === active,
                appearance.currentWeight,
                appearance.otherWeight,
              ]"
              class="lyric-copy"
            >
              <span
                class="lyric-original"
                :style="{
                  fontWeight:
                    index === active ? appearance.currentWeight : appearance.otherWeight,
                }"
                >{{ line.text }}</span
              >
              <span
                v-if="getSubtitleText(line)"
                class="lyric-translation"
                :style="{
                  fontWeight:
                    index === active ? appearance.currentWeight : appearance.otherWeight,
                }"
                >{{ getSubtitleText(line) }}</span
              >
            </span>
            <span v-if="line.time !== null" class="lyric-timestamp">{{
              fmt(line.time)
            }}</span>
          </button>
        </div>
        <div v-else-if="!amllLines.length" class="empty-lyrics">
          <h2>{{ loading ? "正在匹配歌词…" : "暂无歌词" }}</h2>
          <p>
            {{
              loading
                ? "正在查找对应歌曲版本"
                : track.metadataError || "在设置中匹配歌词，或导入 LRC、SRT、TXT。"
            }}
          </p>
          <button v-if="!loading" class="primary" @click="emit('settings')">
            歌词设置
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
