<script setup lang="ts">
import { computed, ref, watch } from "vue";
import SkyIcon from "../../../../shared/ui/components/SkyIcon.vue";
const props = defineProps({
  appearance: Object,
  fonts: Array,
  pageFont: String,
  library: Boolean,
  admin: Boolean,
  track: Object,
  meting: Object,
  ui: Object,
  themes: { type: Array, default: () => [] },
  themeId: { type: String, default: "default" },
  themeAdjustableSettings: { type: Array, default: () => [] },
  themeSettings: { type: Object, default: () => ({}) },
  candidates: Array,
  busy: Boolean,
  status: String,
});
const emit = defineEmits([
  "close",
  "update:appearance",
  "update:pageFont",
  "reset",
  "cover",
  "lyrics",
  "font",
  "clear",
  "search",
  "match",
  "save-meting",
  "update:globalTheme",
  "update:miniPlayer",
  "update:visualizer",
  "update:themeId",
  "update:themeSettings",
  "update:status",
]);
const tab = ref("appearance"),
  albumCover = ref(true);
const query = ref(
  props.track
    ? `${props.track.artist === "未知歌手" ? "" : props.track.artist} ${
        props.track.title
      }`.trim()
    : ""
);
const lddcUrl = ref(props.meting?.lddcApiUrl || "https://api.cucor.cn/music/"),
  metingUrl = ref(props.meting?.metingApiUrl || ""),
  metingSource = ref(props.meting?.metingSource || "kugou");
