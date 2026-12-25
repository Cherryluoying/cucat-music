<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { imageData } from "../../fallback-theme/src/lib/image.ts";

const props = defineProps({ request: Function });
const endpoint = "/internal/admin/point-tracks";
const tracks = ref([]);
const total = ref(0);
const selectedId = ref("");
const form = ref(null);
const search = ref("");
const busy = ref(false);
const status = ref("");
const error = ref("");

const selected = computed(() => tracks.value.find((track) => track.id === selectedId.value));

function emptyTrack() {
  return { id: "", title: "", artist: "", album: "", coverUrl: "", lyrics: "" };
}

async function run(task) {
  if (busy.value) return;
  busy.value = true;
  status.value = "";
  error.value = "";
  try {
    await task();
  } catch (reason) {
    error.value = reason.message;
  } finally {
    busy.value = false;
  }
}

async function load() {
  await run(async () => {
    const params = new URLSearchParams({ search: search.value, limit: "200" });
    const result = await props.request(`${endpoint}?${params}`);
    tracks.value = result.tracks || [];
    total.value = result.total || 0;
    if (!tracks.value.some((track) => track.id === selectedId.value))
      selectedId.value = tracks.value[0]?.id || "";
    if (selectedId.value) await loadTrack(selectedId.value);
    else form.value = null;
  });
}

async function loadTrack(id) {
  const track = await props.request(`${endpoint}/${encodeURIComponent(id)}`);
  if (selectedId.value === id) form.value = { ...emptyTrack(), ...track };
}

async function selectTrack(id) {
  selectedId.value = id;
  await run(() => loadTrack(id));
}

async function save() {
  if (!form.value) return;
  await run(async () => {
    const updated = await props.request(`${endpoint}/${encodeURIComponent(form.value.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form.value),
    });
    form.value = { ...emptyTrack(), ...updated };
    tracks.value = tracks.value.map((track) =>
      track.id === updated.id ? { ...track, ...updated } : track
    );
    status.value = "歌曲信息已保存，立即生效";
  });
}

async function remove() {
  if (!form.value || !confirm(`确定删除《${form.value.title}》吗？数据库记录和缓存音频都会删除。`)) return;
  await run(async () => {
    await props.request(`${endpoint}/${encodeURIComponent(form.value.id)}`, { method: "DELETE" });
    tracks.value = tracks.value.filter((track) => track.id !== form.value.id);
    selectedId.value = tracks.value[0]?.id || "";
    form.value = null;
    if (selectedId.value) await loadTrack(selectedId.value);
    total.value = Math.max(0, total.value - 1);
    status.value = "歌曲已删除，服务无需重启";
  });
}

function coverUpload(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file || !form.value) return;
  run(async () => {
    form.value.coverUrl = await imageData(file, 1600);
    status.value = "封面已选好，请保存歌曲信息";
  });
}

onMounted(() => load());
</script>

<template>
  <section id="point-tracks" class="settings-card point-track-admin">
    <div class="library-admin-heading">
      <div>
        <span class="admin-kicker">SONG SERVICE</span>
        <h2>点歌歌曲</h2>
      </div>
      <button class="outline" :disabled="busy" @click="load()">刷新歌曲</button>
    </div>
    <p class="admin-help">修改点歌服务中的歌曲资料。删除歌曲会同时清理数据库记录和已缓存音频。</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="status" class="notice" role="status">{{ status }}</p>
    <div class="point-track-toolbar">
      <input v-model="search" placeholder="搜索歌曲、作者或专辑" @keyup.enter="load()" />
      <button class="outline" :disabled="busy" @click="load()">搜索</button>
      <small>共 {{ total }} 首</small>
    </div>
    <div class="point-track-layout">
      <div class="point-track-list">
        <button
          v-for="track in tracks"
          :key="track.id"
          class="point-track-row"
          :class="{ selected: track.id === selectedId }"
          :disabled="busy"
          @click="selectTrack(track.id)"
        >
          <strong>{{ track.title }}</strong>
          <span>{{ track.artist }}<template v-if="track.album"> · {{ track.album }}</template></span>
        </button>
        <p v-if="!tracks.length" class="admin-help">暂无点歌歌曲。</p>
      </div>
      <form v-if="form" class="point-track-form" @submit.prevent="save">
        <div class="point-track-form-heading">
          <div>
            <span class="admin-kicker">EDIT TRACK</span>
            <h3>{{ form.title || "编辑歌曲" }}</h3>
          </div>
          <small>{{ selected?.provider || "" }}</small>
        </div>
        <div class="form-grid">
          <label>歌曲名称<input v-model="form.title" maxlength="300" required /></label>
          <label>作者<input v-model="form.artist" maxlength="300" /></label>
          <label class="wide">专辑<input v-model="form.album" maxlength="300" /></label>
          <label class="wide">封面地址<textarea v-model="form.coverUrl" rows="2" placeholder="HTTPS 图片地址，或上传图片" /></label>
          <label class="admin-upload wide">上传封面<input type="file" accept="image/png,image/jpeg,image/webp" @change="coverUpload" /></label>
          <label class="wide">歌词<textarea v-model="form.lyrics" rows="14" maxlength="500000" placeholder="输入 LRC、TTML 或纯文本歌词" /></label>
        </div>
        <img v-if="form.coverUrl" class="point-track-cover" :src="form.coverUrl" alt="封面预览" />
        <div class="editor-actions">
          <button class="save" :disabled="busy">{{ busy ? "保存中…" : "保存歌曲信息" }}</button>
          <button type="button" class="danger-outline" :disabled="busy" @click="remove">删除歌曲</button>
        </div>
      </form>
    </div>
  </section>
</template>

<style scoped>
.point-track-admin {
  scroll-margin-top: 20px;
}
.point-track-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 20px 0;
}
.point-track-toolbar input {
  width: min(420px, 100%);
  border: 1px solid #d8d0c6;
  border-radius: 10px;
  padding: 10px 12px;
  background: rgba(255, 255, 255, .8);
}
.point-track-toolbar small,
.point-track-form-heading small {
  color: #8a837a;
}
.point-track-layout {
  display: grid;
  grid-template-columns: minmax(220px, .7fr) minmax(0, 1.5fr);
  gap: 22px;
}
.point-track-list {
  max-height: 680px;
  overflow: auto;
  border-top: 1px solid #e2dcd3;
}
.point-track-row {
  display: grid;
  gap: 4px;
  width: 100%;
  padding: 13px 12px;
  border: 0;
  border-bottom: 1px solid #e2dcd3;
  text-align: left;
  color: #544f48;
  background: transparent;
}
.point-track-row:hover,
.point-track-row.selected {
  background: #ebe3d8;
}
.point-track-row span {
  overflow: hidden;
  color: #8a837a;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.point-track-form {
  min-width: 0;
}
.point-track-form-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.point-track-form-heading h3 {
  margin: 6px 0 16px;
}
.point-track-cover {
  display: block;
  width: 150px;
  aspect-ratio: 1;
  margin-top: 18px;
  border-radius: 12px;
  object-fit: cover;
  background: #e9e3da;
}
.editor-actions {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-top: 20px;
}
.editor-actions .save {
  margin-top: 0;
}
.danger-outline {
  border: 1px solid #c6857d;
  border-radius: 10px;
  padding: 9px 13px;
  color: #9a3d35;
  background: transparent;
}
@media (max-width: 800px) {
  .point-track-layout {
    grid-template-columns: 1fr;
  }
  .point-track-list {
    max-height: 280px;
  }
}
</style>
