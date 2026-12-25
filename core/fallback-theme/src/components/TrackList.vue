<script setup lang="ts">
import Artwork from "../../../../shared/ui/components/Artwork.vue";
import SkyIcon from "../../../../shared/ui/components/SkyIcon.vue";
import { fmt } from "../lib/lyrics.ts";
import { splitArtistNames } from "../../../../shared/artists.ts";
import { ref } from "vue";
defineProps({
  tracks: Array,
  currentId: String,
  album: Boolean,
  compact: Boolean,
  removable: Boolean,
});
const emit = defineEmits([
  "play",
  "favorite",
  "settings",
  "play-next",
  "add-playlist",
  "comment",
  "remove-playlist-track",
  "artist",
]);
const menuTrackId = ref("");
let longPressTimer;
let suppressClick = false;
function openMenu(track) {
  menuTrackId.value = menuTrackId.value === track.id ? "" : track.id;
}
function playTrack(track, tracks) {
  if (suppressClick) {
    suppressClick = false;
    return;
  }
  emit('play', track, tracks);
}
function startLongPress(track) {
  clearTimeout(longPressTimer);
  longPressTimer = setTimeout(() => {
    suppressClick = true;
    menuTrackId.value = track.id;
  }, 520);
}
function stopLongPress() {
  clearTimeout(longPressTimer);
}
function openArtist(track) {
  const artist = splitArtistNames(track.artist)[0] || track.artist;
  if (artist) emit("artist", artist);
}
</script>
<template>
  <div class="track-table" :class="{ 'album-tracks': album, 'compact-tracks': compact }" @click="menuTrackId = ''">
    <div v-if="!compact" class="track-table-header">
      <span>#</span><span>标题</span><span class="playlist-column">歌单</span
      ><span>{{ album ? "音质" : "专辑" }}</span
      ><span>喜欢</span><span>时长</span><span />
    </div>
    <div
      v-for="(track, i) in tracks"
      :key="track.id"
      class="track-row"
      :class="{ current: currentId === track.id }"
      @pointerdown="startLongPress(track)"
      @pointerup="stopLongPress"
      @pointercancel="stopLongPress"
      @pointerleave="stopLongPress"
    >
      <button
        class="track-number"
        :aria-label="`播放 ${track.title}`"
        @click="playTrack(track, tracks)"
      >
        <span>{{ String(i + 1).padStart(2, "0") }}</span
        ><SkyIcon name="play" />
      </button>
      <button class="track-info" @click="playTrack(track, tracks)">
        <Artwork v-if="!album" class="track-cover" :cover="track.coverUrl" :title="track.title" /><Artwork class="mobile-track-cover" :cover="track.coverUrl" :title="track.title" /><span
          ><strong>{{ track.title }}</strong
          ><small
            ><i v-if="album" class="format-tag">{{ track.format }}</i
            ><span class="track-artist" @click.stop="openArtist(track)">{{ track.artist }}</span></small
          ></span
        >
      </button>
      <span class="track-album">{{ album ? track.format : track.album }}</span>
      <button
        class="icon-button heart"
        :class="{ liked: track.favorite }"
        :aria-label="track.favorite ? '取消喜欢' : '喜欢这首歌'"
        :aria-pressed="track.favorite"
        @click="emit('favorite', track)"
      >
        <SkyIcon name="heart" />
      </button>
      <span class="track-duration">{{ track.duration ? fmt(track.duration) : "—" }}</span>
      <div class="track-actions">
        <button
          class="icon-button"
          :aria-label="`下一首播放 ${track.title}`"
          title="下一首播放"
          @click="emit('play-next', track)"
        >
          <SkyIcon name="play-next" /></button
        ><button
          v-if="removable"
          class="icon-button"
          :aria-label="`从歌单移除 ${track.title}`"
          @click="emit('remove-playlist-track', track)"
        >
          <SkyIcon name="shanchu1" /></button>
        <button
          class="icon-button track-settings track-more-trigger"
          :aria-label="`更多操作 ${track.title}`"
          @pointerdown.stop
          @click.stop="openMenu(track)"
        >
          <SkyIcon name="more" />
        </button>
        <div v-if="menuTrackId === track.id" class="track-more-menu" @pointerdown.stop @click.stop>
          <button @click="emit('favorite', track); menuTrackId = ''">
            <SkyIcon name="heart" />{{ track.favorite ? '取消收藏' : '收藏歌曲' }}
          </button>
          <button @click="emit('play-next', track); menuTrackId = ''">
            <SkyIcon name="play-next" />下一首播放
          </button>
          <button @click="emit('add-playlist', track); menuTrackId = ''">
            <SkyIcon name="add" />添加到歌单
          </button>
          <button @click="emit('comment', track); menuTrackId = ''">歌曲评论</button>
          <button v-if="removable" @click="emit('remove-playlist-track', track); menuTrackId = ''">
            <SkyIcon name="shanchu1" />从歌单移除
          </button>
          <button v-else @click="emit('settings', track); menuTrackId = ''">
            <SkyIcon name="more" />歌曲设置
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
