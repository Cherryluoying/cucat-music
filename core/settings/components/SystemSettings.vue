<script setup lang="ts">
import { onMounted, ref } from "vue";
import { appearanceDefaults, appearanceFields } from "../../../shared/appearance.ts";
const props = defineProps({ request: Function, themes: { type: Array, default: () => [{ id: "default", name: "默认" }] } });
const deployment = ref(null),
  appearance = ref(null),
  meting = ref(null),
  busy = ref(false),
  status = ref(""),
  error = ref("");
const endpoint = "/internal/admin/library";
const secrets = {
  libraryEntryKey: "隐藏曲库入口密钥",
  openlistToken: "OpenList 令牌",
  openlistPassword: "OpenList 目录密码",
  webdavPassword: "WebDAV 密码",
  ftpPassword: "FTP 密码",
};
const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
function setDeployment(value) {
  deployment.value = {
    ...value,
    currentDataDir: value.dataDir,
    dataDir: value.pendingDataDir || value.dataDir,
  };
}
async function run(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  status.value = "";
  try {
    await fn();
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
async function load() {
  await run(async () => {
    const [connection, defaults, source] = await Promise.all(
      ["deployment", "appearance", "meting"].map((key) =>
        props.request(`${endpoint}/${key}`)
      )
    );
    setDeployment(connection);
    appearance.value = defaults;
    meting.value = source;
  });
}
function saveDeployment() {
  run(async () => {
    setDeployment(
      await props.request(`${endpoint}/deployment`, json("PUT", deployment.value))
    );
    status.value =
      "连接与运行配置已保存。数据目录和代理信任的修改在重启 Node 后生效，其余配置已生效。";
  });
}
function saveAppearance() {
  run(async () => {
    appearance.value = await props.request(
      `${endpoint}/appearance`,
      json("PUT", appearance.value)
    );
    status.value = "网站默认歌词设置已保存，重新打开播放器生效；用户自定义项目保持优先。";
  });
}
function saveMeting() {
  run(async () => {
    meting.value = await props.request(`${endpoint}/meting`, json("PUT", meting.value));
    status.value = "Meting 默认接口已保存，已匹配歌曲继续使用原有结果。";
  });
}
function testStorage() {
  run(async () => {
    const result = await props.request(`${endpoint}/test-storage`, json("POST", {}));
    status.value = `连接成功：根目录共 ${result.count} 项（使用已保存配置）。`;
  });
}
onMounted(load);
</script>
<template>
  <section id="system-settings" class="settings-card system-settings">
    <div class="system-heading">
      <div>
        <span class="admin-kicker">STORAGE & DEFAULTS</span>
        <h2>存储与网站默认设置</h2>
      </div>
      <button class="outline" :disabled="busy" @click="load">重新加载系统设置</button>
    </div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="status" class="notice" role="status">{{ status }}</p>
    <p v-if="!deployment" class="admin-help">
      {{ busy ? "正在加载设置…" : "请重新加载系统设置。" }}
    </p>
    <fieldset v-if="deployment" :disabled="busy">
      <form @submit.prevent="saveDeployment">
        <h3>音乐库存储</h3>
        <div class="form-grid">
          <label class="wide"
            >存储类型<select v-model="deployment.storageType">
              <option value="openlist">OpenList 云盘</option>
              <option value="local">本地目录 / NAS 本机目录</option>
              <option value="smb">SMB（系统挂载目录）</option>
              <option value="nfs">NFS（系统挂载目录）</option>
              <option value="webdav">WebDAV（直接连接）</option>
              <option value="ftp">FTP / FTPS（直接连接）</option>
            </select></label
          >
        </div>
        <template v-if="deployment.storageType === 'openlist'">
          <div class="form-grid">
            <label
              >OpenList 公开地址<input
                v-model="deployment.openlistUrl"
                placeholder="https://files.example.com" /></label
            ><label
              >OpenList 服务端 API 地址<input
                v-model="deployment.openlistApiUrl"
                placeholder="留空使用公开地址，例如 http://127.0.0.1:5244" /></label
            ><label
              >OpenList 音乐根目录<input
                v-model="deployment.openlistRoot"
                placeholder="/"
            /></label>
          </div>
          <p class="admin-help">
            音频仍通过 OpenList 实时直链跳转到云盘；本机 API 地址和令牌只在服务器使用。
          </p>
        </template>
        <template v-else-if="['local', 'smb', 'nfs'].includes(deployment.storageType)">
          <div class="form-grid">
            <label class="wide"
              >音乐目录绝对路径<input
                v-model="deployment.localRoot"
                placeholder="/mnt/nas/music 或 D:\Music"
            /></label>
          </div>
          <p v-if="deployment.storageType === 'local'" class="admin-help">
            网关部署在 NAS 上时，直接填写音乐文件夹路径。Docker
            部署时填写映射到容器内的路径。
          </p>
          <p v-else class="admin-help">
            先在网关所在系统挂载 NAS 的
            {{ deployment.storageType.toUpperCase() }} 共享，再填写挂载后的目录，例如
            /mnt/nas/music。服务器虚拟机与 NAS
            虚拟机分离时，在服务器虚拟机上挂载。此处不执行系统挂载，也不保存操作系统的挂载密码。
          </p>
          <p class="admin-help">
            子文件夹按专辑整理，根目录音频作为单曲；本地和 NAS
            文件通过网关流式播放，支持进度拖动，不转码、不落盘缓存。
          </p>
        </template>
        <div v-else-if="deployment.storageType === 'webdav'" class="form-grid">
          <label class="wide"
            >WebDAV 音乐目录地址<input
              v-model="deployment.webdavUrl"
              placeholder="http://192.168.1.10:5005/music" /></label
          ><label
            >WebDAV 用户名<input v-model="deployment.webdavUser" autocomplete="off"
          /></label>
        </div>
        <template v-else-if="deployment.storageType === 'ftp'"
          ><div class="form-grid">
            <label
              >FTP 主机<input
                v-model="deployment.ftpHost"
                placeholder="192.168.1.10" /></label
            ><label
              >FTP 端口<input
                v-model.number="deployment.ftpPort"
                type="number"
                min="1"
                max="65535" /></label
            ><label
              >FTP 用户名<input v-model="deployment.ftpUser" autocomplete="off" /></label
            ><label
              >FTP 音乐根目录<input
                v-model="deployment.ftpRoot"
                placeholder="/music" /></label
            ><label
              >FTP 加密<select v-model="deployment.ftpSecure">
                <option :value="false">FTP（不加密）</option>
                <option :value="true">显式 FTPS</option>
                <option value="implicit">隐式 FTPS</option>
              </select></label
            >
          </div>
          <p class="admin-help">
            使用被动模式；NAS 需开放被动数据端口。FTPS 使用系统信任的证书。
          </p></template
        >
        <div class="form-grid">
          <template v-for="(label, key) in secrets" :key="key"
            ><label
              v-if="
                key === 'libraryEntryKey' ||
                (key.startsWith('openlist') && deployment.storageType === 'openlist') ||
                (key.startsWith('webdav') && deployment.storageType === 'webdav') ||
                (key.startsWith('ftp') && deployment.storageType === 'ftp')
              "
              >{{ label
              }}<input
                v-model="deployment[key]"
                type="password"
                autocomplete="new-password"
                :placeholder="
                  deployment[key + 'Configured'] ? '已配置，留空保持不变' : '尚未配置'
                "
              /><span v-if="deployment[key + 'Configured']" class="system-clear"
                ><input
                  v-model="deployment['clear_' + key]"
                  type="checkbox"
                />清除已保存的{{ label }}</span
              ></label
            ></template
          >
        </div>
        <h3>运行路径与代理</h3>
        <div class="form-grid">
          <label
            >FFmpeg 程序<input
              v-model="deployment.ffmpegPath"
              placeholder="ffmpeg 或 /usr/bin/ffmpeg" /></label
          ><label
            >数据目录（重启后迁移）<input
              v-model="deployment.dataDir"
              placeholder="服务器上的绝对路径" /></label
          ><label class="check wide"
            ><input
              v-model="deployment.trustProxy"
              type="checkbox"
            />信任反向代理（重启生效）</label
          >
        </div>
        <p class="admin-help">
          数据目录包含
          SQLite、封面、歌单及媒体缓存。新目录须尚不存在；下次启动复制原目录并切换，原目录保留。数据库位置记录在项目
          gateway-state/location.json 中；Docker 中须持久化
          gateway-state 并映射新目录。
        </p>
        <p v-if="deployment.pendingDataDir" class="notice">
          当前目录：{{ deployment.currentDataDir }}；待重启迁移到：{{
            deployment.pendingDataDir
          }}。将输入框改回当前目录可取消迁移。
        </p>
        <p v-if="deployment.dataMigrationError" class="form-error">
          {{ deployment.dataMigrationError }}
        </p>
        <div class="system-actions">
          <button class="save">保存连接与运行配置</button
          ><button class="outline" type="button" @click="testStorage">
            测试已保存的存储连接
          </button>
        </div>
      </form>
      <form v-if="appearance" class="system-subsection" @submit.prevent="saveAppearance">
        <h3>网站默认歌词外观</h3>
        <p class="admin-help">
          普通歌词与沉浸式歌词共用。OPPO Sans
          为网站默认字体；这里只调整用户尚未自定义的项目，已保存的用户偏好不被覆盖。用户点击“恢复默认外观”后会重新跟随这里的设置。
        </p>
        <div class="form-grid">
          <label v-for="[key, label, min, max, step] in appearanceFields" :key="key"
            >{{ label
            }}<input
              v-model.number="appearance[key]"
              type="number"
              :min="min"
              :max="max"
              :step="step"
              required
          /></label>
          <label class="wide"
            >歌词页默认主题<select v-model="appearance.themeId">
              <option v-for="theme in props.themes" :key="theme.id" :value="theme.id">
                {{ theme.name }}
              </option>
            </select>
            <small>用户未单独选择主题时使用此默认值。</small>
          </label>
        </div>
        <div class="system-actions">
          <button class="save">保存默认歌词设置</button
          ><button
            class="outline"
            type="button"
            @click="appearance = { ...appearanceDefaults }"
          >
            填入初始默认值
          </button>
        </div>
      </form>
      <form v-if="meting" class="system-subsection" @submit.prevent="saveMeting">
        <h3>Meting 默认接口</h3>
        <div class="form-grid">
          <label class="wide"
            >Meting API 地址<input
              v-model="meting.metingApiUrl"
              type="url"
              required /></label
          ><label
            >默认音源<select v-model="meting.metingSource">
              <option value="kugou">酷狗音乐</option>
              <option value="netease">网易云音乐</option>
              <option value="tencent">QQ 音乐</option>
              <option value="kuwo">酷我音乐</option>
            </select></label
          ><label
            >接口格式<select v-model="meting.metingApiType">
              <option value="auto">自动识别</option>
              <option value="standard">search / lyric</option>
              <option value="single">single / lrc</option>
            </select></label
          >
        </div>
        <div class="system-actions">
          <button class="save">保存 Meting 默认接口</button>
        </div>
      </form>
    </fieldset>
  </section>
</template>
<style scoped>
.system-settings fieldset {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
.system-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.system-settings h3 {
  font-size: 17px;
  margin: 24px 0 16px;
}
.admin-help {
  color: #8a837a;
  font-size: 12px;
  line-height: 1.8;
  margin: 12px 0 18px;
}
.system-actions {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  margin-top: 18px;
}
.system-settings button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  line-height: 1.4;
}
.system-actions button {
  margin: 0;
  padding: 12px 14px;
  border: 1px solid transparent;
}
.system-actions .outline {
  border-color: #cfc7bd;
}
.system-subsection {
  border-top: 1px solid #e2ddd6;
  padding-top: 10px;
  margin-top: 30px;
}
.system-clear {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  color: #8a837a;
}
.system-clear input {
  width: auto;
}
.system-settings .form-error {
  overflow-wrap: anywhere;
}
@media (max-width: 650px) {
  .system-heading {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
