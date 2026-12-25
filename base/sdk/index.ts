import type {
  LyricDocument,
  Permission,
  PlaybackSnapshot,
  PluginManifest,
  QueueSnapshot,
  TrackDto,
  JsonObject,
  MusicProvider,
  PlaybackSource,
  TrackQuery,
  MatchResult,
  LyricsCandidate,
  UserProfile,
  UserRegistration,
  UserLogin,
  AuthSession,
  StorageEntry,
  StorageProtocolDescriptor,
  CommentDto,
  CommentTarget,
  EmojiPackDto,
} from "../../model/index.ts";
import type { AudioVisualizerBase, GlobalThemeBase, MiniPlayerBase } from "../ui-api/index.ts";

export type DeactivateReason =
  | "user-disabled"
  | "uninstall"
  | "upgrade"
  | "crash"
  | "core-shutdown";

export type PluginContext = {
  signal: AbortSignal;
  pluginId: string;
  pluginVersion: string;
};

export type Registration = {
  readonly id: string;
  dispose(): void;
};

export type PluginErrorCode =
  | "ABI_VERSION_UNSUPPORTED" | "PERMISSION_DENIED" | "INVALID_ARGUMENT"
  | "NOT_FOUND" | "CONFLICT" | "TIMEOUT" | "CANCELLED" | "RATE_LIMITED"
  | "QUOTA_EXCEEDED" | "PLUGIN_UNAVAILABLE" | "INTERNAL";

export type PluginError = {
  code: PluginErrorCode;
  message: string;
  retryable: boolean;
  details?: JsonObject;
};

export type RpcRequest<T = unknown> = {
  apiVersion: "1";
  requestId: string;
  method: string;
  payload: T;
  cancelId?: string;
};

export type RpcResponse<T = unknown> =
  | { apiVersion: "1"; requestId: string; ok: true; result: T }
  | { apiVersion: "1"; requestId: string; ok: false; error: PluginError };

export type PluginHandle = {
  /** Resolve only after all registrations and UI mounts are ready. */
  healthCheck?(): Promise<void>;
  deactivate(reason: DeactivateReason): Promise<void>;
};

export type PluginDefinition = {
  manifest: PluginManifest;
  activate(api: PluginApi, context: PluginContext): Promise<PluginHandle>;
};

export type PlaybackApi = {
  getSnapshot(signal?: AbortSignal): Promise<PlaybackSnapshot>;
  play(signal?: AbortSignal): Promise<void>;
  pause(signal?: AbortSignal): Promise<void>;
  seek(positionMs: number, signal?: AbortSignal): Promise<void>;
  setVolume(volume: number, signal?: AbortSignal): Promise<void>;
};

export type QueueApi = {
  getSnapshot(signal?: AbortSignal): Promise<QueueSnapshot>;
  add(track: TrackDto, signal?: AbortSignal): Promise<void>;
  remove(entryId: string, signal?: AbortSignal): Promise<void>;
  select(entryId: string, signal?: AbortSignal): Promise<void>;
  move(entryId: string, targetIndex: number, signal?: AbortSignal): Promise<void>;
};

export type TracksApi = {
  get(id: string, signal?: AbortSignal): Promise<TrackDto | null>;
  search(query: TrackQuery, signal?: AbortSignal): Promise<TrackDto[]>;
  update(id: string, patch: Partial<TrackDto>, signal?: AbortSignal): Promise<TrackDto>;
};

export type MusicApi = {
  registerProvider(provider: MusicProvider): Registration;
  search(query: TrackQuery, signal?: AbortSignal): Promise<TrackDto[]>;
  resolve(track: TrackDto, signal?: AbortSignal): Promise<PlaybackSource>;
};

export type UiApi = {
  registerTheme(definition: ThemeRegistration): Registration;
  registerPlayerMode(definition: PlayerModeRegistration): Registration;
  registerAudioVisualizer(definition: AudioVisualizerBase): Registration;
  registerMiniPlayer(definition: MiniPlayerBase): Registration;
  registerGlobalTheme(definition: GlobalThemeBase): Registration;
  registerSettingsSection(definition: SettingsSectionRegistration): Registration;
};

export type SettingsApi = {
  registerSchema(definition: SettingsSectionRegistration): Registration;
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
};

