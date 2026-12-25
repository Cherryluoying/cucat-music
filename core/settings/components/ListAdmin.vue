<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import type { CuratedList, ListKind } from "../../../model/index.ts";
import { libraryRoot, matches, useManagement, type AdminRequest, type TrackSummary } from "../management.ts";

const props = defineProps<{ kind:ListKind|"playlists"; request:AdminRequest }>();
const { busy, error, message, run, send } = useManagement(props.request);
const ordinary = props.kind === "playlists";
const endpoint = libraryRoot + (ordinary ? "/playlists" : "/curation/" + props.kind);
const label = {playlists:"歌单",daily:"日推排期","daily-playlists":"日推歌单",rankings:"排行榜"}[props.kind];
const hint = {
  playlists:"与音乐库的「我的歌单」同步。保存后按所选顺序播放。",
  daily:"按上海时间生效，每天一条排期。当天已发布的排期优先于轮换歌单。",
  "daily-playlists":"未指定当天排期时，系统每天从已发布的歌单中轮换一张。",
  rankings:"歌曲顺序即榜单名次。可创建多个榜单，发布后在音乐库首页显示。"
}[props.kind];
type Entry = Pick<CuratedList,"id"|"trackIds"|"name"|"description"|"date"|"published">;
const lists = ref<Entry[]>([]), sources = ref<Entry[]>([]);
const tracks = shallowRef<TrackSummary[]>([]);
const trackMap = computed(() => new Map(tracks.value.filter(t=>!t.hidden).map(t=>[t.id,t])));
const query = ref(""), listQuery = ref(""), limit = ref(30);
const empty = ():Entry => ({ id:"",name:"",description:"",trackIds:[],published:false,
  date:new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai"}).format(new Date()) });
const draft = ref(empty());
const selected = computed(() => new Set(draft.value.trackIds));
const results = computed(() => tracks.value.filter(t => !t.hidden && !selected.value.has(t.id) && matches(t,query.value)));
const filtered = computed(() => lists.value.filter(item => [item.name,item.date].join(" ").toLowerCase().includes(listQuery.value.trim().toLowerCase())));
watch(query,()=> limit.value = 30);
function edit(item = empty()) {
  draft.value = {...item,trackIds:[...item.trackIds]};
  query.value = message.value = error.value = "";
}
function copy(event:Event) {
  const select = event.target as HTMLSelectElement;
  const source = sources.value.find(item => item.id === select.value);
  select.value = "";
  if (!source || (draft.value.trackIds.length && !confirm("替换当前选曲？"))) return;
  draft.value.trackIds = [...source.trackIds];
  draft.value.name ||= source.name;
  draft.value.description ||= source.description;
}
function move(index:number,delta:number) {
  const ids = draft.value.trackIds;
  ids.splice(index+delta,0,ids.splice(index,1)[0]);
}
async function load() {
  lists.value = await props.request(endpoint);
  if (props.kind === "daily") lists.value.sort((a,b)=>b.date.localeCompare(a.date));
}
function save() {
  run(async () => {
    const item = draft.value;
    const saved = await send(endpoint + (item.id ? "/" + item.id : ""),item.id ? "PUT" : "POST",item);
    edit(saved);
    listQuery.value = "";
    await load();
  },ordinary ? "歌单已保存" : draft.value.published ? "已保存并发布" : "已保存为草稿");
}
function remove() {
  if (!confirm("确定删除「"+draft.value.name+"」？歌曲本身会保留。")) return;
  run(async () => {
    await send(endpoint+"/"+draft.value.id,"DELETE");
    edit();
    await load();
  },"已删除");
}
onMounted(() => run(async () => {
  await load();
  if (!ordinary) sources.value = await props.request(libraryRoot+"/playlists");
  if (props.kind === "daily") sources.value.push(...await props.request(libraryRoot+"/curation/daily-playlists"));
  tracks.value = await props.request(libraryRoot+"/tracks");
}));
</script>
<template>
  <section class="settings-card manager">
    <p>{{ hint }}</p>
    <p v-if="error" class="form-error banner" role="alert">{{ error }}</p>
    <p v-if="message" class="notice" role="status">{{ message }}</p>
    <fieldset class="split" :disabled="busy">
      <div>
        <div class="tools">
          <input v-model="listQuery" type="search" placeholder="查找名称或日期" />
          <button class="outline" @click="edit()">新建{{ label }}</button>
        </div>
        <div class="records">
          <button v-for="item in filtered" :key="item.id" class="record" :class="{chosen:item.id === draft.id}" @click="edit(item)">
            <strong>{{ item.name }}</strong>
            <small>{{ item.date }} {{ item.trackIds.length }} 首 {{ ordinary ? '' : item.published ? '· 已发布' : '· 草稿' }}</small>
          </button>
          <p v-if="!filtered.length">{{ busy ? '加载中…' : '暂无匹配记录' }}</p>
        </div>
      </div>
      <form @submit.prevent="save">
        <h3>{{ draft.id ? '编辑' : '新建' }}{{ label }}</h3>
        <div class="form-grid">
          <label class="wide">名称<input v-model.trim="draft.name" maxlength="100" required /></label>
          <label class="wide">简介<textarea v-model="draft.description" maxlength="2000" rows="2"></textarea></label>
          <label v-if="kind === 'daily'">推荐日期<input type="date" v-model="draft.date" required /></label>
          <label v-if="sources.length">复制歌单选曲<select value="" @change="copy"><option value="">选择来源</option>
            <option v-for="source in sources" :key="source.id" :value="source.id">{{ source.name }} · {{ source.trackIds.length }} 首</option>
          </select></label>
          <label v-if="!ordinary" class="check wide"><input type="checkbox" v-model="draft.published" />发布到音乐库</label>
        </div>
        <h4>{{ kind === 'rankings' ? '榜单顺序' : '已选歌曲' }} · {{ selected.size }}</h4>
        <div v-if="selected.size" class="songs">
          <div class="song" v-for="(id,i) in draft.trackIds" :key="id">
            <b>{{ i+1 }}</b>
            <span>{{ trackMap.has(id) ? trackMap.get(id)?.title + ' · ' + trackMap.get(id)?.artist : '歌曲失效或已下架，请移除' }}</span>
            <button type="button" class="outline" :disabled="!i" @click="move(i,-1)">上移</button>
            <button type="button" class="outline" :disabled="i === draft.trackIds.length-1" @click="move(i,1)">下移</button>
            <button type="button" class="outline danger" @click="draft.trackIds.splice(i,1)">移除</button>
          </div>
        </div>
        <div class="tools"><input type="search" v-model="query" placeholder="搜索曲库中的歌曲、艺人或专辑" @keydown.enter.prevent /></div>
        <div class="songs">
          <div class="song" v-for="t in results.slice(0,limit)" :key="t.id">
            <span>{{ t.title }} · {{ t.artist }} · {{ t.album }}</span>
            <button type="button" class="outline" @click="draft.trackIds.push(t.id)">添加</button>
          </div>
          <button type="button" class="outline" v-if="results.length > limit" @click="limit += 30">加载更多</button>
          <p v-if="!results.length && !busy">没有可添加的歌曲</p>
        </div>
        <div class="tools">
          <button class="save">{{ ordinary ? '保存歌单' : draft.published ? '保存并发布' : '保存为草稿' }}</button>
          <button v-if="draft.id" type="button" class="outline danger" @click="remove">删除{{ label }}</button>
        </div>
      </form>
    </fieldset>
  </section>
</template>
