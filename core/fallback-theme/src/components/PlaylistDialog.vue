<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import SkyIcon from "../../../../shared/ui/components/SkyIcon.vue";
import { api } from "../lib/storage.ts";
const props = defineProps({
  playlists: Array,
  track: Object,
  playlist: Object,
  create: Boolean,
});
const emit = defineEmits(["close", "changed"]);
const creating = ref(props.create || !props.playlists?.length),
  name = ref(props.playlist?.name || ""),
  description = ref(props.playlist?.description || "");
const busy = ref(false),
  error = ref(""),
  confirming = ref(false),
  panel = ref(null);
const createdId = ref("");
const title = computed(() =>
  props.playlist ? "编辑歌单" : creating.value ? "新建歌单" : "添加到歌单"
);
let previousFocus;
onMounted(async () => {
  previousFocus = document.activeElement;
  await nextTick();
  (panel.value?.querySelector("input") || panel.value?.querySelector("button"))?.focus();
});
onBeforeUnmount(() => previousFocus?.isConnected && previousFocus.focus());
async function run(action) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await action();
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
function changed(playlist, deletedId) {
  emit("changed", { playlist, deletedId });
  emit("close");
}
function add(playlist) {
  run(async () => {
    const updated = await api(`/playlists/${playlist.id}/tracks/${props.track.id}`, {
      method: "POST",
      body: "{}",
    });
    changed(updated);
  });
}
function save() {
  run(async () => {
    const id = props.playlist?.id || createdId.value;
    let playlist = await api(`/playlists${id ? "/" + id : ""}`, {
      method: id ? "PUT" : "POST",
      body: JSON.stringify({ name: name.value, description: description.value }),
    });
    createdId.value = playlist.id;
    // Keep a successfully created playlist visible even if adding the song fails.
    emit("changed", { playlist });
    if (props.track) {
      playlist = await api(`/playlists/${playlist.id}/tracks/${props.track.id}`, {
        method: "POST",
        body: "{}",
      });
    }
    changed(playlist);
  });
}
function remove() {
  run(async () => {
    await api(`/playlists/${props.playlist.id}`, { method: "DELETE" });
    changed(null, props.playlist.id);
  });
}
function keydown(event) {
  if (event.key === "Escape") {
    event.stopPropagation();
    if (!busy.value) emit("close");
  }
  if (event.key !== "Tab") return;
  const items = [...panel.value.querySelectorAll("button:not(:disabled),input,textarea")];
  const first = items[0],
    last = items.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}
</script>
<template>
  <div
    class="settings-backdrop playlist-backdrop"
    @click.self="!busy && emit('close')"
    @keydown="keydown"
  >
    <section
      ref="panel"
      class="playlist-dialog"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
    >
      <header>
        <div>
          <small>MY PLAYLISTS</small>
          <h2>{{ title }}</h2>
        </div>
        <button
          class="icon-button"
          :disabled="busy"
          aria-label="关闭歌单窗口"
          @click="emit('close')"
        >
          <SkyIcon name="close" />
        </button>
      </header>
      <p v-if="track" class="playlist-subtitle">{{ track.title }} · {{ track.artist }}</p>
      <p v-if="error" class="error-notice" role="alert">{{ error }}</p>
      <template v-if="!creating && !playlist">
        <button
          class="secondary create-playlist"
          @click="
            creating = true;
            nextTick(() => panel.querySelector('input')?.focus());
          "
        >
          <SkyIcon name="add" />新建歌单
        </button>
        <div class="playlist-choices">
          <button
            v-for="item in playlists"
            :key="item.id"
            :disabled="busy || item.trackIds.includes(track.id)"
            @click="add(item)"
          >
            <SkyIcon
              :name="item.trackIds.includes(track.id) ? 'check' : 'playlist'"
            /><span
              ><strong>{{ item.name }}</strong
              ><small
                >{{ item.trackIds.length }} 首{{
                  item.trackIds.includes(track.id) ? " · 已添加" : ""
                }}</small
              ></span
            ><SkyIcon name="add" />
          </button>
        </div>
      </template>
      <form v-else @submit.prevent="save">
        <label
          >歌单名称<input
            v-model="name"
            required
            maxlength="100"
            placeholder="给喜欢的音乐起个名字"
            :disabled="busy"
        /></label>
        <label
          >歌单介绍<textarea
            v-model="description"
            maxlength="2000"
            rows="3"
            placeholder="写下这份歌单的心情（选填）"
            :disabled="busy"
          />
        </label>
        <div class="playlist-dialog-actions">
          <button class="primary" type="submit" :disabled="busy">
            {{
              busy
                ? "正在保存…"
                : playlist
                ? "保存歌单"
                : track
                ? "创建并添加歌曲"
                : "创建歌单"
            }}</button
          ><button
            v-if="!playlist && playlists.length && track"
            type="button"
            class="text-button"
            :disabled="busy"
            @click="creating = false"
          >
            选择已有歌单
          </button>
        </div>
      </form>
      <div v-if="playlist" class="playlist-delete">
        <template v-if="confirming"
          ><p>确定删除“{{ playlist.name }}”？音乐文件和播放队列会保留。</p>
          <button class="danger-button" :disabled="busy" @click="remove">
            确认删除歌单</button
          ><button class="text-button" :disabled="busy" @click="confirming = false">
            取消
          </button></template
        ><button v-else class="text-button" @click="confirming = true">
          <SkyIcon name="shanchu1" />删除歌单
        </button>
      </div>
    </section>
  </div>
</template>
