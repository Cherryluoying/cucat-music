<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { imageData } from "../../fallback-theme/src/lib/image.ts";
import { libraryRoot, matches, useManagement, type AdminRequest, type TrackSummary } from "../management.ts";

const props = defineProps<{lyrics:boolean; request:AdminRequest}>();
const { busy, error, message, run, send } = useManagement(props.request);
const endpoint = libraryRoot + "/tracks";
const tracks = shallowRef<TrackSummary[]>([]);
const search = ref(""), filter = ref("all"), limit = ref(50);
const results = computed(() => tracks.value.filter(t =>
  matches(t,search.value) && (filter.value === "hidden" ? t.hidden :
    !t.hidden && (filter.value === "all" || t.hasLyrics === (filter.value === "with")))));
watch([search,filter],()=> limit.value = 50);
type Detail = Pick<TrackSummary,"id"|"title"|"artist"|"album"> & {lyrics:string; coverUrl:string; customLyrics:boolean};
const selected = ref<Detail>();
const original = shallowRef<Detail>();
const hidden = computed(() => tracks.value.find(t => t.id === selected.value?.id)?.hidden);
const cover = ref<string | null>();
function edit(value:Detail) {
  original.value = value;
  selected.value = {...value};
  cover.value = undefined;
}
async function load() {
  tracks.value = await props.request(endpoint);
  selected.value = undefined;
}
function choose(id:string) {
  run(async () => edit(await props.request(endpoint + "/" + id)));
}
function save(reset = false) {
  const song = selected.value!;
  const patch:Record<string,string|null> = {};
  if (props.lyrics) patch.lyrics = reset ? null : song.lyrics;
  else {
    for (const key of ["title","artist","album"] as const) {
      if (reset) patch[key] = null;
      else if (song[key] !== original.value![key]) patch[key] = song[key];
    }
    if (reset || cover.value !== undefined) patch.cover = reset ? null : cover.value!;
  }
  run(async () => {
    const saved:Detail = await send(endpoint + "/" + song.id,"PUT",patch);
    edit(saved);
    tracks.value = tracks.value.map(t => t.id === saved.id ? {
      ...t,title:saved.title,artist:saved.artist,album:saved.album,hasLyrics:!!saved.lyrics
    } : t);
  }, reset ? "已恢复默认资料" : "已保存");
}
function toggleHidden() {
  const song = selected.value!;
  const restore = hidden.value;
  if (!restore && !confirm("从曲库下架《"+song.title+"》？源文件、歌单关联和资料会保留，可随时恢复。")) return;
  run(async () => {
    await send(endpoint + "/" + song.id + (restore ? "/restore" : ""),restore ? "POST" : "DELETE");
    await load();
  },restore ? "已恢复上架" : "已下架，可在「已下架」中恢复");
}
function upload(event:Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  run(async () => {
    if (!props.lyrics) cover.value = await imageData(file);
    else {
      if (file.size > 2000000) throw new Error("歌词文件过大");
      const text = await file.text();
      if (text.length > 500000) throw new Error("歌词不能超过 50 万字符");
      selected.value!.lyrics = text;
    }
  },"导入成功，请检查后保存");
}
onMounted(() => run(load));
</script>
<template>
  <section class="settings-card manager">
    <div class="tools">
      <input v-model="search" type="search" placeholder="搜索歌曲、艺人或专辑" />
      <select v-model="filter" aria-label="筛选歌曲">
        <option value="all">全部在架</option><option value="with">已有歌词</option>
        <option value="without">缺少歌词</option><option v-if="!lyrics" value="hidden">已下架</option>
      </select>
      <button class="outline" :disabled="busy" @click="run(load)">刷新</button>
      <small>{{ results.length }} 首</small>
    </div>
    <p v-if="error" class="form-error banner" role="alert">{{ error }}</p>
    <p v-if="message" class="notice" role="status">{{ message }}</p>
    <fieldset class="split" :disabled="busy">
      <div class="records">
        <button v-for="song in results.slice(0,limit)" :key="song.id" class="record" :class="{chosen:song.id === selected?.id}" @click="choose(song.id)">
          <strong>{{ song.title }}</strong><span>{{ song.artist }} · {{ song.album }}</span>
          <small>{{ song.hidden ? '已下架' : song.hasLyrics ? '有歌词' : '暂无歌词' }}</small>
        </button>
        <button class="outline" v-if="results.length > limit" @click="limit += 50">加载更多</button>
        <p v-if="!results.length">{{ busy ? '加载中…' : '暂无匹配歌曲' }}</p>
      </div>
      <form v-if="selected" @submit.prevent="save()">
        <h3>{{ selected.title }} · {{ selected.artist }}</h3>
        <template v-if="hidden">
          <button type="button" class="outline" @click="toggleHidden">恢复上架</button>
        </template>
        <template v-else>
          <div v-if="lyrics" class="form-grid">
            <label class="wide">导入歌词<input type="file" accept=".txt,.lrc,.srt,.ttml,.yrc,.qrc" @change="upload" /></label>
            <label class="wide">{{ selected.customLyrics ? '自定义歌词' : '歌曲歌词' }}
              <textarea rows="17" v-model="selected.lyrics" spellcheck="false" maxlength="500000" placeholder="粘贴带时间轴的歌词或纯文本"></textarea>
              <small>清空后保存可隐藏歌词。恢复默认会移除自定义版本。</small>
            </label>
          </div>
          <div v-else class="form-grid">
            <label class="wide">歌曲名称<input v-model.trim="selected.title" required maxlength="300" /></label>
            <label>艺人<input v-model.trim="selected.artist" maxlength="300" /></label>
            <label>专辑显示名<input v-model.trim="selected.album" maxlength="300" /></label>
            <label class="wide">上传封面<input type="file" accept="image/png,image/webp,image/jpeg" @change="upload" /></label>
            <label class="wide">封面地址<input :value="cover?.startsWith('data:') ? '' : cover" placeholder="HTTPS 地址，留空保留现有封面" @input="cover = ($event.target as HTMLInputElement).value || undefined" /></label>
            <img v-if="cover || selected.coverUrl?.match(/^(https:|data:)/)" class="preview" :src="cover || selected.coverUrl" alt="封面预览" referrerpolicy="no-referrer" />
          </div>
          <div class="tools">
            <button class="save">{{ lyrics ? '保存歌词' : '保存歌曲' }}</button>
            <button type="button" class="outline" @click="save(true)">{{ lyrics ? '恢复默认歌词' : '恢复默认资料' }}</button>
            <button v-if="!lyrics" type="button" class="outline danger" @click="toggleHidden">下架歌曲</button>
          </div>
        </template>
      </form>
      <p v-else>请选择歌曲。{{ lyrics ? '可直接编辑歌词或导入文件。' : '曲库下架会保留源文件。点歌记录请到「点歌歌曲」管理。' }}</p>
    </fieldset>
  </section>
</template>
