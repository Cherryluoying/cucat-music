export type ProviderRef = {
  id: string;
  itemId?: string;
};

export type ArtworkRef = {
  url: string;
  width?: number;
  height?: number;
  mimeType?: string;
};

export type TrackDto = {
  id: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  artwork?: ArtworkRef;
  source: ProviderRef;
};

export type TrackQuery = {
  text: string;
  artist?: string;
  album?: string;
  limit?: number;
};

export type PlaybackSource = {
  url: string;
  mimeType?: string;
  expiresAt?: number;
  headers?: Record<string, string>;
};

export type LyricWord = {
  startMs: number;
  endMs: number;
  text: string;
};

export type LyricLine = {
  startMs: number;
  endMs?: number;
  text: string;
  translation?: string;
  romanization?: string;
  words?: LyricWord[];
};

export type LyricDocument = {
  id: string;
  trackId: string;
  language?: string;
  lines: LyricLine[];
  source: ProviderRef;
  formatVersion: 1;
};

export type LyricsQuery = {
  track: TrackDto;
  languagePreferences: string[];
};

export type LyricsCandidate = {
  id: string;
  provider: ProviderRef;
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
};

export type MatchResult = {
  candidateId: string;
  score: number;
  reasons?: string[];
};

export type PlaybackSnapshot = {
  revision: number;
  status: "idle" | "loading" | "playing" | "paused" | "error";
  track: TrackDto | null;
  positionMs: number;
  durationMs: number | null;
  volume: number;
  muted: boolean;
  repeat: "off" | "one" | "all";
  shuffle: boolean;
};

export type QueueSnapshot = {
  revision: number;
  entries: Array<{ id: string; track: TrackDto }>;
  currentEntryId: string | null;
};

export type PlayerCapabilities = {
  canPlay: boolean;
  canPause: boolean;
  canSeek: boolean;
  canChangeVolume: boolean;
};

export type MusicQuery = TrackQuery & { sourceIds?: string[] };
export type ProviderContext = {
  signal: AbortSignal;
  requestId: string;
  languagePreferences: string[];
};
export type MusicProvider = {
  search(query: MusicQuery, context: ProviderContext): Promise<TrackDto[]>;
  resolve(track: TrackDto, context: ProviderContext): Promise<PlaybackSource>;
};

export type UserRole = "member" | "administrator";
export type UserStatus = "pending" | "active" | "suspended";
export type UserProfile = {
  id: string;
  handle: string;
  displayName: string;
  avatar?: ArtworkRef;
  roles: UserRole[];
  status: UserStatus;
  createdAt: number;
};
export type AuthSession = {
  id: string;
  userId: string;
  issuedAt: number;
  expiresAt: number;
  authProvider: ProviderRef;
};
export type UserRegistration = {
  handle: string;
  password: string;
  displayName: string;
};
export type UserLogin = { handle: string; password: string };

export type ListKind = "daily-playlists" | "daily" | "rankings";
export type CuratedList = {
  id: string;
  kind: ListKind;
  name: string;
  description: string;
  trackIds: string[];
  date: string;
  published: boolean;
};
export type Article = {
  id: string;
  title: string;
  body: string;
  published: boolean;
  createdAt: number;
  updatedAt: number;
};
export type CommentTarget = {
  kind: "track" | "album" | "playlist" | "article";
  id: string;
};
export type CommentDto = {
  id: string;
  target: CommentTarget;
  author: Pick<UserProfile, "id" | "handle" | "displayName" | "avatar">;
  body: string;
  reactions: Array<{ emojiId: string; count: number; reacted: boolean }>;
  createdAt: number;
  editedAt?: number;
};
export type EmojiPackDto = {
  id: string;
  title: string;
  version: string;
  author: string;
  emojis: Array<{ id: string; name: string; assetUrl: string }>;
};

export type StorageCapabilities = {
  list: boolean;
  read: boolean;
  write: boolean;
  delete: boolean;
  search: boolean;
  artwork: boolean;
  lyrics: boolean;
};
export type StorageEntry = {
  id: string;
  kind: "track" | "album" | "playlist" | "folder";
  title: string;
  parentId?: string;
  metadata?: JsonObject;
};
export type StorageProtocolDescriptor = {
  id: string;
  title: string;
  version: string;
  capabilities: StorageCapabilities;
};

export type DefaultUiTarget =
  | { kind: "core-library" }
  | { kind: "core-player" }
  | { kind: "astrbot-service"; pluginId: string }
  | { kind: "theme-plugin"; pluginId: string };

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export type ThemeDescriptor = {
  id: string;
  name?: string;
  title?: string;
  description?: string;
  requires?: string[];
  entry: string;
};
export type PlayerModeDescriptor = ThemeDescriptor;
export type PluginDescriptor = PluginManifest & { installedAt?: number; active?: boolean };

export type ThemeRuntimeRegistry = {
  themes: readonly ThemeDescriptor[];
  defaultThemeId: string;
  findTheme(id: string): ThemeDescriptor;
  getThemeAdjustableSettings(id: string): Array<Record<string, unknown>>;
  getThemeOverrides(id: string): Record<string, unknown>;
  modForTheme(theme: ThemeDescriptor | null): unknown;
  discoverInstalled?(): Promise<PluginManifest[]>;
};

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
  | "settings.register"
  | "storage.read"
  | "storage.write"
  | "audio.analyze"
  | "graphics.webgl"
  | "audio.visualizer"
  | "ui.mini-player"
  | "ui.global-theme"
  | "users.read"
  | "users.write"
  | "users.authenticate"
  | "storage.provide"
  | "comments.provide"
  | "emoji.provide"
  | "service.route"
  | `network:${string}`;

export type PluginManifest = {
  id: string;
  name: string;
  version: string;
  apiVersion: "1";
  types: PluginType[];
  permissions: Permission[];
  core: { minVersion: string; maxVersion?: string };
  entry: { client?: string; server?: string };
  dependencies?: Array<{ id: string; versionRange: string; optional?: boolean }>;
  rendering?: {
    engine: "three";
    versionRange: string;
    preferredContext?: "webgl2" | "webgl";
  };
  settingsSchemaVersion?: number;
  files: Record<string, `sha256-${string}`>;
};

export type EventEnvelope<T> = {
  apiVersion: "1";
  eventId: string;
  sequence: number;
  occurredAt: number;
  source: string;
  payload: T;
};
