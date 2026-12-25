<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, reactive, ref } from "vue";
import CommunityAdmin from "./components/CommunityAdmin.vue";
import TrackAdmin from "./components/TrackAdmin.vue";
import ListAdmin from "./components/ListAdmin.vue";
import LibraryAdmin from "./components/LibraryAdmin.vue";
import PointTrackAdmin from "./components/PointTrackAdmin.vue";
import SystemSettings from "./components/SystemSettings.vue";
import PluginAdmin from "./components/PluginAdmin.vue";
import { coreThemeRegistry } from "../player/theme-registry.ts";

const state = ref("loading");
const sections = [
  ["overview","概览","控制台"],
  ["users","用户管理","社区"], ["comments","评论管理"], ["articles","文章管理"],
  ["tracks","歌曲管理","音乐库"], ["lyrics","歌词管理"], ["playlists","歌单编辑"], ["point-tracks","点歌歌曲"],
  ["daily-playlists","日推歌单","发现"], ["daily","日推排期"], ["banners","轮播图编辑"], ["rankings","排行榜"], ["library-settings","主页编排"],
  ["settings","运行配置","系统"], ["system-settings","存储与默认设置"], ["plugins","插件与恢复"], ["logs","服务日志"],
] as const;
function currentSection() {
  return sections.find(([key]) => location.hash === "#" + key) || sections[0];
}
const section = ref(currentSection());
const page = computed(() => section.value[0]);
function navigate() {
  section.value = currentSection();
  error.value = notice.value = "";
  window.scrollTo(0,0);
  if (page.value === "logs" && state.value === "dashboard") loadLogs().catch(e => error.value = e.message);
}
function locationHash(event:Event) {
  location.hash = (event.target as HTMLSelectElement).value;
}
onMounted(() => window.addEventListener("hashchange",navigate));
onBeforeUnmount(() => window.removeEventListener("hashchange",navigate));
const password = ref("");
const setupPassword = ref("");
const setupPasswordConfirm = ref("");
const error = ref("");
const notice = ref("");
const busy = ref(false);
const stats = reactive({ tracks: 0, readyTracks: 0, mediaFiles: 0, mediaBytes: 0 });
const form = reactive({
  bilibiliCookie: "",
  clearBilibiliCookie: false,
  dailyCleanupTime: "04:30",
  cacheTtlHours: 168,
  maxSourceMb: 200,
  unknownClient: "player",
  pluginApiKey: "",
  adminEntryKey: "",
  clearAdminEntryKey: false,
  adminEntryKeyConfigured: false,
  adminEntryKeyMasked: "",
  defaultUiTarget: "core:library",
  currentAdminPassword: "",
  newAdminPassword: "",
  adminPasswordConfigured: false,
  logRetentionDays: 14,
  bilibiliCookieConfigured: false,
  bilibiliCookieMasked: "",
  pluginApiKeyConfigured: false,
  pluginApiKeyMasked: "",
});
const logs = ref([]);
const installedPlugins = ref([]);
const availableUiTargets = computed(() => [
  "core:library",
  "core:player",
  ...installedPlugins.value.filter((plugin) => plugin.types.includes("astrbot-service")).map((plugin) => `astrbot:${plugin.id}`),
  ...installedPlugins.value.filter((plugin) => plugin.types.includes("theme")).map((plugin) => `plugin:${plugin.id}`),
]);
const logTotal = ref(0);
const logLevel = ref("");
const logSearch = ref("");

async function adminFetch(url:string, options:RequestInit = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: { "X-Admin-Request": "1", ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `请求失败 (${response.status})`);
  return data;
}

function setDashboard(data) {
  Object.assign(form, data.config || {});
  form.bilibiliCookie = "";
  form.pluginApiKey = "";
  form.adminEntryKey = "";
  form.clearAdminEntryKey = false;
  form.currentAdminPassword = "";
  form.newAdminPassword = "";
  form.clearBilibiliCookie = false;
  Object.assign(stats, data.stats || {});
}

