<script setup lang="ts">
import { onMounted, ref } from "vue";

const props = defineProps<{ request: (url: string, options?: RequestInit) => Promise<any> }>();
const plugins = ref<any[]>([]);
const busy = ref(false);
const error = ref("");
const packageFiles = ref<File[]>([]);

async function load() {
  try {
    plugins.value = (await props.request("/internal/admin/plugins")).plugins || [];
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

async function disable(id: string) {
  busy.value = true;
  error.value = "";
  try {
    await props.request(`/internal/admin/plugins/${encodeURIComponent(id)}/disable`, { method: "POST" });
    await load();
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    busy.value = false;
  }
}

async function activate(plugin: any) {
  busy.value = true;
  error.value = "";
  try {
    await props.request(`/internal/admin/plugins/${encodeURIComponent(plugin.id)}/${encodeURIComponent(plugin.version)}/activate`, { method: "POST" });
    await load();
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    busy.value = false;
  }
}

async function uninstall(plugin: any) {
  if (!confirm(`卸载 ${plugin.id}@${plugin.version}？`)) return;
  busy.value = true;
  error.value = "";
  try {
    await props.request(`/internal/admin/plugins/${encodeURIComponent(plugin.id)}/${encodeURIComponent(plugin.version)}`, { method: "DELETE" });
    await load();
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    busy.value = false;
  }
}

function selectFiles(event: Event) {
  packageFiles.value = Array.from((event.target as HTMLInputElement).files || []);
}

async function install() {
  busy.value = true;
  error.value = "";
  try {
    const manifestFile = packageFiles.value.find((file) => file.name === "plugin.json");
    if (!manifestFile) throw new Error("请选择包含 plugin.json 的插件目录");
    const manifest = JSON.parse(await manifestFile.text());
    const files: Record<string, string> = {};
    for (const file of packageFiles.value) {
      if (file === manifestFile) continue;
      const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const path = relative.split("/").slice(1).join("/") || relative;
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      files[path] = btoa(binary);
    }
    await props.request("/internal/admin/plugins/install", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manifest, files }),
    });
    packageFiles.value = [];
    await load();
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    busy.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section id="plugins" class="settings-card">
    <div class="section-title">
      <span class="admin-kicker">PLUGIN RUNTIME</span>
      <h2>插件与恢复</h2>
    </div>
    <p v-if="error" class="form-error">{{ error }}</p>
    <div class="plugin-install">
      <label>选择插件目录 <input type="file" multiple webkitdirectory @change="selectFiles" /></label>
      <button class="outline" :disabled="busy || !packageFiles.length" @click="install">验证并安装版本</button>
    </div>
    <div v-if="!plugins.length" class="empty-log">当前没有已安装插件。Core 默认主题和播放器仍可独立运行。</div>
    <p class="admin-help">上传安装会校验并保存独立版本。活动版本切换目前更新 Core 注册指针，服务端插件进程和外部主题的热切换适配仍在接入中。</p>
    <div v-for="plugin in plugins" :key="`${plugin.id}@${plugin.version}`" class="plugin-row">
      <div>
        <strong>{{ plugin.id }}</strong>
        <small>
          {{ plugin.version }} ·
          {{ plugin.runtime?.state || (plugin.active ? "活动版本已登记" : "已安装") }}
          <span v-if="plugin.active && !plugin.runtime?.active">· 尚未接入运行时</span>
        </small>
      </div>
      <div class="plugin-actions">
        <button v-if="!plugin.active" class="outline" :disabled="busy" @click="activate(plugin)">设为活动版本</button>
        <button v-if="plugin.active" class="outline" :disabled="busy" @click="disable(plugin.id)">停用并回退</button>
        <button class="outline danger" :disabled="busy" @click="uninstall(plugin)">卸载版本</button>
      </div>
    </div>
  </section>
</template>
