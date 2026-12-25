<script setup lang="ts">
import { computed, onMounted, ref, toRaw } from "vue";
import { imageData } from "../../fallback-theme/src/lib/image.ts";
import { artistKey, collectArtists } from "../../../shared/artists.ts";
const props = defineProps({ request: Function, bannersOnly: Boolean });
onMounted(() => load());
const data = ref(null),
  form = ref(null),
  busy = ref(false),
  status = ref(""),
  error = ref(""),
  tab = ref("layout");
const keyword = ref(""),
  selectedAlbum = ref(""),
  selectedTrack = ref(""),
  coverUrl = ref(""),
  artistValue = ref(""),
  description = ref(""),
  releaseDate = ref("");
const album = computed(() =>
  data.value?.albums.find((a) => a.id === selectedAlbum.value)
);
const track = computed(() =>
  data.value?.tracks.find((t) => t.id === selectedTrack.value)
);
const filtered = computed(() =>
  (data.value?.tracks || [])
    .filter((t) =>
      `${t.title} ${t.artist} ${t.album}`
        .toLowerCase()
        .includes(keyword.value.toLowerCase())
    )
    .slice(0, 200)
);
const endpoint = "/internal/admin/library";
const directoryForm = ref({ mountPoints: [] });
const artistName = ref(""),
  artistAvatar = ref("");
