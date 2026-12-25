# 插件 ABI v1

## ABI 范围

`base/sdk` 是插件开发者唯一依赖的接口包。类型定义、JSON Schema、权限检查和运行时 RPC 方法表必须来自同一份 ABI 定义。插件不得导入 `core`、`data`、应用内部路径或其他插件源码。

`apiVersion: "1"` 表示 ABI 主版本。新增可选字段或可选 API 不改变主版本。删除 API、改变字段含义或改变事件语义必须升级主版本。Core 在激活前拒绝不兼容的主版本。

## 插件清单

`plugin.json` 只包含激活前需要读取的声明，不执行脚本。

```json
{
  "id": "example.lyrics-provider",
  "name": "Example Lyrics",
  "version": "1.0.0",
  "apiVersion": "1",
  "types": ["lyrics-provider"],
  "core": { "minVersion": "1.0.0" },
  "entry": {
    "client": "client/index.js",
    "server": "server/index.js"
  },
  "permissions": [
    "lyrics.provide",
    "network:https://lyrics.example"
  ],
  "files": {
    "client/index.js": "sha256-...",
    "server/index.js": "sha256-..."
  }
}
```

安装器必须拒绝绝对路径、路径穿越、符号链接逃逸、重复插件 ID、超过大小限制的文件和哈希不匹配的产物。可选依赖、最低 Core 版本、设置 schema 版本和插件来源信息也属于清单字段。

## 激活接口

插件入口导出异步激活函数。激活阶段只提交待验证的注册项，不能立即替换正在运行的 UI。

```ts
export interface PluginDefinition {
  manifest: PluginManifest;
  activate(api: PluginApi, context: PluginContext): Promise<PluginHandle>;
}

export interface PluginHandle {
  deactivate(reason: DeactivateReason): Promise<void>;
}

export type DeactivateReason =
  | "user-disabled"
  | "uninstall"
  | "upgrade"
  | "crash"
  | "core-shutdown";

export interface PluginContext {
  signal: AbortSignal;
  pluginId: string;
  pluginVersion: string;
}
```

`deactivate` 必须可重复调用且安全。Core 停用时取消任务、定时器、事件订阅、路由、UI 挂载和在途 RPC。每次激活都创建新的上下文和能力代理，停用后旧代理立即失效。

## 类型和权限

```ts
export type PluginType =
  | "lyrics-provider"
  | "music-provider"
  | "metadata-provider"
  | "theme"
  | "player-mode"
  | "visualizer"
  | "storage"
  | "integration"
  | "service"
  | "astrbot-service";

export type Permission =
  | "playback.read"
  | "playback.control"
  | "queue.read"
  | "queue.write"
  | "tracks.read"
  | "tracks.write"
  | "lyrics.read"
  | "lyrics.provide"
  | "music.search"
  | "music.resolve"
  | "metadata.provide"
  | "ui.theme"
  | "ui.player-mode"
  | "audio.visualizer"
  | "ui.mini-player"
  | "ui.global-theme"
  | "settings.register"
  | "storage.read"
  | "storage.write"
  | "audio.analyze"
  | "graphics.webgl"
  | "users.read"
  | "users.write"
  | "users.authenticate"
  | "storage.provide"
  | "comments.provide"
  | "emoji.provide"
  | "service.route"
  | `network:${string}`;

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: "1";
  types: PluginType[];
  permissions: Permission[];
  core: { minVersion: string; maxVersion?: string };
  entry: { client?: string; server?: string };
  dependencies?: Array<{
    id: string;
    versionRange: string;
    optional?: boolean;
  }>;
  rendering?: {
    engine: "three";
    versionRange: string;
    preferredContext?: "webgl2" | "webgl";
  };
  settingsSchemaVersion?: number;
  files: Record<string, `sha256-${string}`>;
}
```

权限声明只能请求权限，不能自行授予权限。宿主在每次调用和数据推送时检查权限。