const metingApiType = ref(props.meting?.metingApiType || "auto");
watch(
  () => props.meting,
  (value) => {
    if (!value) return;
    lddcUrl.value = value.lddcApiUrl || "https://api.cucor.cn/music/";
    metingUrl.value = value.metingApiUrl || "";
    metingSource.value = value.metingSource || "kugou";
    metingApiType.value = value.metingApiType || "auto";
  },
  { deep: true }
);
watch(() => props.admin, (value) => {
  if (props.library && !value && tab.value !== "appearance") tab.value = "appearance";
});
const sizeFields = computed(() => props.themeId === "apple-music" ? [
  ["fontSize", "当前歌词字号（px）", 12, 72, 1],
  ["otherFontSize", "其他歌词字号（px）", 12, 72, 1],
  ["immersiveFontSize", "全屏歌词字号（px）", 12, 120, 1],
] : [
  ["fullScreenPaddingPercent", "全屏上下留白（%）", 5, 40, 1],
  ["fontSize", "当前歌词字号（px）", 12, 72, 1],
  ["otherFontSize", "其他歌词字号（px）", 12, 72, 1],
  ["immersiveFontSize", "全屏当前歌词字号（px）", 12, 120, 1],
  ["immersiveOtherFontSize", "全屏其他歌词字号（px）", 12, 120, 1],
]);
const spacingFields = [
  ["letterSpacing", "字间距（px）", 0, 8, 0.5],
  ["lineSpacing", "句间距（px）", 0, 64, 2],
  ["translationSpacing", "译文间距（px）", 0, 24, 1],
  ["translationSizePercent", "译文字号（%）", 60, 100, 5],
  ["offset", "歌词提前（秒）", -30, 30, 0.1],
];
const weights = [
  [400, "常规"],
  [500, "中等"],
  [600, "半粗"],
  [800, "粗体"],
  [1000, "特粗"],
];
function change(key, value) {
  emit("update:appearance", { ...props.appearance, [key]: value });
}
function number(key, event, min, max) {
  const v = Number(event.target.value);
  if (Number.isFinite(v)) change(key, Math.max(min, Math.min(max, v)));
}
function upload(event, type) {
  const file = event.target.files[0];
  if (file) emit(type, file, albumCover.value);
  event.target.value = "";
}
function isUrl(value) {
  return /^https?:\/\//i.test(String(value || ""));
}
// 主题图片（如情书主题的人物图）：压缩后以 data URL 保存
function uploadThemeImage(event, key) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file || !/^image\/(png|jpe?g|webp)$/i.test(file.type)) return;
  if (file.size > 8 * 1024 * 1024) {
    emit("update:status", "图片请控制在 8 MB 以内");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = () => {
      const max = 1400;
      const ratio = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      canvas
        .getContext("2d")
        .drawImage(image, 0, 0, canvas.width, canvas.height);
      emit("update:themeSettings", {
        [key]: canvas.toDataURL("image/webp", 0.9),
      });
    };
    image.onerror = () => emit("update:status", "图片读取失败，请换一张试试");
    image.src = String(reader.result || "");
  };
  reader.readAsDataURL(file);
}
</script>
<template>
  <div class="settings-backdrop" @click.self="emit('close')">
    <section
      class="settings-panel"
      role="dialog"
      aria-modal="true"
      aria-label="播放器设置"
    >
      <header>
        <div>
          <small>PERSONALIZE</small>
          <h2>播放器设置</h2>
        </div>
        <button class="icon-button" aria-label="关闭设置" @click="emit('close')">
          <SkyIcon name="close" />
        </button>
      </header>
      <nav class="settings-tabs">
        <button :class="{ selected: tab === 'appearance' }" @click="tab = 'appearance'">
          歌词外观</button
        ><button
          v-if="!library || admin"
          :class="{ selected: tab === 'resources' }"
          @click="tab = 'resources'"
        >
          封面与歌词</button
        ><button
          v-if="library && admin"
          :class="{ selected: tab === 'source' }"
          @click="tab = 'source'"
        >
          音乐资料
        </button>
        <button :class="{ selected: tab === 'themes' }" @click="tab = 'themes'">
          主题
        </button>
      </nav>
      <div class="settings-body" :class="{ 'apple-music-settings': themeId === 'apple-music' }">
        <template v-if="tab === 'appearance'">
          <p class="help">普通歌词与沉浸模式共用，修改即时生效。</p>
          <label class="setting-row"
            >当前页歌词字体<select
              :value="pageFont"
              @change="emit('update:pageFont', $event.target.value)"
            >
              <option value="default">跟随默认</option>
              <option v-for="font in fonts" :key="font.id" :value="font.id">
                {{ font.name }}
              </option>
            </select></label
          >
          <label class="setting-row"
            >个人默认歌词字体<select
              :value="appearance.defaultFont"
              @change="change('defaultFont', $event.target.value)"
            >
              <option v-for="font in fonts" :key="font.id" :value="font.id">
                {{ font.name }}
              </option>
            </select></label
          >
          <label class="upload-button"
            ><SkyIcon name="upload" /> 导入字体<input
              type="file"
              accept=".ttf,.otf,.woff2"
              @change="upload($event, 'font')"
          /></label>
          <p class="help">
            默认使用 OPPO Sans。导入字体保存在此浏览器；当前页字体不更改默认值。
          </p>
          <label
            v-for="[key, label, min, max, step] in sizeFields"
            :key="key"
            class="setting-row"
            >{{ label
            }}<input
              type="number"
              :min="min"
              :max="max"
              :step="step"
              :value="appearance[key]"
              @change="number(key, $event, min, max)"
          /></label>
          <p class="help">
            当前歌词指正在播放的句子；其他歌词包含已经播放和尚未播放的句子。全屏字号只影响沉浸模式，退出后恢复上面的普通页字号。
          </p>
          <label
            v-for="[key, label] in [
              ['currentWeight', '当前句字重'],
              ['otherWeight', '其他句字重'],
            ]"
            :key="key"
            class="setting-row"
            >{{ label
            }}<select
              :value="appearance[key]"
              @change="change(key, Number($event.target.value))"
            >
              <option v-for="[value, text] in weights" :key="value" :value="value">
                {{ text }}
              </option>
            </select></label
          >
          <label
            v-if="themeId !== 'apple-music'"
            v-for="[key, label, min, max, step] in spacingFields"
            :key="key"
            class="setting-row"
            >{{ label
            }}<input
              type="number"
              :min="min"
              :max="max"
              :step="step"
              :value="appearance[key]"
              @change="number(key, $event, min, max)"
          /></label>
          <button class="secondary" @click="emit('reset')">恢复默认外观</button>
          <p class="help">
            个人设置自动保存在此浏览器，优先于网站默认值；恢复后重新跟随后台默认设置。正数偏移让歌词提前，负数让歌词延后。
          </p>
        </template>
        <template v-if="tab === 'resources'">
          <template v-if="track">
            <div class="editing-track">
              <strong>{{ track.title }}</strong
              ><span>{{ track.artist }} · {{ track.album }}</span>
            </div>
            <template v-if="!library || admin"><h3>自定义封面</h3>
            <label v-if="library && admin" class="check-row"
              ><input v-model="albumCover" type="checkbox" />应用到整张专辑</label
            >
            <label class="upload-button"
              ><SkyIcon name="upload" /> 上传封面<input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                :disabled="busy"
                @change="upload($event, 'cover')" /></label
            ><button
              class="text-button"
              :disabled="busy"
              @click="emit('clear', 'cover', albumCover)"
            >
              恢复默认封面
            </button>
            </template>
            <h3>自定义歌词</h3>
            <label class="upload-button"
              ><SkyIcon name="upload" /> 上传歌词<input
                type="file"
                accept=".lrc,.srt,.txt"
                :disabled="busy"
                @change="upload($event, 'lyrics')" /></label
            ><button
              class="text-button"
              :disabled="busy"
              @click="emit('clear', 'lyrics')"
            >
              恢复默认歌词
            </button>
            <p class="help">
              LRC / SRT 按时间轴同步，TXT 可手动阅读。手动上传优先于自动匹配。
            </p>
            <p class="help">
              {{
                library
                  ? "上传内容保存在个人音乐库，可跨设备使用。"
                  : "此卡片的自定义内容保存在当前浏览器。"
              }}
            </p>
            <template v-if="library && admin"
              ><h3>LDDC 歌词匹配</h3>
              <div class="match-search">
                <input
                  v-model="query"
                  aria-label="匹配歌曲关键词"
                  placeholder="歌名、歌手或歌曲 ID"
                  @keydown.enter="emit('search', query)"
                /><button
                  class="secondary"
                  :disabled="busy"
                  @click="emit('search', query)"
                >
                  搜索
                </button>
              </div>
              <p class="help">
                选择对应版本，为歌曲获取歌词和专辑封面。也可直接填写 QQ 音乐 songmid
                或网易云歌曲 ID。
              </p>
              <button
                v-for="candidate in candidates"
                :key="candidate.id"
                class="candidate"
                :disabled="busy"
                @click="emit('match', candidate.id)"
              >
                <img v-if="candidate.coverProxyUrl || candidate.coverUrl" :src="candidate.coverProxyUrl || candidate.coverUrl" alt="" /><span
                  ><strong>{{ candidate.title }}</strong
                  ><small>{{ candidate.artist }} · {{ candidate.album }}</small></span
                ><SkyIcon name="check" />
              </button>
            </template>
          </template>
          <p v-else class="help">先选择一首歌，再设置它的封面与歌词。</p>
        </template>
        <template v-if="tab === 'source' && library && admin">
          <h3>LDDC 歌词与 Meting 封面接口</h3>
          <p class="help">
            歌词走 LDDC 接口（默认获取罗马音、译文、原文三种），专辑封面走 Meting 接口；切换音源平台会同时切换歌词与封面的获取平台。
          </p>
          <label class="stack-label"
            >LDDC 歌词 API 地址<input
              v-model="lddcUrl"
              type="url"
              placeholder="https://api.cucor.cn/music/" /></label
          ><label class="stack-label"
            >Meting 封面 API 地址<input
              v-model="metingUrl"
              type="url"
              placeholder="https://api.qijieya.cn/meting/" /></label
          ><label class="setting-row"
            >接口格式<select v-model="metingApiType">
              <option value="auto">自动识别</option>
              <option value="standard">search / lyric</option>
              <option value="single">single / lrc（Moeyao）</option>
            </select></label
          ><label class="setting-row"
            >音源<select v-model="metingSource">
              <option value="tencent">QQ 音乐</option>
              <option value="kugou">酷狗音乐</option>
              <option value="netease">网易云音乐</option>
              <option value="lrclib">LRCLIB</option>
            </select></label
          ><button
            class="primary"
            :disabled="busy"
            @click="
              emit('save-meting', {
                lddcApiUrl: lddcUrl,
                metingApiUrl: metingUrl,
                metingSource,
                metingApiType,
                lyricLangs: ['roma', 'orig', 'ts'],
              })
            "
          >
            保存接口设置
          </button>
        </template>
        <template v-if="tab === 'themes'">
          <section v-if="ui" class="player-ui-settings">
            <h3>播放器外观</h3>
            <label class="setting-row">全局主题
              <select :value="ui.activeTheme.id" @change="emit('update:globalTheme', $event.target.value)">
                <option v-for="item in ui.themes" :key="item.id" :value="item.id">{{ item.title }}</option>
              </select>
            </label>
            <template v-if="themeId === 'default'">
              <label class="setting-row">迷你播放器
                <select :value="ui.mini?.id" @change="emit('update:miniPlayer', $event.target.value)">
                  <option v-for="item in ui.miniPlayers" :key="item.id" :value="item.id">{{ item.title }}</option>
                </select>
              </label>
              <label v-if="ui.visualizers.length > 1" class="setting-row">可视化渲染器
                <select :value="ui.visualizer.id" @change="emit('update:visualizer', $event.target.value)">
                  <option v-for="item in ui.visualizers" :key="item.id" :value="item.id">{{ item.title }}</option>
                </select>
              </label>
            </template>
          </section>
          <h3>歌词页主题</h3>
          <p class="help">
            主题只改变歌词页的背景、封面布局和歌词视觉，不会修改你的音乐资料。
          </p>
          <div class="theme-choice-grid">
            <button
              v-for="theme in themes"
              :key="theme.id"
              class="theme-choice"
              :class="{ selected: theme.id === themeId }"
              @click="emit('update:themeId', theme.id)"
            >
              <span class="theme-choice-preview" :class="`preview-${theme.id}`">
                <i></i><b></b><em></em>
              </span>
              <span class="theme-choice-copy">
                <strong>{{ theme.name }}</strong>
                <small>{{ theme.description }}</small>
              </span>
              <SkyIcon v-if="theme.id === themeId" name="check" />
            </button>
          </div>

          <!-- 当前主题的可调设置面板 -->
          <template v-if="themeAdjustableSettings.length > 0">
            <h3>主题设置</h3>
            <p class="help">根据当前选中的主题调整外观。</p>

            <!-- 滑块类型 -->
            <template v-for="setting in themeAdjustableSettings" :key="`${setting.key}-slider`">
              <template v-if="setting.type === 'slider'">
                <label class="setting-row">
                  {{ setting.label }}
                  <input
                    type="range"
                    :min="setting.min"
                    :max="setting.max"
                    :step="setting.step"
                    :value="themeSettings[setting.key] ?? setting.default"
                    @input="emit('update:themeSettings', { [setting.key]: Number($event.target.value) })"
                  />
                </label>
                <p v-if="setting.help" class="help">{{ setting.help }}</p>
              </template>
            </template>

            <!-- 图片类型：上传或粘贴地址 -->
            <template v-for="setting in themeAdjustableSettings" :key="`${setting.key}-image`">
              <template v-if="setting.type === 'image'">
                <div class="setting-block">
                  <span class="setting-label">{{ setting.label }}</span>
                  <div class="image-setting">
                    <img
                      v-if="themeSettings[setting.key]"
                      :src="themeSettings[setting.key]"
                      alt=""
                      class="image-setting-preview"
                    />
                    <div class="image-setting-actions">
                      <label class="upload-button">
                        <SkyIcon name="upload" /> 上传图片
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          @change="uploadThemeImage($event, setting.key)"
                        />
                      </label>
                      <button
                        v-if="themeSettings[setting.key]"
                        class="text-button"
                        @click="emit('update:themeSettings', { [setting.key]: '' })"
                      >
                        恢复默认图片
                      </button>
                    </div>
                    <input
                      class="image-setting-url"
                      type="url"
                      placeholder="或粘贴图片链接 https://…"
                      :value="isUrl(themeSettings[setting.key]) ? themeSettings[setting.key] : ''"
                      @change="
                        emit('update:themeSettings', { [setting.key]: $event.target.value.trim() })
                      "
                    />
                  </div>
                  <p v-if="setting.help" class="help">{{ setting.help }}</p>
                </div>
              </template>
            </template>

            <!-- 颜色类型 -->
            <template v-for="setting in themeAdjustableSettings" :key="`${setting.key}-color`">
              <template v-if="setting.type === 'color'">
                <label class="setting-row">
                  {{ setting.label }}
                  <input
                    type="color"
                    :value="themeSettings[setting.key] ?? setting.default"
                    @input="emit('update:themeSettings', { [setting.key]: $event.target.value })"
                  />
                </label>
                <p v-if="setting.help" class="help">{{ setting.help }}</p>
              </template>
            </template>

            <!-- 单选框类型 -->
            <template v-for="setting in themeAdjustableSettings" :key="`${setting.key}-radio`">
              <template v-if="setting.type === 'radio'">
                <fieldset class="settings-fieldset">
                  <legend class="setting-label">{{ setting.label }}</legend>
                  <div class="radio-group">
                    <label
                      v-for="option in setting.options"
                      :key="option.value"
                      class="radio-option"
                    >
                      <input
                        type="radio"
                        :checked="(themeSettings[setting.key] ?? setting.default) === option.value"
                        @change="emit('update:themeSettings', { [setting.key]: option.value })"
                      />
                      <span>
                        <strong>{{ option.label }}</strong>
                        <small v-if="option.description">{{ option.description }}</small>
                      </span>
                    </label>
                  </div>
                </fieldset>
              </template>
            </template>

            <!-- 复选框类型 -->
            <template v-for="setting in themeAdjustableSettings" :key="`${setting.key}-checkbox`">
              <template v-if="setting.type === 'boolean'">
                <label class="check-row">
                  <input
                    type="checkbox"
                    :checked="themeSettings[setting.key] ?? setting.default"
                    @change="emit('update:themeSettings', { [setting.key]: $event.target.checked })"
                  />
                  {{ setting.label }}
                </label>
                <p v-if="setting.help" class="help">{{ setting.help }}</p>
              </template>
            </template>
          </template>
        </template>
      </div>
      <footer class="settings-status" role="status">
        {{ busy ? "正在处理…" : status || "你的音乐，按你的方式呈现。" }}
      </footer>
    </section>
  </div>
</template>