const artistNames = computed(() =>
  [
    ...new Set([
      ...(data.value?.tracks || []).map((t) => t.artist),
      ...(data.value?.artists || []).map((a) => a.name),
    ]),
  ].sort((a, b) => a.localeCompare(b, "zh-CN"))
);
const homepageArtistOptions = computed(() =>
  collectArtists(data.value?.tracks || [], data.value?.artists || [])
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))
);
function toggleHomepageArtist(name) {
  const names = form.value.artistNames || (form.value.artistNames = []);
  const key = artistKey(name);
  const index = names.findIndex((item) => artistKey(item) === key);
  if (index < 0) names.push(name);
  else names.splice(index, 1);
}
function homepageArtistSelected(name) {
  return (form.value?.artistNames || []).some((item) => artistKey(item) === artistKey(name));
}
function selectArtist() {
  artistAvatar.value =
    data.value?.artists?.find(
      (a) => a.name.toLowerCase() === artistName.value.trim().toLowerCase()
    )?.avatar || "";
}
function artistUpload(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (file)
    run(async () => {
      artistAvatar.value = await imageData(file, 512);
      status.value = "头像已选好，请保存艺人头像";
    });
}
function saveArtist(avatar = artistAvatar.value) {
  run(async () => {
    const updated = await props.request(
      `${endpoint}/artists`,
      json("PUT", { name: artistName.value, avatar })
    );
    data.value.artists = [
      ...(data.value.artists || []).filter((a) => a.id !== updated.id),
      ...(updated.avatar ? [updated] : []),
    ];
    selectArtist();
    status.value = "艺人头像已保存，音乐库刷新后生效";
  });
}
function addMount() {
  directoryForm.value.mountPoints.push({ path: "", name: "" });
}
function saveDirectories() {
  run(async () => {
    directoryForm.value = await props.request(
      `${endpoint}/directories`,
      json("PUT", directoryForm.value)
    );
    data.value = await props.request(`${endpoint}/catalog?refresh=1`);
    status.value = "挂载点配置已保存，子目录专辑已重新整理；歌曲匹配和收藏不变";
  });
}
const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
async function run(fn) {
  if (busy.value) return;
  busy.value = true;
  status.value = "";
  error.value = "";
  try {
    await fn();
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
function load(refresh = false) {
  run(async () => {
    data.value = await props.request(`${endpoint}/catalog${refresh ? "?refresh=1" : ""}`);
    form.value = structuredClone(toRaw(data.value.homepage));
    form.value.featuredArtist ||= { name: "", avatar: "" };
    form.value.artistSelection ||= "auto";
    form.value.artistNames ||= [];
    directoryForm.value = structuredClone(
      toRaw(data.value.directorySettings || { mountPoints: [] })
    );
    selectedAlbum.value ||= data.value.albums[0]?.id || "";
    selectedTrack.value ||= data.value.tracks[0]?.id || "";
    selectResource();
  });
}
function save() {
  run(async () => {
    if (props.bannersOnly) {
      const { banners, carouselInterval } = form.value;
      Object.assign(form.value,await props.request(`${endpoint}/banners`,json("PUT",{banners,carouselInterval})));
    } else {
      form.value = await props.request(`${endpoint}/homepage`, json("PUT", form.value));
    }
    status.value = "主页配置已保存，重新打开或刷新音乐库即可看到更新";
  });
}
function addBanner() {
  form.value.banners.push({
    title: "",
    subtitle: "",
    image: "",
    targetType: data.value.albums.length ? "album" : "track",
    targetId: data.value.albums[0]?.id || data.value.tracks[0]?.id || "",
  });
}
function move(array, index, delta) {
  const next = index + delta;
  if (next >= 0 && next < array.length)
    [array[index], array[next]] = [array[next], array[index]];
}
function toggle(ids, id) {
  const index = ids.indexOf(id);
  if (index < 0) ids.push(id);
  else ids.splice(index, 1);
}
const title = (id) => {
  const item = data.value.tracks.find((t) => t.id === id);
  return item ? `${item.title} · ${item.album}` : "歌曲已不存在，请移除";
};
function bannerUpload(event, banner) {
  const file = event.target.files[0];
  event.target.value = "";
  if (file)
    run(async () => {
      banner.image = await imageData(file, 1600);
      status.value = "轮播图片已选好，请保存主页配置";
    });
}
function homepageArtistUpload(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (file)
    run(async () => {
      form.value.featuredArtist.avatar = await imageData(file, 512);
      status.value = "主页艺人头像已选好，请保存主页配置";
    });
}
function clearHomepageArtistAvatar() {
  if (form.value?.featuredArtist) form.value.featuredArtist.avatar = "";
}
function selectResource() {
  const item = tab.value === "tracks" ? track.value : album.value;
  coverUrl.value = item?.coverUrl || "";
  artistValue.value = item?.artist || "";
  description.value = album.value?.description || "";
  releaseDate.value = album.value?.releaseDate || "";
}
function switchTab(value) {
  tab.value = value;
  selectResource();
}
function saveResource(cover = coverUrl.value) {
  run(async () => {
    const isTrack = tab.value === "tracks",
      id = isTrack ? selectedTrack.value : selectedAlbum.value;
    const updated = await props.request(
      `${endpoint}/${isTrack ? "tracks" : "albums"}/${id}`,
      json(
        "PUT",
        isTrack
          ? { cover, artist: artistValue.value }
          : { cover, description: description.value, releaseDate: releaseDate.value }
      )
    );
    const items = isTrack ? data.value.tracks : data.value.albums;
    items.splice(
      items.findIndex((t) => t.id === id),
      1,
      updated
    );
    selectResource();
    status.value = "封面与资料已保存";
  });
}
function coverUpload(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (file)
    run(async () => {
      coverUrl.value = await imageData(file);
      status.value = "图片已选好，请保存封面资料";
    });
}
function matchCovers() {
  run(async () => {
    let done = 0,
      failed = 0;
    for (const a of data.value.albums.filter((a) => !a.coverUrl)) {
      const t = data.value.tracks.find((t) => t.albumId === a.id);
      if (!t) continue;
      try {
        const result = await props.request(
          `${endpoint}/metadata/${t.id}`,
          json("POST", {})
        );
        if (result.coverUrl) {
          a.coverUrl = result.coverUrl;
          done++;
        } else failed++;
      } catch {
        failed++;
      }
      status.value = `已匹配 ${done} 张，未匹配 ${failed} 张…`;
    }
    selectResource();
    status.value = `匹配完成：${done} 张已更新，${failed} 张需手动上传或在播放器选择版本`;
  });
}
</script>
<template>
  <section id="library-settings" class="settings-card library-admin">
    <div class="library-admin-heading">
      <div>
        <span class="admin-kicker">PRIVATE HOMEPAGE</span>
        <h2>{{ bannersOnly ? "首页轮播" : "隐藏主页设置" }}</h2>
      </div>
      <button class="outline" :disabled="busy" @click="load(Boolean(data))">
        {{ data ? "刷新曲库与配置" : "加载音乐库设置" }}
      </button>
    </div>
    <p v-if="!bannersOnly" class="admin-help">
      管理专辑封面、单曲展示、轮播图与推荐歌曲。配置保存在服务器，音乐库刷新后生效。
    </p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="status" class="notice" role="status">{{ status }}</p>
    <p v-if="busy" class="admin-help">正在处理，请稍候…</p>
    <template v-if="data && form">
      <p v-if="data.warnings?.length" class="notice" role="status">
        {{ data.warnings.join("；") }}
      </p>
      <nav v-if="!bannersOnly" class="library-admin-tabs">
        <button
          v-for="[key, label] in [
            ['layout', '主页编排'],
            ['directories', '目录挂载点'],
            ['albums', '专辑封面'],
            ['tracks', '单曲封面'],
            ['artists', '艺人头像'],
          ]"
          :key="key"
          :class="{ selected: tab === key }"
          :disabled="busy"
          @click="switchTab(key)"
        >
          {{ label }}
        </button>
      </nav>
      <fieldset :disabled="busy">
        <template v-if="tab === 'layout'">
          <div class="home-switches">
            <template v-if="!bannersOnly">
            <label><input v-model="form.showAlbums" type="checkbox" />显示专辑</label
            ><label><input v-model="form.showSingles" type="checkbox" />显示单曲</label
            ><label><input v-model="form.showArtists" type="checkbox" />显示歌手</label
            ><label
              ><input
                v-model="form.showRecommendations"
                type="checkbox"
              />显示推荐歌曲</label
            ></template><label
              >轮播间隔（秒）<input
                v-model.number="form.carouselInterval"
                type="number"
                min="3"
                max="30"
            /></label>
          </div>
          <div v-if="!bannersOnly" class="homepage-artist-editor">
            <h3>主页艺人</h3>
            <p class="admin-help">可以控制主页显示哪些艺人，并为主页艺人覆盖名称与头像。</p>
            <label class="admin-inline"
              >艺人展示方式<select v-model="form.artistSelection">
                <option value="auto">自动：展示曲库全部艺人</option>
                <option value="custom">自定义：只展示勾选的艺人</option>
              </select></label
            >
            <div v-if="form.artistSelection === 'custom'" class="homepage-artist-picker">
              <label v-for="artist in homepageArtistOptions" :key="artistKey(artist.name)">
                <input
                  type="checkbox"
                  :checked="homepageArtistSelected(artist.name)"
                  @change="toggleHomepageArtist(artist.name)"
                />
                <span>{{ artist.name }}</span><small>{{ artist.count }} 首歌曲</small>
              </label>
              <p v-if="!homepageArtistOptions.length" class="admin-help">当前曲库还没有可选择的艺人。</p>
            </div>
            <div class="form-grid">
              <label class="wide"
                >主页艺人名称<input
                  v-model="form.featuredArtist.name"
                  maxlength="160"
                  placeholder="例如：周杰伦"
              /></label>
            </div>
            <div class="cover-editor homepage-artist-preview">
              <img
                :src="form.featuredArtist.avatar || '/cover-default.png'"
                alt="主页艺人头像预览"
                style="border-radius: 50%"
              />
              <div>
                <label class="admin-upload"
                  >上传主页艺人头像<input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    @change="homepageArtistUpload"
                /></label>
                <button
                  class="outline"
                  :disabled="!form.featuredArtist.avatar"
                  @click="clearHomepageArtistAvatar"
                >
                  清除主页头像
                </button>
              </div>
            </div>
            <div class="form-grid">
              <label class="wide"
                >主页艺人头像地址<input
                  :value="form.featuredArtist.avatar.startsWith('data:') ? '' : form.featuredArtist.avatar"
                  placeholder="HTTPS 图片地址（或使用上传图片）"
                  @input="form.featuredArtist.avatar = $event.target.value"
              /></label>
            </div>
          </div>
          <div class="library-admin-heading">
            <h3>轮播图</h3>
            <button
              class="outline"
              :disabled="form.banners.length >= 12"
              @click="addBanner"
            >
              添加轮播图
            </button>
          </div>
          <p class="admin-help">
            未配置时展示前三张专辑。支持最多 12 张，图片为空时使用目标封面。
          </p>
          <article v-for="(banner, i) in form.banners" :key="i" class="banner-editor">
            <div class="banner-preview">
              <img :src="banner.image || '/cover-default.png'" alt="轮播预览" /><label
                class="admin-upload"
                >上传轮播图<input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  @change="bannerUpload($event, banner)"
              /></label>
            </div>
            <div class="form-grid">
              <label
                >轮播标题<input
                  v-model="banner.title"
                  maxlength="100"
                  placeholder="留空跟随歌曲或专辑名称" /></label
              ><label>副标题<input v-model="banner.subtitle" maxlength="240" /></label
              ><label class="wide"
                >轮播图片地址<input
                  :value="banner.image.startsWith('data:') ? '' : banner.image"
                  placeholder="HTTPS 图片地址（上传图片后可留空）"
                  @input="banner.image = $event.target.value" /></label
              ><label
                >点击行为<select
                  v-model="banner.targetType"
                  @change="
                    banner.targetId =
                      (banner.targetType === 'album' ? data.albums : data.tracks)[0]
                        ?.id || ''
                  "
                >
                  <option value="album">打开专辑</option>
                  <option value="track">播放歌曲</option>
                </select></label
              ><label
                >目标<select v-model="banner.targetId">
                  <option
                    v-for="item in banner.targetType === 'album'
                      ? data.albums
                      : data.tracks"
                    :key="item.id"
                    :value="item.id"
                  >
                    {{ item.title }}{{ item.album ? " · " + item.album : "" }}
                  </option>
                </select></label
              >
            </div>
            <div class="editor-actions">
              <button
                class="outline"
                :disabled="i === 0"
                @click="move(form.banners, i, -1)"
              >
                上移</button
              ><button
                class="outline"
                :disabled="i === form.banners.length - 1"
                @click="move(form.banners, i, 1)"
              >
                下移</button
              ><button class="outline" @click="form.banners.splice(i, 1)">
                移除轮播图
              </button>
            </div>
          </article>
          <template v-if="!bannersOnly">
          <h3>推荐歌曲与单曲</h3>
          <p class="admin-help">
            推荐歌曲留空时展示曲库前 6 首。单曲默认展示根目录歌曲，也可自定义选曲。
          </p>
          <label class="admin-inline"
            >单曲来源<select v-model="form.singleSelection">
              <option value="auto">自动：根目录单曲</option>
              <option value="custom">自定义选择</option>
            </select></label
          >
          <div class="ordered-selections">
            <div
              v-for="[key, label] in [
                ['recommendedTrackIds', '推荐顺序'],
                ['singleTrackIds', '单曲顺序'],
              ]"
              :key="key"
            >
              <h4>{{ label }}</h4>
              <ol>
                <li v-for="(id, i) in form[key]" :key="id">
                  <span>{{ title(id) }}</span
                  ><button
                    :disabled="i === 0"
                    aria-label="歌曲上移"
                    @click="move(form[key], i, -1)"
                  >
                    ↑</button
                  ><button
                    :disabled="i === form[key].length - 1"
                    aria-label="歌曲下移"
                    @click="move(form[key], i, 1)"
                  >
                    ↓</button
                  ><button aria-label="移除歌曲" @click="form[key].splice(i, 1)">
                    ×
                  </button>
                </li>
              </ol>
            </div>
          </div>
          <input
            v-model="keyword"
            class="admin-song-search"
            aria-label="筛选主页歌曲"
            placeholder="搜索歌曲、专辑"
          />
          <div class="admin-song-picker">
            <div v-for="t in filtered" :key="t.id">
              <span
                ><strong>{{ t.title }}</strong
                ><small>{{ t.album }} · {{ t.artist }}</small></span
              ><label
                ><input
                  type="checkbox"
                  :checked="form.recommendedTrackIds.includes(t.id)"
                  @change="toggle(form.recommendedTrackIds, t.id)"
                />推荐</label
              ><label
                ><input
                  type="checkbox"
                  :disabled="form.singleSelection !== 'custom'"
                  :checked="form.singleTrackIds.includes(t.id)"
                  @change="toggle(form.singleTrackIds, t.id)"
                />单曲</label
              >
            </div>
          </div>
          </template>
          <button class="save" @click="save">{{ bannersOnly ? "保存轮播图" : "保存主页配置" }}</button>
        </template>
        <template v-else-if="tab === 'directories'">
          <h3>OpenList 挂载点容器</h3>
          <p class="admin-help">
            填写 OpenList 的目录路径并命名，例如 /VA →
            联通云盘挂载点。挂载点本身不作为专辑，其直接音频归入单曲，内部每个有音频的文件夹仍独立显示为专辑。根目录自动作为容器；未标记的目录保持专辑识别。这里不会修改
            OpenList 的实际挂载。
          </p>
          <datalist id="library-directories">
            <option
              v-for="directory in data.directories"
              :key="directory.path"
              :value="directory.path"
            />
          </datalist>
          <article
            v-for="(mount, i) in directoryForm.mountPoints"
            :key="i"
            class="banner-editor"
          >
            <div class="form-grid">
              <label
                >目录路径<input
                  v-model="mount.path"
                  list="library-directories"
                  placeholder="/VA" /></label
              ><label
                >挂载点名称<input
                  v-model="mount.name"
                  maxlength="100"
                  placeholder="联通云盘挂载点"
              /></label>
            </div>
            <button class="outline" @click="directoryForm.mountPoints.splice(i, 1)">
              移除挂载点标记
            </button>
          </article>
          <button
            class="outline"
            :disabled="directoryForm.mountPoints.length >= 100"
            @click="addMount"
          >
            添加挂载点
          </button>
          <button class="save" @click="saveDirectories">保存目录配置</button>
        </template>
        <template v-else-if="tab === 'artists'">
          <h3>自定义艺人头像</h3>
          <p class="admin-help">
            输入与歌曲资料一致的歌手名称，或从现有歌手中选择。上传的头像保存在服务器，专辑的艺人资料处会显示此头像。
          </p>
          <datalist id="artist-names">
            <option v-for="name in artistNames" :key="name" :value="name" />
          </datalist>
          <div class="form-grid">
            <label class="wide"
              >艺人名称<input
                v-model="artistName"
                list="artist-names"
                maxlength="160"
                placeholder="例如：周杰伦"
                @change="selectArtist"
            /></label>
          </div>
          <div class="cover-editor">
            <img
              :src="artistAvatar || '/cover-default.png'"
              alt="艺人头像预览"
              style="border-radius: 50%"
            />
            <div>
              <label class="admin-upload"
                >上传艺人头像<input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  @change="artistUpload" /></label
              ><button
                class="outline"
                :disabled="!artistName.trim()"
                @click="saveArtist(null)"
              >
                恢复默认头像
              </button>
            </div>
          </div>
          <div class="form-grid">
            <label class="wide"
              >艺人头像地址<input
                :value="artistAvatar.startsWith('data:') ? '' : artistAvatar"
                placeholder="HTTPS 图片地址（或使用上传图片）"
                @input="artistAvatar = $event.target.value"
            /></label>
          </div>
          <button class="save" :disabled="!artistName.trim()" @click="saveArtist()">
            保存艺人头像
          </button>
        </template>
        <template v-else>
          <div class="form-grid">
            <label class="wide"
              >{{ tab === "albums" ? "选择专辑" : "选择歌曲"
              }}<select
                v-if="tab === 'albums'"
                v-model="selectedAlbum"
                @change="selectResource"
              >
                <option v-for="a in data.albums" :value="a.id" :key="a.id">
                  {{ a.title }}（{{ a.count }} 首）
                </option></select
              ><select v-else v-model="selectedTrack" @change="selectResource">
                <option v-for="t in data.tracks" :value="t.id" :key="t.id">
                  {{ t.title }} · {{ t.album }}
                </option>
              </select></label
            >
          </div>
          <div class="cover-editor">
            <img :src="coverUrl || '/cover-default.png'" alt="封面预览" />
            <div>
              <label class="admin-upload"
                >上传封面<input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  @change="coverUpload" /></label
              ><button class="outline" @click="saveResource(null)">恢复默认封面</button>
              <p class="admin-help">专辑封面应用到整张专辑，歌曲单独上传的封面优先。</p>
            </div>
          </div>
          <div class="form-grid">
            <label class="wide"
              >封面图片地址<input
                :value="coverUrl.startsWith('data:') ? '' : coverUrl"
                placeholder="HTTPS 图片地址（或使用上传图片）"
                @input="coverUrl = $event.target.value" /></label
            ><label v-if="tab === 'tracks'" class="wide"
              >指定艺人<input
                v-model="artistValue"
                maxlength="300"
                placeholder="例如：潘玮柏 / G.E.M.邓紫棋 / 艾热 AIR"
            /></label
            ><template v-if="tab === 'albums'"
              ><label>发行日期<input v-model="releaseDate" type="date" /></label
              ><label class="wide"
                >专辑介绍<textarea
                  v-model="description"
                  rows="4"
                  maxlength="3000"
                /></label
            ></template>
          </div>
          <button class="save" @click="saveResource()">保存{{ tab === 'tracks' ? '封面与艺人资料' : '封面资料' }}</button
          ><button
            v-if="tab === 'albums'"
            class="outline batch-covers"
            @click="matchCovers"
          >
            自动匹配缺失的专辑封面
          </button>
        </template>
      </fieldset>
    </template>
  </section>