| API 能力 | 所需权限 |
| --- | --- |
| 播放快照和播放事件 | `playback.read` |
| 播放、暂停、seek、音量 | `playback.control` |
| 队列读取和队列事件 | `queue.read` |
| 队列添加、删除、选择和排序 | `queue.write` |
| 曲目查询 | `tracks.read` |
| 曲目元数据更新 | `tracks.write` |
| 当前歌词和歌词事件 | `lyrics.read` |
| 歌词提供方注册 | `lyrics.provide` |
| 音乐搜索 | `music.search` |
| 播放地址解析 | `music.resolve` |
| 主题注册 | `ui.theme` |
| 播放器模式注册 | `ui.player-mode` |
| 音频可视化 | `audio.visualizer`、`audio.analyze`，PixiJS 还需 `graphics.webgl` |
| MiniPlayer | `ui.mini-player`、`playback.read`、`queue.read`，控制播放还需 `playback.control` |
| 全局主题 | `ui.global-theme` | 
| 设置 schema 和本插件设置 | `settings.register` |
| 插件命名空间存储 | `storage.read`、`storage.write` |
| 音频分析帧 | `audio.analyze` |
| Three.js/WebGL | `graphics.webgl` |
| 外部请求 | 对应域名的 `network:` |
| 用户资料读取与维护 | `users.read`、`users.write` |
| 登录 provider | `users.authenticate` |
| 存储协议 provider | `storage.provide` |
| 评论 provider | `comments.provide` |
| 表情包 provider | `emoji.provide` |
| 服务路由（包括 AstrBot bridge） | `service.route` |

## 用户、存储和社区模型

`model/index.ts` 导出 `UserProfile`、`AuthSession`、`CommentDto`、`EmojiPackDto`、`StorageEntry` 和 `StorageProtocolDescriptor`。这些是跨 Core、插件和 Data 的可序列化 DTO。认证 provider 只返回 Core 会话引用，不能自行伪造管理员角色。角色分配和管理员授权由 Core 控制。

Base SDK 同时导出 `UserProvider`、`StorageProvider`、`CommentProvider` 和 `EmojiPackProvider` 的 provider 契约。每个 provider 接入 Core 的注册门面前必须有独立的能力检查和 DTO 验证。普通用户界面可以由插件替换，但管理员设置页、管理员会话和恢复入口仍由 Core 控制。

AstrBot 使用 `astrbot-service` 类型声明。它和其他服务插件一样通过 versioned service route 与 Core 通信，不得静态导入 AstrBot 服务代码到 Core。

## Core API 门面

```ts
export interface PluginApi {
  readonly plugin: Readonly<{ id: string; version: string }>;
  readonly playback: PlaybackApi;
  readonly queue: QueueApi;
  readonly tracks: TracksApi;
  readonly lyrics: LyricsApi;
  readonly music: MusicApi;
  readonly events: EventsApi;
  readonly settings: SettingsApi;
  readonly storage: StorageApi;
  readonly ui: UiApi;
  readonly graphics: GraphicsApi;
  readonly audio: AudioApi;
  readonly network: NetworkApi;
  readonly log: LogApi;
}

export interface PlaybackApi {
  getSnapshot(signal?: AbortSignal): Promise<PlaybackSnapshot>;
  play(signal?: AbortSignal): Promise<void>;
  pause(signal?: AbortSignal): Promise<void>;
  seek(positionMs: number, signal?: AbortSignal): Promise<void>;
  setVolume(volume: number, signal?: AbortSignal): Promise<void>;
}

export interface QueueApi {
  getSnapshot(signal?: AbortSignal): Promise<QueueSnapshot>;
  add(track: TrackDto, signal?: AbortSignal): Promise<void>;
  remove(entryId: string, signal?: AbortSignal): Promise<void>;
  select(entryId: string, signal?: AbortSignal): Promise<void>;
  move(entryId: string, targetIndex: number, signal?: AbortSignal): Promise<void>;
}

export interface TracksApi {
  get(trackId: string, signal?: AbortSignal): Promise<TrackDto | null>;
  search(query: TrackQuery, signal?: AbortSignal): Promise<TrackDto[]>;
}

export interface LyricsApi {
  getCurrent(signal?: AbortSignal): Promise<LyricDocument | null>;
  registerProvider(provider: LyricsProvider): Registration;
}

export interface MusicApi {
  registerProvider(provider: MusicProvider): Registration;
  search(query: MusicQuery, signal?: AbortSignal): Promise<TrackDto[]>;
  resolve(trackId: string, signal?: AbortSignal): Promise<PlaybackSource>;
}

export interface Registration {
  readonly id: string;
  dispose(): void;
}
```

注册函数只能在 `activate` 事务中调用。Core 暂存注册结果，健康检查成功后统一提交。`dispose` 可重复调用。

## UI 挂载