export type ThemeRegistration = { id: string; title: string; entry: string; requires?: string[] };
export type PlayerModeRegistration = ThemeRegistration;
export type SettingsSectionRegistration = { id: string; title: string; schema: unknown };

export type NetworkApi = {
  fetch(url: string, init?: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string }, signal?: AbortSignal): Promise<{
    status: number;
    headers: Record<string, string>;
    body: string;
  }>;
};

export type AudioApi = {
  subscribeFrames(options: { fftSize: 256 | 512 | 1024 | 2048; frameRateLimit?: number }, handler: (frame: import("../audio-api/index.ts").AudioAnalysisFrame) => void): Registration;
};

export type LogApi = {
  debug(message: string, fields?: JsonObject): void;
  info(message: string, fields?: JsonObject): void;
  warn(message: string, fields?: JsonObject): void;
  error(message: string, fields?: JsonObject): void;
};

export type LyricsProvider = {
  id: string;
  search(query: unknown, context: ProviderContext): Promise<LyricsCandidate[]>;
  match(track: TrackDto, candidates: LyricsCandidate[], context: ProviderContext): Promise<MatchResult[]>;
  fetch(candidate: LyricsCandidate, context: ProviderContext): Promise<LyricDocument>;
};

/** Model-facing contracts for replaceable identity, storage and community services. */
export type UserProvider = {
  id: string;
  register(input: UserRegistration, signal?: AbortSignal): Promise<UserProfile>;
  login(input: UserLogin, signal?: AbortSignal): Promise<{ user: UserProfile; session: AuthSession }>;
  logout(sessionId: string, signal?: AbortSignal): Promise<void>;
  getProfile(userId: string, signal?: AbortSignal): Promise<UserProfile | null>;
};

export type StorageProvider = {
  descriptor: StorageProtocolDescriptor;
  list(parentId?: string, signal?: AbortSignal): Promise<StorageEntry[]>;
  read(entryId: string, signal?: AbortSignal): Promise<TrackDto | null>;
  search?(query: TrackQuery, signal?: AbortSignal): Promise<TrackDto[]>;
};

export type CommentProvider = {
  id: string;
  list(target: CommentTarget, cursor?: string, signal?: AbortSignal): Promise<{ items: CommentDto[]; nextCursor?: string }>;
  create(target: CommentTarget, body: string, signal?: AbortSignal): Promise<CommentDto>;
  remove(commentId: string, signal?: AbortSignal): Promise<void>;
};

export type EmojiPackProvider = {
  id: string;
  list(signal?: AbortSignal): Promise<EmojiPackDto[]>;
};

export type ProviderContext = {
  signal: AbortSignal;
  requestId: string;
  languagePreferences: string[];
};

export type PluginApi = {
  readonly plugin: Readonly<{ id: string; version: string }>;
  readonly playback: PlaybackApi;
  readonly queue: QueueApi;
  readonly tracks: TracksApi;
  readonly music: MusicApi;
  readonly lyrics: {
    getCurrent(signal?: AbortSignal): Promise<LyricDocument | null>;
    registerProvider(provider: LyricsProvider): Registration;
  };
  readonly events: {
    on(name: string, handler: (event: unknown) => void | Promise<void>): Registration;
  };
  readonly ui: UiApi;
  readonly settings: SettingsApi;
  readonly network: NetworkApi;
  readonly audio: AudioApi;
  readonly log: LogApi;
  readonly storage: {
    namespace(name: string): {
      get<T>(key: string): Promise<T | undefined>;
      set<T>(key: string, value: T): Promise<void>;
      delete(key: string): Promise<void>;
    };
  };
  readonly permissions: readonly Permission[];
};

export {
  requirePermission,
  validateLyricDocument,
  validatePluginManifest,
  validateRpcRequest,
  validateRpcResponse,
} from "./validation.ts";

export { PlayerUi, globalThemeStyle } from "../ui-api/player.ts";
export { PixiAudioVisualizer } from "../ui-api/visualizer.ts";
export {
  AudioVisualizerBase,
  BaseUiRegistry,
  GlobalThemeBase,
  MiniPlayerBase,
} from "../ui-api/index.ts";
export type {
  AudioVisualizationFrame,
  AudioVisualizationInstance,
  AudioVisualizationModeId,
  AudioVisualizationOptions,
  GlobalThemeTokens,
  MiniPlayerContext,
  MiniPlayerInstance,
} from "../ui-api/index.ts";