</template>
<style scoped>
.library-admin-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.admin-help {
  font-size: 12px;
  color: #8a837a;
  line-height: 1.8;
  margin: 12px 0 20px;
}
.library-admin-tabs {
  display: flex;
  gap: 8px;
  border-bottom: 1px solid #ded7cd;
  margin: 24px 0;
}
.library-admin-tabs button {
  padding: 12px 16px;
  color: #898075;
}
.library-admin-tabs .selected {
  color: #332d27;
  border-bottom: 2px solid #332d27;
}
.library-admin fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.home-switches {
  display: flex;
  gap: 18px;
  align-items: center;
  flex-wrap: wrap;
  margin: 0 0 28px;
  font-size: 13px;
}
.home-switches label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.home-switches input[type="number"] {
  width: 65px;
  padding: 6px;
}
.homepage-artist-editor {
  margin: 8px 0 30px;
  padding: 18px;
  border: 1px solid #e2ddd6;
  border-radius: 12px;
  background: #fff8;
}
.homepage-artist-editor h3 {
  margin-top: 0;
}
.homepage-artist-picker {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 18px;
  max-height: 230px;
  overflow: auto;
  margin-top: 16px;
  padding: 12px;
  border: 1px solid #e2ddd6;
  border-radius: 10px;
  background: #fff8;
}
.homepage-artist-picker label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 7px 4px;
  font-size: 13px;
}
.homepage-artist-picker label span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.homepage-artist-picker small {
  margin-left: auto;
  color: #92897c;
  white-space: nowrap;
}
.homepage-artist-preview {
  margin-top: 12px;
}
.homepage-artist-preview > img {
  width: 112px;
  height: 112px;
}
.banner-editor {
  border: 1px solid #e2ddd6;
  padding: 18px;
  border-radius: 12px;
  margin: 18px 0;
  background: #fff8;
}
.banner-preview {
  display: flex;
  gap: 20px;
  align-items: center;
}
.banner-preview img {
  width: 210px;
  height: 95px;
  object-fit: cover;
  border-radius: 8px;
}
.admin-upload {
  display: inline-flex;
  border-radius: 8px;
  padding: 10px 14px;
  background: #e9e3da;
  cursor: pointer;
  font-size: 13px;
}
.admin-upload input {
  display: none;
}
.editor-actions {
  display: flex;
  gap: 8px;
  margin-top: 16px;
}
.library-admin h3 {
  margin: 22px 0 12px;
  font-size: 17px;
}
.admin-inline {
  display: flex;
  gap: 16px;
  align-items: center;
  font-size: 13px;
}
.admin-inline select,
.admin-song-search {
  padding: 10px;
  border: 1px solid #d8d0c6;
  border-radius: 8px;
  background: #fff;
}
.ordered-selections {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.ordered-selections h4 {
  font-size: 13px;
  margin: 20px 0 10px;
}
.ordered-selections ol {
  padding: 0;
  list-style: none;
}
.ordered-selections li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 0;
  font-size: 12px;
}
.ordered-selections li span {
  flex: 1;
  min-width: 0;
}
.ordered-selections li button {
  border: 1px solid #ded7cd;
  border-radius: 4px;
  width: 24px;
  height: 24px;
}
.admin-song-search {
  width: 100%;
  margin-top: 16px;
}
.admin-song-picker {
  max-height: 340px;
  overflow: auto;
  margin-top: 12px;
}
.admin-song-picker > div {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 10px 4px;
  border-bottom: 1px solid #e9e4dd;
  font-size: 12px;
}
.admin-song-picker > div > span {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.admin-song-picker small {
  color: #92897c;
}
.admin-song-picker label {
  display: flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.cover-editor {
  display: flex;
  align-items: center;
  gap: 24px;
  margin-top: 24px;
}
.cover-editor > img {
  width: 150px;
  height: 150px;
  object-fit: cover;
  border-radius: 10px;
}
.cover-editor .outline {
  margin-left: 10px;
}
.batch-covers {
  margin-left: 14px;
}
@media (max-width: 650px) {
  .ordered-selections {
    grid-template-columns: 1fr;
  }
  .banner-preview {
    align-items: flex-start;
    flex-direction: column;
  }
  .cover-editor {
    gap: 14px;
  }
  .cover-editor > img {
    width: 100px;
    height: 100px;
  }
  .cover-editor .outline {
    margin: 8px 0;
  }
  .library-admin-heading {
    align-items: flex-start;
    flex-direction: column;
  }
  .batch-covers {
    margin: 12px 0;
  }
  .library-admin-tabs button {
    padding: 10px;
  }
  .home-switches {
    gap: 12px;
  }
  .homepage-artist-picker {
    grid-template-columns: 1fr;
  }
}
</style>