跨边界不传 Vue 组件对象、DOM 外的宿主对象或 Vue 实例。可信前端插件使用宿主提供的 `HTMLElement`，隔离 UI 使用 iframe。

```ts
export interface SurfaceContext {
  sequence: number;
  track: TrackDto | null;
  playback: PlaybackSnapshot;
  queue: QueueSnapshot;
  capabilities: PlayerCapabilities;
}

export interface MountedSurface {
  update(context: SurfaceContext): void;
  unmount(): void;
}

export type SurfaceMount = (
  root: HTMLElement,
  context: SurfaceContext,
  api: PluginApi,
) => Promise<MountedSurface>;
```

宿主丢弃重复、过期和乱序的 `sequence`。设置页根组件不进入插件挂载协议，插件只能注册 schema 描述的设置区块。

## Model DTO

```ts
export interface ProviderRef {
  id: string;
  itemId?: string;
}

export interface ArtworkRef {
  url: string;
  width?: number;
  height?: number;
  mimeType?: string;
}

export interface TrackDto {
  id: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  artwork?: ArtworkRef;
  source: ProviderRef;
}

export interface LyricDocument {
  id: string;
  trackId: string;
  language?: string;
  lines: LyricLine[];
  source: ProviderRef;
  formatVersion: 1;
}

export interface LyricLine {
  startMs: number;
  endMs?: number;
  text: string;
  translation?: string;
  romanization?: string;
  words?: LyricWord[];
}

export interface LyricWord {
  startMs: number;
  endMs: number;
  text: string;
}

export interface PlaybackSnapshot {
  revision: number;
  status: "idle" | "loading" | "playing" | "paused" | "error";
  track: TrackDto | null;
  positionMs: number;
  durationMs: number | null;
  volume: number;
  muted: boolean;
  repeat: "off" | "one" | "all";
  shuffle: boolean;
}

export interface QueueSnapshot {
  revision: number;
  entries: Array<{ id: string; track: TrackDto }>;
  currentEntryId: string | null;
}
```

Core 校验字段长度、ID、文档版本、时间范围、行与词的顺序。非法歌词结果被拒绝或按明确规则规范化，不得中断播放。

## Provider

```ts
export interface ProviderContext {
  signal: AbortSignal;
  requestId: string;
  languagePreferences: string[];
}

export interface LyricsProvider {
  search(query: LyricsQuery, context: ProviderContext): Promise<LyricsCandidate[]>;
  match(
    track: TrackDto,
    candidates: LyricsCandidate[],
    context: ProviderContext,
  ): Promise<MatchResult[]>;
  fetch(
    candidate: LyricsCandidate,
    context: ProviderContext,
  ): Promise<LyricDocument>;
}

export interface MusicProvider {
  search(query: MusicQuery, context: ProviderContext): Promise<TrackDto[]>;
  resolve(track: TrackDto, context: ProviderContext): Promise<PlaybackSource>;
}
```

Core 负责超时、候选评分、缓存、去重、时间轴校验和故障回退。Provider 不负责决定当前歌词，也不负责绘制 UI。

## RPC

可信插件、后端子进程和 iframe 使用同一套逻辑方法表。传输适配器可以不同，但 DTO、权限、错误码和请求取消语义必须一致。

```ts
export interface RpcRequest<T = unknown> {
  apiVersion: "1";
  requestId: string;
  method: string;
  payload: T;
  cancelId?: string;
}

export type RpcResponse<T = unknown> =
  | { apiVersion: "1"; requestId: string; ok: true; result: T }
  | { apiVersion: "1"; requestId: string; ok: false; error: PluginError };

export type PluginErrorCode =
  | "ABI_VERSION_UNSUPPORTED"
  | "PERMISSION_DENIED"
  | "INVALID_ARGUMENT"
  | "NOT_FOUND"
  | "CONFLICT"
  | "TIMEOUT"
  | "CANCELLED"
  | "RATE_LIMITED"
  | "QUOTA_EXCEEDED"
  | "PLUGIN_UNAVAILABLE"
  | "INTERNAL";

export interface PluginError {
  code: PluginErrorCode;
  message: string;
  retryable: boolean;
}
```

RPC 限制消息大小、并发请求数和执行时长。二进制音频或图片使用有尺寸上限的专用传输，不塞入普通 JSON 事件。Core 不返回异常堆栈、密钥、Cookie、文件系统路径或其他插件数据。
