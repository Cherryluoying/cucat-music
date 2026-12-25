<script setup lang="ts">
import SkyIcon from "../components/SkyIcon.vue";
import Artwork from "../components/Artwork.vue";
import { mainMiniPlayerEmits, mainMiniPlayerProps, progressPercent } from "./main-miniplayer.ts";

const props = defineProps(mainMiniPlayerProps);
const emit = defineEmits(mainMiniPlayerEmits);
const fmt = (seconds: number) => {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
};

function seek(event: Event) {
  emit("seek", Number((event.target as HTMLInputElement).value));
}

function updateVolume(event: Event) {
  emit("volume-change", Number((event.target as HTMLInputElement).value));
}
</script>

<template>
  <footer
    class="main-miniplayer"
    :class="{ 'is-player-open': props.playerOpen }"
    @click="emit('open', $event)"
  >
    <div
      class="main-miniplayer__seek-control"
      :style="{ '--progress': `${progressPercent(props.position, props.duration)}%` }"
    >
      <input
        class="main-miniplayer__seek"
        type="range"
        min="0"
        :max="props.duration || 0"
        step="0.1"
        :value="props.position"
        :disabled="!props.duration"
        aria-label="播放进度"
        @input="seek"
      />
      <span class="main-miniplayer__progress-line" aria-hidden="true" />
    </div>

    <div class="main-miniplayer__body">
      <div class="main-miniplayer__song">
        <div
          class="main-miniplayer__track"
          :class="{ disabled: !props.current }"
          role="button"
          tabindex="0"
          aria-label="打开歌词"
          @click="props.current && emit('open-track')"
          @keydown.enter="props.current && emit('open-track')"
        >
          <Artwork
            :cover="props.current?.coverUrl"
            :title="props.current?.title"
            :playing="props.playing"
            disc
          />
          <span class="main-miniplayer__track-meta">
            <strong>{{ props.current?.title || "选择一首歌曲" }}</strong>
            <button
              class="main-miniplayer__artist"
              :disabled="!props.current?.artist"
              @click.stop="emit('artist', props.current?.artist)"
            >
              {{ props.current?.artist || "你的私人音乐收藏" }}
            </button>
            <em v-if="props.playbackError">{{ props.playbackError }}</em>
          </span>
        </div>
        <button
          class="icon-button main-miniplayer__favorite"
          :class="{ liked: props.current?.favorite }"
          :disabled="!props.current"
          aria-label="喜欢当前歌曲"
          :aria-pressed="Boolean(props.current?.favorite)"
          @click="emit('favorite')"
        >
          <SkyIcon name="heart" />
        </button>
      </div>

      <div class="main-miniplayer__transport">
        <button
          class="icon-button main-miniplayer__mode"
          :title="props.modeLabel"
          :aria-label="props.modeLabel"
          @click="emit('cycle-mode')"
        >
          <SkyIcon
            :name="props.mode === 'shuffle' ? 'random' : 'xunhuan'"
            :single="props.mode === 'single'"
          />
        </button>
        <button
          class="icon-button"
          :disabled="!props.queue.length"
          aria-label="上一首"
          @click="emit('previous')"
        >
          <SkyIcon name="previous" />
        </button>
        <button
          class="play-button"
          :aria-label="props.playing ? '暂停' : '播放'"
          @click="emit('toggle')"
        >
          <SkyIcon :name="props.playing ? 'pause' : 'play'" />
        </button>
        <button
          class="icon-button"
          :disabled="!props.queue.length"
          aria-label="下一首"
          @click="emit('next')"
        >
          <SkyIcon name="next" />
        </button>
        <button
          class="icon-button"
          aria-label="播放列表"
          :aria-expanded="props.queueOpen"
          @click="emit('queue-toggle')"
        >
          <SkyIcon name="playlist" />
        </button>
      </div>

      <div class="main-miniplayer__extras">
        <button
          class="icon-button main-miniplayer__mode-mobile"
          :title="props.modeLabel"
          :aria-label="props.modeLabel"
          @click="emit('cycle-mode')"
        >
          <SkyIcon
            :name="props.mode === 'shuffle' ? 'random' : 'xunhuan'"
            :single="props.mode === 'single'"
          />
        </button>
        <span class="main-miniplayer__time">
          {{ fmt(props.position) }} <i>/</i> {{ fmt(props.duration) }}
        </span>
        <button
          class="icon-button main-miniplayer__lyrics"
          :disabled="!props.current"
          aria-label="显示歌词"
          @click="emit('lyric-toggle')"
        >
          词
        </button>
        <button
          class="icon-button main-miniplayer__fullscreen"
          :disabled="!props.current"
          :aria-label="props.immersive ? '退出全屏' : '进入全屏'"
          :title="props.immersive ? '退出全屏' : '进入全屏'"
          :aria-pressed="props.immersive"
          @click="emit('immersive')"
        >
          <SkyIcon :name="props.immersive ? 'exit-fullscreen' : 'quanping'" />
        </button>
        <div
          class="main-miniplayer__volume"
          :class="{ 'is-open': props.volumeOpen }"
          @keydown.esc="emit('toggle-volume')"
        >
          <button
            class="icon-button"
            :aria-label="props.isPhone ? '调整音量' : '打开音量控制'"
            :aria-expanded="props.volumeOpen"
            :class="{ muted: !props.volume }"
            @click="emit('toggle-volume')"
          >
            <SkyIcon name="shengyin" />
          </button>
          <div class="main-miniplayer__volume-popover">
            <input
              :value="props.volume"
              type="range"
              min="0"
              max="1"
              step=".01"
              aria-label="音量"
              :style="{ '--progress': `${props.volume * 100}%` }"
              @input="updateVolume"
            />
          </div>
        </div>
        <a
          v-if="!props.library && props.current?.downloadUrl"
          class="icon-button main-miniplayer__download"
          :href="props.current.downloadUrl"
          aria-label="下载歌曲"
        >
          <SkyIcon name="xiazai" />
        </a>
      </div>
    </div>
  </footer>
</template>
