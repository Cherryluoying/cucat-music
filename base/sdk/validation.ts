import type { Permission, PluginManifest, PluginType, LyricDocument } from "../../model/index.ts";
import type { RpcRequest, RpcResponse } from "./index.ts";

const pluginTypes = new Set<PluginType>([
  "lyrics-provider", "music-provider", "metadata-provider", "theme",
  "player-mode", "visualizer", "storage", "integration",
  "service", "astrbot-service",
]);

export function validatePluginManifest(value: unknown): asserts value is PluginManifest {
  if (!value || typeof value !== "object") throw new Error("插件清单必须是对象");
  const manifest = value as Partial<PluginManifest>;
  if (!manifest.id || !/^[a-z0-9][a-z0-9._-]{1,127}$/.test(manifest.id)) throw new Error("插件 ID 格式无效");
  if (!manifest.name || !manifest.version) throw new Error("插件清单缺少 name 或 version");
  if (manifest.apiVersion !== "1") throw new Error("插件 ABI 版本不兼容");
  if (!manifest.core?.minVersion) throw new Error("插件清单缺少 Core 版本约束");
  if (!Array.isArray(manifest.types) || manifest.types.some((type) => !pluginTypes.has(type))) {
    throw new Error("插件 types 包含未知类型");
  }
  if (!Array.isArray(manifest.permissions)) throw new Error("插件 permissions 必须是数组");
  if (manifest.permissions.some((permission) => typeof permission !== "string" || !isPermission(permission))) {
    throw new Error("插件权限声明无效");
  }
  if (!manifest.entry?.client && !manifest.entry?.server) throw new Error("插件至少需要一个入口");
  if (!manifest.files || typeof manifest.files !== "object") throw new Error("插件缺少文件哈希表");
  for (const entry of [manifest.entry.client, manifest.entry.server].filter(Boolean)) {
    if (!Object.hasOwn(manifest.files, entry!)) throw new Error(`插件入口未列入文件哈希表：${entry}`);
  }
  for (const [file, digest] of Object.entries(manifest.files)) {
    if (file.startsWith("/") || file.includes("\\") || file.split("/").some((part) => !part || part === "." || part === "..")) {
      throw new Error(`插件清单文件路径无效：${file}`);
    }
    if (!/^sha256-[a-f0-9]{64}$/.test(digest)) throw new Error(`插件文件 SHA-256 格式无效：${file}`);
  }
}

function isPermission(value: string): value is Permission {
  return [
    "playback.read", "playback.control", "queue.read", "queue.write", "tracks.read", "tracks.write",
    "lyrics.read", "lyrics.provide", "music.search", "music.resolve", "metadata.provide",
    "ui.theme", "ui.player-mode", "settings.register", "storage.read", "storage.write",
    "audio.analyze", "graphics.webgl",
    "users.read", "users.write", "users.authenticate", "storage.provide",
    "comments.provide", "emoji.provide", "service.route",
    "audio.visualizer", "ui.mini-player", "ui.global-theme",
  ].includes(value) || value.startsWith("network:");
}

export function requirePermission(granted: readonly Permission[], requested: Permission) {
  if (!granted.includes(requested)) {
    throw new Error(`插件没有权限：${requested}`);
  }
}

export function validateRpcRequest(value: unknown, maxPayloadBytes = 1_048_576): asserts value is RpcRequest {
  if (!value || typeof value !== "object") throw new Error("RPC 请求必须是对象");
  const request = value as Partial<RpcRequest>;
  if (request.apiVersion !== "1" || typeof request.requestId !== "string" || !request.requestId) {
    throw new Error("RPC 请求版本或 requestId 无效");
  }
  if (typeof request.method !== "string" || request.method.length > 160) throw new Error("RPC 方法名无效");
  if (JSON.stringify(request.payload ?? null).length > maxPayloadBytes) throw new Error("RPC 请求超过大小限制");
}

export function validateRpcResponse(value: unknown, requestId: string): asserts value is RpcResponse {
  if (!value || typeof value !== "object") throw new Error("RPC 响应必须是对象");
  const response = value as Partial<RpcResponse>;
  if (response.apiVersion !== "1" || response.requestId !== requestId || typeof response.ok !== "boolean") {
    throw new Error("RPC 响应与请求不匹配");
  }
}

export function validateLyricDocument(document: LyricDocument) {
  if (!document || document.formatVersion !== 1 || !Array.isArray(document.lines)) {
    throw new Error("歌词文档格式无效");
  }
  let previousStart = -1;
  for (const line of document.lines) {
    if (!Number.isFinite(line.startMs) || line.startMs < 0 || line.startMs < previousStart) {
      throw new Error("歌词行时间轴无效");
    }
    if (line.endMs !== undefined && (!Number.isFinite(line.endMs) || line.endMs < line.startMs)) {
      throw new Error("歌词行结束时间无效");
    }
    let previousWord = line.startMs;
    for (const word of line.words ?? []) {
      if (!Number.isFinite(word.startMs) || !Number.isFinite(word.endMs) || word.startMs < previousWord || word.endMs < word.startMs) {
        throw new Error("歌词逐词时间轴无效");
      }
      previousWord = word.startMs;
    }
    previousStart = line.startMs;
  }
  return document;
}