async function bootstrap() {
  try {
    const session = await adminFetch("/internal/admin/session");
    if (session.authenticated) {
      state.value = "dashboard";
      await Promise.all([loadConfig(), loadLogs()]);
    } else if (session.setupRequired) {
      state.value = "setup";
    } else if (session.entryGranted) {
      state.value = session.passwordConfigured === false ? "unconfigured" : "login";
    }
  } catch {
    state.value = "hidden";
  }
}

async function setupAdmin() {
  error.value = "";
  if (setupPassword.value !== setupPasswordConfirm.value) {
    error.value = "两次输入的管理员密码不一致";
    return;
  }
  busy.value = true;
  try {
    await adminFetch("/internal/admin/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: setupPassword.value }),
    });
    password.value = setupPassword.value;
    setupPassword.value = "";
    setupPasswordConfirm.value = "";
    state.value = "login";
  } catch (reason) {
    error.value = reason.message;
  } finally {
    busy.value = false;
  }
}

async function login() {
  busy.value = true;
  error.value = "";
  try {
    await adminFetch("/internal/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: password.value }),
    });
    password.value = "";
    state.value = "dashboard";
    await Promise.all([loadConfig(), loadLogs()]);
  } catch (reason) {
    error.value = reason.message;
  } finally {
    busy.value = false;
  }
}

async function logout() {
  await adminFetch("/internal/admin/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  state.value = "hidden";
}

async function loadConfig() {
  const [config, pluginData] = await Promise.all([
    adminFetch("/internal/admin/config"),
    adminFetch("/internal/admin/plugins").catch(() => ({ plugins: [] })),
  ]);
  setDashboard(config);
  installedPlugins.value = (pluginData.plugins || []).filter((plugin) => plugin.active);
}

async function saveConfig() {
  busy.value = true;
  error.value = "";
  notice.value = "";
  try {
    setDashboard(
      await adminFetch("/internal/admin/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      })
    );
    notice.value = "配置已保存并立即生效";
  } catch (reason) {
    error.value = reason.message;
  } finally {
    busy.value = false;
  }
}

async function loadLogs() {
  const params = new URLSearchParams({
    limit: "150",
    level: logLevel.value,
    search: logSearch.value,
  });
  const data = await adminFetch(`/internal/admin/logs?${params}`);
  logs.value = data.items;
  logTotal.value = data.total;
}

async function cleanup() {
  if (!confirm("确定立即清理全部缓存音频和临时文件吗？")) return;
  busy.value = true;
  try {
    const data = await adminFetch("/internal/admin/cleanup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    Object.assign(stats, data.stats || {});
    notice.value = `清理完成，删除 ${data.result.deleted} 个文件`;
    await loadLogs();
  } catch (reason) {
    error.value = reason.message;
  } finally {
    busy.value = false;
  }
}

function formatBytes(value) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 ** 2).toFixed(1)} MB`;
}

function formatTime(value) {
  return new Date(value).toLocaleString();
}

onMounted(bootstrap);
</script>

<template>
  <main v-if="state === 'loading'" class="admin-center">正在验证入口…</main>
  <main v-else-if="state === 'hidden'" class="admin-center">
    <span>404 · Not Found</span>
  </main>
  <main v-else-if="state === 'setup'" class="admin-center admin-bg">
    <section class="login-card">
      <h1>CucatMusic</h1>
      <p>首次启动，请创建管理员密码。之后的运行配置统一在管理端保存。</p>
      <form @submit.prevent="setupAdmin">
        <input v-model="setupPassword" type="password" autocomplete="new-password" minlength="12" required placeholder="创建管理员密码，至少 12 位" />
        <input v-model="setupPasswordConfirm" type="password" autocomplete="new-password" minlength="12" required placeholder="再次输入管理员密码" />
        <span v-if="error" class="form-error">{{ error }}</span>
        <button :disabled="busy || setupPassword.length < 12 || !setupPasswordConfirm">{{ busy ? "正在创建…" : "创建管理员账户" }}</button>
      </form>
    </section>
  </main>
  <main v-else-if="state === 'login'" class="admin-center admin-bg">
    <form class="login-card" @submit.prevent="login">
      <span class="admin-kicker">PRIVATE CONSOLE</span>
      <h1>CucatMusic</h1>
      <p>输入管理员密码继续。</p>
      <input
        v-model="password"
        type="password"
        autocomplete="current-password"
        placeholder="管理员密码"
        autofocus
      />
      <span v-if="error" class="form-error">{{ error }}</span>
      <button :disabled="busy || !password">{{ busy ? "验证中…" : "进入后台" }}</button>
    </form>
  </main>

  <main v-else class="admin-page">
    <aside>
      <div>
        <span class="admin-kicker">CUCAT MUSIC · CORE</span>
        <h1>后台控制台</h1>
      </div>
      <nav aria-label="后台导航">
        <template v-for="[key,label,group] in sections" :key="key">
          <small v-if="group">{{ group }}</small>
          <a :href="'#'+key" :aria-current="page === key ? 'page' : undefined">{{ label }}</a>
        </template>
      </nav>
      <select aria-label="切换管理页面" :value="page" @change="locationHash">
        <option v-for="[key,label] in sections" :value="key" :key="key">{{ label }}</option>
      </select>
      <button class="ghost" @click="logout">退出登录</button>
    </aside>
    <section class="admin-content">
      <header>
        <div>
          <span class="admin-kicker">CUCAT MUSIC / {{ page.toUpperCase() }}</span>
          <h2>{{ page === "overview" ? "服务概览" : section[1] }}</h2>
        </div>
        <button v-if="page === 'overview'" class="outline" :disabled="busy" @click="cleanup">立即清理缓存</button>
      </header>
      <p v-if="notice" class="notice">{{ notice }}</p>
      <p v-if="error" class="form-error banner">{{ error }}</p>
      <div v-if="page === 'overview'" class="stats-grid">
        <article>
          <span>曲目元数据</span><strong>{{ stats.tracks }}</strong>
        </article>
        <article>
          <span>已缓存曲目</span><strong>{{ stats.readyTracks }}</strong>
        </article>
        <article>
          <span>媒体文件</span><strong>{{ stats.mediaFiles }}</strong>
        </article>
        <article>
          <span>缓存占用</span><strong>{{ formatBytes(stats.mediaBytes) }}</strong>
        </article>
      </div>

      <form v-if="page === 'settings'" class="settings-card" @submit.prevent="saveConfig">
        <div class="form-grid">
          <label class="wide"
            ><span>Bilibili Cookie</span
            ><textarea
              v-model="form.bilibiliCookie"
              rows="4"
              :placeholder="
                form.bilibiliCookieConfigured
                  ? `已配置：${form.bilibiliCookieMasked}（留空保持不变）`
                  : 'SESSDATA=...; bili_jct=...'
              "
              autocomplete="off"
            ></textarea
            ><small
              >使用 AES-256-GCM 加密保存，只在服务端请求 B站 CDN 时使用。</small
            ></label
          >
          <label v-if="form.bilibiliCookieConfigured" class="check wide"
            ><input v-model="form.clearBilibiliCookie" type="checkbox" /> 删除当前 B站
            Cookie</label
          >
          <label
            ><span>每日清理时间</span><input v-model="form.dailyCleanupTime" type="time"
          /></label>
          <label
            ><span>元数据保留（小时）</span
            ><input v-model.number="form.cacheTtlHours" type="number" min="1" max="8760"
          /></label>
          <label
            ><span>单个源文件上限（MB）</span
            ><input v-model.number="form.maxSourceMb" type="number" min="10" max="2048"
          /></label>
          <label
            ><span>日志保留（天）</span
            ><input
              v-model.number="form.logRetentionDays"
              type="number"
              min="1"
              max="365"
          /></label>
          <label
            ><span>未知客户端跳转</span
            ><select v-model="form.unknownClient">
              <option value="player">网页播放器</option>
              <option value="official">官方平台</option>
            </select></label
          >
          <label
            ><span>插件 API Key</span
            ><input
              v-model="form.pluginApiKey"
              type="password"
              :placeholder="
                form.pluginApiKeyConfigured
                  ? `已配置：${form.pluginApiKeyMasked}（留空保持不变）`
                  : '至少 16 个字符'
              "
              autocomplete="new-password"
          /></label>
          <label
            ><span>后台 URL 入口密钥</span
            ><input
              v-model="form.adminEntryKey"
              type="password"
              autocomplete="new-password"
              :placeholder="form.adminEntryKeyConfigured ? `已配置：${form.adminEntryKeyMasked}（留空保持不变）` : '至少 16 个字符'"
            /><small>开发模式始终允许直接访问。生产环境配置入口密钥后，首次访问需使用 /manage?key=…。</small></label
          >
          <label
            ><span>默认访问界面</span
            ><select v-model="form.defaultUiTarget">
              <option v-if="!availableUiTargets.includes(form.defaultUiTarget)" :value="form.defaultUiTarget" disabled>
                不可用目标 · {{ form.defaultUiTarget }}
              </option>
              <option value="core:library">Core 曲库</option>
              <option value="core:player">Core 播放器</option>
              <option
                v-for="plugin in installedPlugins.filter((item) => item.types.includes('astrbot-service'))"
                :key="`astrbot:${plugin.id}`"
                :value="`astrbot:${plugin.id}`"
              >AstrBot · {{ plugin.name }} ({{ plugin.id }})</option>
              <option
                v-for="plugin in installedPlugins.filter((item) => item.types.includes('theme'))"
                :key="`plugin:${plugin.id}`"
                :value="`plugin:${plugin.id}`"
              >主题插件 · {{ plugin.name }} ({{ plugin.id }})</option>
            </select><small>插件目标按 ID 保存。服务插件和外部主题运行时接入完成前，Core 会回退到内置播放器。</small></label
          >
          <label
            ><span>管理员账号</span
            ><input value="Core 管理员" readonly /><small>管理员会话只进入此 Core 后台，不与普通用户中心共用。</small></label
          >
          <label
            ><span>当前管理员密码</span
            ><input v-model="form.currentAdminPassword" type="password" autocomplete="current-password" placeholder="修改密码时填写" /></label
          >
          <label
            ><span>设置新管理员密码</span
            ><input v-model="form.newAdminPassword" type="password" autocomplete="new-password" minlength="12" placeholder="至少 12 个字符，留空不修改" /></label
          >
        </div>
        <button class="save" :disabled="busy">
          {{ busy ? "保存中…" : "保存并应用" }}
        </button>
      </form>

      <CommunityAdmin v-if="page === 'users' || page === 'articles' || page === 'comments'" :key="page" :kind="page" :request="adminFetch" />
      <TrackAdmin v-if="page === 'tracks' || page === 'lyrics'" :key="page" :lyrics="page === 'lyrics'" :request="adminFetch" />
      <ListAdmin v-if="page === 'playlists' || page === 'daily-playlists' || page === 'daily' || page === 'rankings'" :kind="page" :key="page" :request="adminFetch" />
      <SystemSettings v-if="page === 'system-settings'" :request="adminFetch" :themes="coreThemeRegistry.themes" />
      <LibraryAdmin v-if="page === 'library-settings' || page === 'banners'" :key="page" :banners-only="page === 'banners'" :request="adminFetch" />
      <PointTrackAdmin v-if="page === 'point-tracks'" :request="adminFetch" />
      <PluginAdmin v-if="page === 'plugins'" :request="adminFetch" />
      <section v-if="page === 'logs'" id="logs" class="logs-card">
        <div class="logs-head">
          <div>
            <span class="admin-kicker">ACTIVITY</span>
            <h2>
              服务日志 <small>{{ logTotal }}</small>
            </h2>
          </div>
          <div class="log-filter">
            <select v-model="logLevel">
              <option value="">全部级别</option>
              <option value="info">INFO</option>
              <option value="warn">WARN</option>
              <option value="error">ERROR</option></select
            ><input
              v-model="logSearch"
              placeholder="搜索日志"
              @keyup.enter="loadLogs"
            /><button class="outline" @click="loadLogs">查询</button>
          </div>
        </div>
        <div class="log-list">
          <article v-for="log in logs" :key="log.id" :class="`level-${log.level}`">
            <time>{{ formatTime(log.created_at) }}</time
            ><b>{{ log.level }}</b
            ><span>{{ log.message }}</span
            ><code v-if="Object.keys(log.context || {}).length">{{
              JSON.stringify(log.context)
            }}</code>
          </article>
          <p v-if="!logs.length" class="empty-log">暂无日志</p>
        </div>
      </section>
    </section>
  </main>
</template>
