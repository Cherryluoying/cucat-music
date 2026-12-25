<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import SkyIcon from "../../../shared/ui/components/SkyIcon.vue";
import Artwork from "../../../shared/ui/components/Artwork.vue";
import MainMiniplayer from "../../fallback-player/MainMiniplay.vue";
import CoreMiniView from "../../../shared/ui/miniplayer/MainMiniplayer.vue";
import LyricsStage from "./components/LyricsStage.vue";
import SettingsPanel from "./components/SettingsPanel.vue";
import LibraryView from "./components/LibraryView.vue";
import { appearanceDefaults, fmt } from "./lib/lyrics.ts";
import { api, asset, readPreference, savePreference } from "./lib/storage.ts";
import { insertNext } from "./lib/queue.ts";
import { blurredCover, coverAccentColor } from "./lib/image.ts";
// 同一音频元素只能创建一个 MediaElementSource，各主题共用分析器。
import { releaseAudioAnalyzer, useAudioAnalyzer } from "../../../shared/audio/analyzer.ts";
import { bindTouchSurface } from "./lib/touch.ts";
import { coreThemeRegistry, type ThemeRuntimeRegistry } from "../../player/theme-registry.ts";
import { defaultGlobalTheme, defaultMiniPlayerId, corePixiAudioVisualizer, globalThemeStyle, playerUi, providePlayerUi } from "../../player/ui-registry.ts";
import { visualizationMode } from "../../../base/ui-api/modes.ts";

const themeRegistry = inject<ThemeRuntimeRegistry>("cucat-theme-registry", coreThemeRegistry);
const themes = themeRegistry.themes;
const findTheme = (id: string) => themeRegistry.findTheme(id);
providePlayerUi(CoreMiniView);
const selectedGlobalThemeId = ref(readPreference("globalTheme", defaultGlobalTheme.id));
const selectedMiniId = ref(readPreference("miniPlayer", defaultMiniPlayerId));
const selectedVisualizerId = ref(readPreference("visualizer", corePixiAudioVisualizer.id));
const uiRevision = ref(0);
const subscriptions = [playerUi.themes, playerUi.miniPlayers, playerUi.visualizers].map(registry =>
  registry.subscribe(() => { uiRevision.value++; })
);
onBeforeUnmount(() => subscriptions.forEach(dispose => dispose()));
const ui = computed(() => {
  const activeTheme = playerUi.themes.get(selectedGlobalThemeId.value) || defaultGlobalTheme;
  const mini = playerUi.miniPlayers.get(selectedMiniId.value) || playerUi.miniPlayers.get(defaultMiniPlayerId);
  const visualizer = playerUi.visualizers.get(selectedVisualizerId.value) || corePixiAudioVisualizer;
  return {
    revision: uiRevision.value, activeTheme, mini, visualizer,
    themes: playerUi.themes.list(), miniPlayers: playerUi.miniPlayers.list(), visualizers: playerUi.visualizers.list(),
    style: globalThemeStyle(activeTheme),
  };
});
watch(selectedGlobalThemeId, id => persist("globalTheme",id));
watch(selectedMiniId, id => persist("miniPlayer",id));
watch(selectedVisualizerId, id => persist("visualizer",id));
const getThemeAdjustableSettings = (id: string) => themeRegistry.getThemeAdjustableSettings(id);
const getThemeOverrides = (id: string) => themeRegistry.getThemeOverrides(id);
const modForTheme = (theme: any) => themeRegistry.modForTheme(theme);

const library = location.pathname.replace(/\/$/, "") === "/listen";
const touchRoot = ref<HTMLElement | null>(null);
let disposeTouchSurface = () => {};
const libraryView = ref(null),
  globalSearch = ref("");
function searchLibrary() {
  if (library) playerOpen.value = false;
}
function backToLibrary() {
  if (playerOpen.value) playerOpen.value = false;
  else libraryView.value?.back();
}
function openArtistFromPlayer(name) {
  if (!library || !name) return;
  playerOpen.value = false;
  libraryView.value?.openArtist(name);
}
function enqueue(tracks) {
  const ids = new Set(queue.value.map((t) => t.id));
  queue.value.push(...tracks.filter((t) => !ids.has(t.id)));
  toast(`播放列表共 ${queue.value.length} 首歌曲`);
}
function playNext(track) {
  queue.value = insertNext(queue.value, current.value, track);
  if (track.id !== current.value?.id)
    nextUp.value = [track.id, ...nextUp.value.filter((id) => id !== track.id)];
  toast(
    track.id === current.value?.id ? "这首歌正在播放" : `已安排下一首：${track.title}`
  );
}
function removeQueued(track) {
  queue.value = queue.value.filter((item) => item.id !== track.id);
  nextUp.value = nextUp.value.filter((id) => id !== track.id);
}
function openFromMini(event) {
  if (
    !current.value ||
    event.target.closest("button,input,a,select,textarea,.volume-control,.main-miniplayer__volume")
  )
    return;
  playerOpen.value = true;
}
const current = ref(null),
  publicOriginal = ref(null),
  catalog = ref({ albums: [], tracks: [], settings: {} });
const loading = ref(true),
  catalogRefreshing = ref(false),
  error = ref(""),
  playbackError = ref(""),
  message = ref("");
const playerOpen = ref(!library),
  immersive = ref(false),
  topVisible = ref(false),
  bottomVisible = ref(false),
  settingsOpen = ref(false),
  themeId = ref(findTheme(readPreference("theme", null) || "default").id),
  queueOpen = ref(false),
  adminAuthenticated = ref(false),
  accountOpen = ref(false),
  adminPasswordInput = ref(""),
  adminBusy = ref(false),
  adminError = ref("");
const volumeOpen = ref(false),
  backgroundImage = ref(""),
  backgroundReady = ref(false);
const nextUp = ref([]);
const isPhone = ref(false),
  lightEffects = ref(false);
const metadataLoading = ref("");
const cursorHidden = ref(false);
const lyricRequests = new Map();
const editingId = ref(""),
  busy = ref(false),
  settingsStatus = ref(""),
  candidates = ref([]);
const audio = ref(null),
  playing = ref(false),
  position = ref(0),
  duration = ref(0),
  queue = ref([]);

// 主题相关配置
const visualSettings = ref({ blur: 28, brightness: 0.82, opacity: 0.72 });
const themeSettings = ref({});
const volume = ref(Math.max(0, Math.min(1, Number(readPreference("volume", 0.85)))));
const mode = ref(readPreference("mode", library ? "list" : "single"));
const savedAppearance = readPreference("appearance", {});
const websiteAppearance = ref({ ...appearanceDefaults });
const appearanceOverrides = ref({
  ...savedAppearance,
  ...(readPreference("appearanceVersion", 0) < 2 &&
  savedAppearance.fontSize &&
  savedAppearance.otherFontSize == null
    ? { otherFontSize: Math.round(savedAppearance.fontSize * 0.72) }
    : {}),
});

//apple主题
const appleLyricAppearanceDefaults = {
  fontSize: 28,
  otherFontSize: 39,
  immersiveFontSize: 40,
  currentWeight: 500,
  otherWeight: 400,
};
const appleLyricAppearance = ref({
  ...appleLyricAppearanceDefaults,
  ...readPreference("appleMusicLyricAppearance", {}),
});
const activeAppearance = computed(() =>
  themeId.value === "apple-music" ? appleLyricAppearance.value : appearance.value
);
function updateAppleLyricAppearance(value) {
  appleLyricAppearance.value = { ...appleLyricAppearance.value, ...value };
  persist("appleMusicLyricAppearance", appleLyricAppearance.value);
}
function updateAppearance(value) {
  appearance.value = value;
}
function resetActiveAppearance() {
  if (themeId.value === "apple-music") {
    appleLyricAppearance.value = { ...appleLyricAppearanceDefaults };
    persist("appleMusicLyricAppearance", appleLyricAppearance.value);
    return;
  }
  resetAppearance();
}
const appearance = computed({
  get: () => ({ ...websiteAppearance.value, ...appearanceOverrides.value }),
  set: (value) => {
    const next = { ...appearanceOverrides.value };
    for (const key of Object.keys(appearanceDefaults)) {
      if (value[key] === appearance.value[key]) continue;
      if (value[key] === websiteAppearance.value[key]) delete next[key];
      else next[key] = value[key];
    }
    appearanceOverrides.value = next;
  },
});
function resetAppearance() {
  appearanceOverrides.value = {};
  pageFont.value = "default";
}
const pageFont = ref("default"),
  fonts = ref([{ id: "oppo", name: "OPPO Sans", family: '"OPPO Sans", sans-serif' }]);
const activeFontId = computed(() =>
  pageFont.value === "default" ? appearance.value.defaultFont : pageFont.value
);
const effectiveFont = computed(
  () =>
    fonts.value.find((f) => f.id === activeFontId.value)?.family || fonts.value[0].family
);
const visualFont = computed(() => {
  if (pageFont.value !== "default" || activeFontId.value !== "oppo") {
    return effectiveFont.value;
  }
  return 'Georgia, "Songti SC", "Noto Serif SC", "Times New Roman", serif';
});
const settingsTrack = computed(
  () => catalog.value.tracks.find((t) => t.id === editingId.value) || current.value
);
const bgStyle = computed(() => {
  const autoColor =
    themeSettings.value.albumAutoColor !== false ? accentColor.value?.css : "";
  const baseColor = autoColor || themeSettings.value.backgroundColor || "#0b1727";
  return {
    ...ui.value.style,
    "--cover-image": `url(${JSON.stringify(
      current.value?.coverUrl || "/cover-default.png"
    )})`,
    // 主题可调背景：模糊度、亮度、不透明度、底色，封面自动取色时替换底色
    "--theme-bg-blur": `${Math.max(
      0,
      Math.min(48, Number(themeSettings.value.backgroundBlur ?? 24))
    )}px`,
    "--theme-bg-brightness": String(
      Math.max(0.35, Math.min(1.2, Number(themeSettings.value.backgroundBrightness ?? 0.82)))
    ),
    "--theme-bg-opacity": String(
      Math.max(0.15, Math.min(1, Number(themeSettings.value.backgroundOpacity ?? 0.86)))
    ),
    "--theme-bg-color": baseColor,
    "--theme-bg-wash":
      autoColor || themeSettings.value.backgroundColor
        ? `linear-gradient(180deg, color-mix(in srgb, ${baseColor} 42%, transparent), color-mix(in srgb, ${baseColor} 64%, #050b1448) 56%, color-mix(in srgb, ${baseColor} 84%, #050b1499))`
        : "linear-gradient(180deg, #07122024, #07122066 58%, #071220c2), #0a16268a",
  };
});
// Vite dev serves the UI from :5173 while the API serves media from :3210.
// Keep internal media same-origin so MediaElementSourceNode can output audio.
const audioSource = computed(() => {
  const raw = current.value?.audioUrl;
  if (!raw) return "";
  try {
    const url = new URL(raw, window.location.href);
    const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    // Always convert same-host /media/ URLs to relative paths to avoid CORS with Web Audio API
    if (localHost && url.port === "3210" && url.pathname.startsWith("/media/"))
      return `${url.pathname}${url.search}`;
  } catch {
    /* Preserve malformed/external values for the native media error state. */
  }
  return raw;
});
const modeLabel = computed(
  () => ({ list: "列表循环", single: "单曲循环", shuffle: "随机播放" }[mode.value])
);
const activeTheme = computed(() => findTheme(themeId.value));
// 主题对应的播放器 Mod（blue-bloom / love-letter…），没有则回落到默认歌词页
const activeMod = computed(() => modForTheme(activeTheme.value));
const needsAnalyzedStream = computed(() => {
  const theme = activeTheme.value?.id;
  if (theme === "love-letter" || theme === "blue-bloom") return true;
  if (theme === "apple-music")
    return themeSettings.value.enableAudioAnalysis === true;
  if (theme !== "default") return false;
  const visualization = themeSettings.value.visualizationType;
  return Boolean(visualization && visualization !== "none");
});
const streamTrackId = ref(null);
const audioGeneration = ref(0);
const usingLibraryStream = computed(() =>
  library && current.value?.id != null && streamTrackId.value === current.value.id
);
const playbackSource = computed(() => {
  const source = audioSource.value;
  if (!usingLibraryStream.value) return source;
  try {
    const url = new URL(source, window.location.href);
    if (url.pathname.startsWith("/internal/library/play/"))
      return `/internal/library/stream/${encodeURIComponent(current.value.id)}`;
  } catch {
    /* Keep malformed sources unchanged so the native media error is reported. */
  }
  return source;
});
const blueBloomModEnabled = computed(
  () => activeTheme.value.mod === "blue-bloom" || activeTheme.value.id === "blue-bloom"
);
const analyzerActive = computed(() => playerOpen.value && needsAnalyzedStream.value);
const analysis = useAudioAnalyzer(audio, { enabled: analyzerActive });
const { frequencyData, timeDomainData, rms } = analysis;
const visualizer = computed(() => ui.value.visualizer.modes.includes(visualizationMode(themeSettings.value.visualizationType))
  ? ui.value.visualizer : corePixiAudioVisualizer);
watch(needsAnalyzedStream, (needed) => {
  if (library && needed && current.value) streamTrackId.value = current.value.id;
});
const currentThemeAdjustableSettings = computed(() =>
  getThemeAdjustableSettings(themeId.value)
);
const personalTheme = readPreference("theme", null);
let clockFrame,
  topTimer,
  bottomTimer,
  touchTimer,
  toastTimer,
  cursorTimer,
  disposed = false,
  playRequest = 0,
  lastVolume = 0.85;
let catalogPoll,
  pendingLoad,
  playbackPositionFrame,
  lastTouchAt = 0,
  backgroundRequest = 0,
  lastPlaybackPositionTick = 0;
function syncDevice() {
  isPhone.value = matchMedia("(max-width:760px)").matches;
  // A secondary touchscreen must not disable desktop lyric edge fading.
  lightEffects.value =
    matchMedia("(pointer:coarse) and (hover:none)").matches &&
    Math.max(screen.width, screen.height) >= 1000;
}
function syncPlayingPosition() {
  playbackPositionFrame = 0;
  const player = audio.value;
  if (!player) return;
    position.value = Number(player.currentTime) || 0;
  if (playing.value && !player.paused) {
    playbackPositionFrame = requestAnimationFrame(syncPlayingPosition);
  }
}
function handlePlaybackChange(isPlaying) {
  playing.value = isPlaying;
  if (playbackPositionFrame) cancelAnimationFrame(playbackPositionFrame);
  playbackPositionFrame = 0;
 // lastPlaybackPositionTick = 0;
  if (isPlaying) playbackPositionFrame = requestAnimationFrame(syncPlayingPosition);
  else syncPlayingPosition();
}
watch(
  () => current.value?.coverUrl,
  () => {
    backgroundReady.value = false;
    backgroundImage.value = "";
  }
);
let loadedPlaybackTrackId = "";
let loadedPlaybackRequest = -1;
watch(
  [playbackSource, audio],
  ([source, player], previous, onCleanup) => {
    if (!player) return;
    const trackId = current.value?.id || "";
    const nextSource = source ? new URL(source, window.location.href).href : "";
    if (nextSource && player.src === nextSource) {
      loadedPlaybackTrackId = trackId;
      loadedPlaybackRequest = playRequest;
      return;
    }
    const preservePlayback = Boolean(
      trackId &&
      trackId === loadedPlaybackTrackId &&
      loadedPlaybackRequest === playRequest
    );
    const resumeAfterLoad = preservePlayback && !player.paused;
    const restoreTime = preservePlayback
      ? Number.isFinite(player.currentTime)
        ? player.currentTime
        : position.value
      : 0;
    loadedPlaybackTrackId = trackId;
    loadedPlaybackRequest = playRequest;
    if (nextSource) player.src = nextSource;
    else player.removeAttribute("src");
    if (preservePlayback) {
      const restorePlayback = () => {
        if (current.value?.id !== trackId || player !== audio.value) return;
        if (Number.isFinite(restoreTime) && restoreTime > 0) {
          try {
            player.currentTime = restoreTime;
          } catch {
            /* The replacement stream may not be seekable yet. */
          }
        }
        if (resumeAfterLoad) player.play().catch(() => {});
      };
      player.addEventListener("loadedmetadata", restorePlayback, { once: true });
      onCleanup(() => player.removeEventListener("loadedmetadata", restorePlayback));
    }
    player.load();
  },
  { flush: "post" }
);
function setMediaSessionAction(action, handler) {
  try {
    navigator.mediaSession?.setActionHandler(action, handler);
  } catch {
    // Ignore actions unsupported by the current browser.
  }
}
watch(
  [current, playing],
  ([track, isPlaying]) => {
    const session = navigator.mediaSession;
    if (!session) return;
    session.playbackState = isPlaying ? "playing" : "paused";
    if (track) {
      try {
        session.metadata = new MediaMetadata({
          title: track.title || "未知歌曲",
          artist: track.artist || "未知艺术家",
          album: track.album || "",
          artwork: track.coverUrl
            ? [{ src: new URL(track.coverUrl, window.location.href).href }]
            : [],
        });
      } catch {
        session.metadata = null;
      }
    } else {
      session.metadata = null;
    }
  },
  { immediate: true }
);
if (typeof navigator !== "undefined" && navigator.mediaSession) {
  setMediaSessionAction("play", () => toggle());
  setMediaSessionAction("pause", () => audio.value?.pause());
  setMediaSessionAction("previoustrack", () => next(-1));
  setMediaSessionAction("nexttrack", () => next(1));
  setMediaSessionAction("seekto", ({ seekTime }) => seek(seekTime));
  setMediaSessionAction("seekbackward", ({ seekOffset = 10 }) => seek(position.value - seekOffset));
  setMediaSessionAction("seekforward", ({ seekOffset = 10 }) => seek(position.value + seekOffset));
}
watch(
  audio,
  (_player, previousPlayer) => {
    if (previousPlayer) releaseAudioAnalyzer(previousPlayer);
  },
  { flush: "post" }
);
// 封面主色：每首歌不同，驱动主题背景叠加层
const accentColor = ref(null);
let accentRequest = 0;
watch(
  () => current.value?.coverUrl,
  async (cover) => {
    const request = ++accentRequest;
    const accent = await coverAccentColor(cover || "/cover-default.png");
    if (request === accentRequest) accentColor.value = accent;
  },
  { immediate: true }
);
const reportedDurations = new Map();
function updateDuration() {
  const value = Number.isFinite(audio.value?.duration) ? audio.value.duration : 0;
  duration.value = value;
  if (audio.value) audio.value.volume = volume.value;
  const id = current.value?.id;
  if (!id || value <= 0) return;
  const known = current.value.duration;
  current.value.duration = value;
  const track = catalog.value.tracks.find((t) => t.id === id);
  if (track) track.duration = value;
  if (
    !library ||
    (known && Math.abs(known - value) <= 0.5) ||
    reportedDurations.get(id) === value
  )
    return;
  reportedDurations.set(id, value);
  api(`/duration/${id}`, {
    method: "PUT",
    body: JSON.stringify({ duration: value }),
  }).catch(() => {
    reportedDurations.delete(id);
  });
}
function syncViewport() {
  syncDevice();
  document.documentElement.style.setProperty(
    "--viewport-height",
    `${window.visualViewport?.height || innerHeight}px`
  );
}
watch(
  playerOpen,
  (value) => {
    document.documentElement.classList.toggle("lyric-page-open", value);
  },
  { immediate: true }
);
function wakeCursor() {
  clearTimeout(cursorTimer);
  cursorHidden.value = false;
  if (
    immersive.value &&
    !topVisible.value &&
    !bottomVisible.value &&
    !settingsOpen.value &&
    !queueOpen.value
  ) {
    cursorTimer = setTimeout(() => {
      cursorHidden.value = true;
    }, 2000);
  }
}
watch([immersive, topVisible, bottomVisible, settingsOpen, queueOpen], wakeCursor);
function toast(text) {
  message.value = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    message.value = "";
  }, 5000);
}
function persist(key, value) {
  try {
    savePreference(key, value);
  } catch {
    toast("当前浏览器无法保存偏好，设置仍在本次播放中有效");
  }
}
watch(
  appearanceOverrides,
  (value) => {
    persist("appearance", value);
    persist("appearanceVersion", 2);
  },
  { deep: true }
);
watch(volume, (value) => {
  if (audio.value) audio.value.volume = value;
  persist("volume", value);
});
watch(mode, (value) => persist("mode", value));

// 主题设置按主题分别保存：{ [themeId]: { ...settings } }
// 图片类设置体积很大，正文存 IndexedDB，localStorage 只留一个占位标记，
// 否则一次上传就可能写满配额，让整份主题设置都存不下来。
const THEME_ASSET_MARK = "@asset";
const isThemeAsset = (value) =>
  typeof value === "string" && value.startsWith("data:image/");

function themeSettingsStore() {
  const raw = readPreference("themeSettingsByTheme", {});
  return raw && typeof raw === "object" ? raw : {};
}
function fillThemeSettings(themeIdValue) {
  const overrides = getThemeOverrides(themeIdValue);
  const saved = themeSettingsStore()[themeIdValue] || {};
  const filled = {};
  for (const setting of getThemeAdjustableSettings(themeIdValue)) {
    filled[setting.key] =
      saved[setting.key] !== undefined
        ? saved[setting.key]
        : overrides[setting.key] ?? setting.default;
  }
  // 升级旧版默认自动写入的 visualizationType: 'wave'，保持默认主题默认不显示音频可视化
  if (
    themeIdValue === "default" &&
    !saved._visualizationUserSet &&
    filled.visualizationType === "wave"
  ) {
    filled.visualizationType = "none";
  }
  if (saved._visualizationUserSet) {
    filled._visualizationUserSet = true;
  }
  return filled;
}
// 把占位标记换回 IndexedDB 里的真实图片
async function hydrateThemeSettings(values, themeIdValue) {
  const keys = Object.keys(values).filter(
    (key) => values[key] === THEME_ASSET_MARK
  );
  if (!keys.length) return values;
  const hydrated = { ...values };
  for (const key of keys) {
    try {
      hydrated[key] = (await asset(`theme:${themeIdValue}:${key}`)) || "";
    } catch {
      hydrated[key] = "";
    }
  }
  return hydrated;
}
function setPersonalTheme(value) {
  const valid = findTheme(value).id;
  themeId.value = valid;
  persist("theme", valid);
  // 每个主题保留各自的设置，切换回来时恢复上次的自定义
  const filled = fillThemeSettings(valid);
  themeSettings.value = filled;
  updateThemeSetting({});
  hydrateThemeSettings(filled, valid).then((hydrated) => {
    if (themeId.value === valid) themeSettings.value = hydrated;
  });
}
function updateThemeSetting(patch = {}) {
  const extra = {};
  if ("visualizationType" in patch) extra._visualizationUserSet = true;
  if ("backgroundColor" in patch && !("albumAutoColor" in patch)) {
    extra.albumAutoColor = false;
  }
  themeSettings.value = { ...themeSettings.value, ...patch, ...extra };
  // 图片存入 IndexedDB；其余设置同步写 localStorage
  const stored = { ...themeSettings.value };
  for (const [key, value] of Object.entries(stored)) {
    if (!isThemeAsset(value)) continue;
    stored[key] = THEME_ASSET_MARK;
    if (key in patch) {
      asset(`theme:${themeId.value}:${key}`, value).catch(() => {});
    }
  }
  const store = themeSettingsStore();
  store[themeId.value] = stored;
  persist("themeSettingsByTheme", store);
  // 背景参数仍需镜像到 visualSettings，供旧的封面菜单读取
  const backgroundPatch = {};
  if ("backgroundBlur" in patch) backgroundPatch.blur = patch.backgroundBlur;
  if ("backgroundBrightness" in patch) backgroundPatch.brightness = patch.backgroundBrightness;
  if ("backgroundOpacity" in patch) backgroundPatch.opacity = patch.backgroundOpacity;
  if (Object.keys(backgroundPatch).length) {
    visualSettings.value = { ...visualSettings.value, ...backgroundPatch };
  }
}
function replaceTrack(track) {
  const index = catalog.value.tracks.findIndex((t) => t.id === track.id);
  if (!track.duration)
    track = {
      ...track,
      duration:
        catalog.value.tracks[index]?.duration ||
        (current.value?.id === track.id ? current.value.duration : undefined),
    };
  if (index >= 0) catalog.value.tracks[index] = track;
  if (current.value?.id === track.id) current.value = { ...current.value, ...track };
  queue.value = queue.value.map((t) => (t.id === track.id ? track : t));
}
function hydrateLyrics(track) {
  if (!library || !track?.id || track.lyrics !== undefined) return;
  if (!lyricRequests.has(track.id)) {
    lyricRequests.set(
      track.id,
      api(`/lyrics/${track.id}`)
        .then((result) => {
          const target = catalog.value.tracks.find((item) => item.id === track.id);
          if (target) replaceTrack({ ...target, lyrics: result.lyrics || "" });
        })
        .catch(() => {})
        .finally(() => lyricRequests.delete(track.id))
    );
  }
  return lyricRequests.get(track.id);
}
async function loadCatalog(refresh = false) {
  if (pendingLoad) return pendingLoad;
  pendingLoad = fetchCatalog(refresh).finally(() => {
    pendingLoad = null;
  });
  return pendingLoad;
}
async function fetchCatalog(refresh = false) {
  loading.value = true;
  error.value = "";
  try {
    catalog.value = await api(`/catalog${refresh ? "?refresh=1" : ""}`);
    if (current.value) {
      const updated = catalog.value.tracks.find((t) => t.id === current.value.id);
      if (updated) {
        replaceTrack({ ...current.value, ...updated });
        await hydrateLyrics(updated);
      }
    }
    if (adminAuthenticated.value) hydrateCovers();
    watchCatalogRefresh();
  } catch (reason) {
    error.value = reason.message;
  } finally {
    loading.value = false;
  }
}
async function watchCatalogRefresh() {
  clearTimeout(catalogPoll);
  try {
    const state = await api("/catalog-state");
    if (disposed) return;
    catalogRefreshing.value = state.refreshing;
    if (!state.refreshing) catalog.value.warnings = state.warnings || [];
    if (state.refreshing) catalogPoll = setTimeout(watchCatalogRefresh, 2000);
    else if (state.updatedAt !== catalog.value.updatedAt ||
      state.contentRevision !== catalog.value.contentRevision || state.date !== catalog.value.date)
      catalogPoll = setTimeout(() => loadCatalog(), 100);
    else if (!document.hidden) catalogPoll = setTimeout(watchCatalogRefresh, 60_000);
  } catch {
    /* Retain the current snapshot while offline. */
  }
}
function resumeCatalog() {
  if (!document.hidden && !pendingLoad && !disposed) watchCatalogRefresh();
}
let hydrating = false;
async function hydrateCovers() {
  if (hydrating || !adminAuthenticated.value) return;
  hydrating = true;
  const albums = catalog.value.albums.filter((a) => a.metadataNeedsRefresh);
  let cursor = 0,
    failed = 0;
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      while (!disposed && cursor < albums.length) {
        const album = albums[cursor++],
          track = catalog.value.tracks.find((t) => t.albumId === album.id);
        if (!track) continue;
        try {
          const updated = await api(`/metadata/${track.id}`, {
            method: "POST",
            body: JSON.stringify({ coverOnly: true }),
          });
          replaceTrack(updated);
          if (updated.metadataUnavailable) {
            failed += 1;
            cursor = albums.length;
          }
          if (updated.coverUrl) {
            album.coverUrl = updated.coverUrl;
            catalog.value.tracks
              .filter((t) => t.albumId === album.id && !t.coverUrl)
              .forEach((t) => {
                t.coverUrl = updated.coverUrl;
              });
          }
        } catch (reason) {
          failed += 1;
          if (reason.networkError || reason.status >= 500) cursor = albums.length;
        }
      }
    })
  );
  hydrating = false;
  if (failed) toast("部分专辑封面暂未匹配，可在设置中选择版本或上传封面");
}
async function selectTrack(track, tracks = queue.value) {
  if (!track) return;
  if (tracks !== queue.value) nextUp.value = [];
  else nextUp.value = nextUp.value.filter((id) => id !== track.id);
  const request = ++playRequest;
  if (library && (track.id !== current.value?.id || audio.value?.ended)) {
    // A media element routed through Web Audio cannot play a CORS-restricted redirect.
    if (usingLibraryStream.value && !needsAnalyzedStream.value) audioGeneration.value++;
    streamTrackId.value = needsAnalyzedStream.value ? track.id : null;
  }
  queue.value = tracks.length ? [...tracks] : [track];
  current.value = track;
  hydrateLyrics(track);
  position.value = 0;
  duration.value = 0;
  playbackError.value = "";
  queueOpen.value = false;
  loadVisualSettings(track);
  if (library && adminAuthenticated.value) {
    metadataLoading.value = track.id;
    api(`/metadata/${track.id}`, { method: "POST", body: "{}" })
      .then((updated) => {
        replaceTrack(updated);
        if (updated.metadataError && current.value?.id === track.id)
          toast(updated.metadataError);
      })
      .catch((reason) => {
        if (current.value?.id === track.id) toast(reason.message);
      })
      .finally(() => {
        if (metadataLoading.value === track.id) metadataLoading.value = "";
      });
  }
  try {
    await nextTick();
    if (request !== playRequest) return;
    audio.value.volume = volume.value;
    await audio.value.play();
  } catch (reason) {
    if (request === playRequest && reason.name !== "AbortError")
      playbackError.value = "播放未启动，请点击播放重试";
  }
}
// 曲目级只保存自定义封面；背景参数统一由主题设置管理，避免两套值互相覆盖。
async function loadVisualSettings(track) {
  if (!track?.id) {
    visualSettings.value = { ...visualSettings.value, cover: "" };
    return;
  }
  try {
    const saved = (await asset(`blue-bloom:${track.id}`)) || {};
    visualSettings.value = { ...visualSettings.value, cover: saved.cover || "" };
    if (saved.cover && !track.customCover) {
      replaceTrack({ ...track, coverUrl: saved.cover, customCover: true });
    }
  } catch {
    visualSettings.value = { ...visualSettings.value, cover: "" };
  }
}
async function persistVisualSettings(patch = {}) {
  const next = {
    ...visualSettings.value,
    cover:
      patch.cover !== undefined
        ? String(patch.cover || "")
        : String(visualSettings.value.cover || ""),
  };
  visualSettings.value = next;
  // 旧封面菜单里的背景滑块与主题设置表达同一组参数，直接写入主题设置
  const mirrored = {};
  if (patch.blur !== undefined) mirrored.backgroundBlur = Number(patch.blur);
  if (patch.brightness !== undefined) mirrored.backgroundBrightness = Number(patch.brightness);
  if (patch.opacity !== undefined) mirrored.backgroundOpacity = Number(patch.opacity);
  if (Object.keys(mirrored).length) updateThemeSetting(mirrored);
  if (current.value?.id) await asset(`blue-bloom:${current.value.id}`, next);
}
async function saveVisualCover(dataUrl, albumCover = false) {
  if (!dataUrl || !current.value) return;
  const target = current.value;
  editingId.value = target.id;
  await task(async () => {
    if (!library || adminAuthenticated.value) {
      await customize({ cover: dataUrl, albumCover });
      await persistVisualSettings({ cover: "" });
    } else {
      await persistVisualSettings({ cover: dataUrl });
      replaceTrack({ ...target, coverUrl: dataUrl, customCover: true });
      settingsStatus.value = "已保存，正在播放的页面已同步更新";
    }
  });
}
async function resetVisualArtwork() {
  if (!current.value) return;
  const target = current.value;
  editingId.value = target.id;
  await task(async () => {
    await persistVisualSettings({ cover: "" });
    if (!library || adminAuthenticated.value) {
      await customize({ cover: null });
    } else {
      const fresh = await api("/catalog");
      catalog.value = fresh;
      const restored = fresh.tracks.find((t) => t.id === target.id);
      if (restored) replaceTrack(restored);
      settingsStatus.value = "已恢复默认封面";
    }
  });
}
async function toggle() {
  if (!current.value) {
    if (catalog.value.tracks.length)
      await selectTrack(catalog.value.tracks[0], catalog.value.tracks);
    return;
  }
  try {
    if (audio.value.paused) {
      if (audio.value.error) audio.value.load();
      await audio.value.play();
      playbackError.value = "";
    } else audio.value.pause();
  } catch {
    playbackError.value = "播放失败，请重试或切换歌曲";
  }
}
function seek(value) {
  if (audio.value && Number.isFinite(value)) {
    const target = Math.max(0, Math.min(duration.value || value, value));
    try {
      audio.value.currentTime = target;
    } catch {
      /* Ignore DOMException if media is not yet seekable */
    }
    position.value = target;
  }
}
function next(direction = 1) {
  if (!queue.value.length) return;
  if (direction === 1 && nextUp.value.length) {
    const id = nextUp.value.shift();
    const track = queue.value.find((item) => item.id === id);
    if (track) {
      selectTrack(track);
      return;
    }
  }
  const index = queue.value.findIndex((t) => t.id === current.value?.id);
  let target = (index + direction + queue.value.length) % queue.value.length;
  if (mode.value === "shuffle" && queue.value.length > 1)
    target =
      (index + 1 + Math.floor(Math.random() * (queue.value.length - 1))) %
      queue.value.length;
  selectTrack(queue.value[target]);
}
function ended() {
  if (mode.value === "single" && library) selectTrack(current.value);
  else if (queue.value.length > 1 || mode.value === "list") next();
  else playing.value = false;
}
function cycleMode() {
  const modes = ["list", "single", "shuffle"];
  mode.value = modes[(modes.indexOf(mode.value) + 1) % modes.length];
  toast(modeLabel.value);
}
function toggleShuffleMode() {
  mode.value = mode.value === "shuffle" ? "list" : "shuffle";
  toast(modeLabel.value);
}
function cycleRepeatMode() {
  mode.value = mode.value === "single" ? "list" : "single";
  toast(modeLabel.value);
}
function toggleMute() {
  if (volume.value) {
    lastVolume = volume.value;
    volume.value = 0;
  } else volume.value = lastVolume || 0.85;
}
async function favorite(track = current.value) {
  if (!track) return;
  try {
    if (library)
      replaceTrack(
        await api(`/favorites/${track.id}`, {
          method: "PUT",
          body: JSON.stringify({ favorite: !track.favorite }),
        })
      );
    else {
      current.value.favorite = !current.value.favorite;
      persist(`favorite:${track.id}`, current.value.favorite);
    }
  } catch (reason) {
    toast(reason.message);
  }
}
function openSettings(track = current.value) {
  editingId.value = track?.id || "";
  settingsStatus.value = "";
  candidates.value = [];
  settingsOpen.value = true;
  topVisible.value = true;
  nextTick(() => document.querySelector(".settings-panel button")?.focus());
}
async function task(action) {
  if (busy.value) return;
  busy.value = true;
  settingsStatus.value = "";
  try {
    await action();
  } catch (reason) {
    settingsStatus.value = reason.message || "操作失败，请重试";
  } finally {
    busy.value = false;
  }
}
async function customize(body) {
  const target = settingsTrack.value;
  if (!target) throw new Error("请先选择一首歌");
  if (library) {
    replaceTrack(
      await api(`/custom/${target.id}`, { method: "PUT", body: JSON.stringify(body) })
    );
    if (body.albumCover) {
      catalog.value = await api("/catalog");
      const updated = catalog.value.tracks.find((t) => t.id === current.value?.id);
      if (updated) replaceTrack(updated);
    }
  } else {
    const saved = (await asset(`track:${target.id}`)) || {};
    for (const key of ["cover", "lyrics"])
      if (key in body) {
        if (body[key] === null) delete saved[key];
        else saved[key] = body[key];
      }
    await asset(`track:${target.id}`, saved);
    current.value = {
      ...current.value,
      coverUrl: saved.cover ?? publicOriginal.value.coverUrl,
      lyrics: saved.lyrics ?? publicOriginal.value.lyrics,
    };
  }
  if ("cover" in body && current.value?.id === target.id) {
    await persistVisualSettings({ cover: "" });
    // 强制重新计算封面主色
    const request = ++accentRequest;
    const accent = await coverAccentColor(current.value.coverUrl || "/cover-default.png");
    if (request === accentRequest) accentColor.value = accent;
  }
  settingsStatus.value = "已保存，正在播放的页面已同步更新";
}
function uploadCover(file, albumCover) {
  task(async () => {
    if (
      file.size > 5 * 1024 * 1024 ||
      !["image/png", "image/jpeg", "image/webp"].includes(file.type)
    )
      throw new Error("请选择 5 MB 以内的 JPG、PNG 或 WebP");
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    await customize({ cover: canvas.toDataURL("image/webp", 0.9), albumCover });
  });
}
function uploadLyrics(file) {
  task(async () => {
    if (file.size > 500_000) throw new Error("歌词文件不能超过 500 KB");
    const bytes = await file.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(bytes);
    if (text.includes("\ufffd")) text = new TextDecoder("gb18030").decode(bytes);
    await customize({ lyrics: text });
  });
}
async function registerFont(descriptor, bytes) {
  const family = `sky-font-${descriptor.id}`;
  const face = new FontFace(family, bytes);
  await face.load();
  document.fonts.add(face);
  if (!fonts.value.some((f) => f.id === descriptor.id))
    fonts.value.push({ ...descriptor, family: `"${family}", "OPPO Sans", sans-serif` });
}
function uploadFont(file) {
  task(async () => {
    if (file.size > 64 * 1024 * 1024 || !/\.(ttf|otf|woff2)$/i.test(file.name))
      throw new Error("请选择 64 MB 以内的 TTF、OTF 或 WOFF2 字体");
    const bytes = await file.arrayBuffer();
    let id;
    if (globalThis.crypto?.subtle?.digest) {
      id = [...new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes))]
        .map((n) => n.toString(16).padStart(2, "0"))
        .join("");
    } else {
      let hash = 2166136261;
      for (const byte of new Uint8Array(bytes)) {
        hash ^= byte;
        hash = Math.imul(hash, 16777619);
      }
      id = `fnv-${(hash >>> 0).toString(16).padStart(8, "0")}-${bytes.byteLength}`;
    }
    const descriptor = { id, name: file.name.replace(/\.[^.]+$/, "") };
    await registerFont(descriptor, bytes);
    await asset(`font:${id}`, bytes);
    persist(
      "fonts",
      fonts.value.filter((f) => f.id !== "oppo").map(({ id, name }) => ({ id, name }))
    );
    pageFont.value = id;
    settingsStatus.value = "字体已导入并应用，可选择设为默认";
  });
}
function searchMetadata(query) {
  task(async () => {
    candidates.value = await api(
      `/matches/${settingsTrack.value.id}?q=${encodeURIComponent(query)}`
    );
    settingsStatus.value = candidates.value.length
      ? "请选择正确的歌曲版本"
      : "未找到匹配歌曲";
  });
}
function matchMetadata(candidateId) {
  task(async () => {
    const updated = await api(`/metadata/${settingsTrack.value.id}`, {
      method: "POST",
      body: JSON.stringify({ candidateId }),
    });
    replaceTrack(updated);
    settingsStatus.value =
      updated.metadataError ||
      updated.coverError ||
      "已更新匹配资料；自定义上传内容仍优先显示";
  });
}
function saveMeting(value) {
  task(async () => {
    catalog.value.settings = await api("/meting", {
      method: "PUT",
      body: JSON.stringify(value),
    });
    await loadCatalog();
    if (current.value)
      replaceTrack(
        await api(`/metadata/${current.value.id}`, { method: "POST", body: "{}" })
      );
    settingsStatus.value = "接口已保存，音乐资料已重新匹配";
  });
}
async function checkAdminSession() {
  try {
    const session = await api("/admin-session");
    adminAuthenticated.value = Boolean(session.authenticated);
    if (adminAuthenticated.value) catalog.value.settings = await api("/meting");
  } catch {
    adminAuthenticated.value = false;
  }
}
async function loginAdmin() {
  if (adminBusy.value) return;
  adminBusy.value = true;
  adminError.value = "";
  try {
    await api("/admin-login", {
      method: "POST",
      body: JSON.stringify({ password: adminPasswordInput.value }),
    });
    adminAuthenticated.value = true;
    adminPasswordInput.value = "";
    catalog.value.settings = await api("/meting");
    accountOpen.value = false;
    if (catalog.value.albums.some((album) => album.metadataNeedsRefresh)) hydrateCovers();
  } catch (reason) {
    adminError.value = reason.message || "登录失败，请稍后重试";
  } finally {
    adminBusy.value = false;
  }
}
async function logoutAdmin() {
  if (adminBusy.value) return;
  adminBusy.value = true;
  adminError.value = "";
  try {
    await api("/admin-logout", { method: "POST", body: "{}" });
    adminAuthenticated.value = false;
    catalog.value.settings = {};
    accountOpen.value = false;
    candidates.value = [];
  } catch (reason) {
    adminError.value = reason.message || "退出失败，请重试";
  } finally {
    adminBusy.value = false;
  }
}
function expireAdminSession() {
  adminAuthenticated.value = false;
  catalog.value.settings = {};
  candidates.value = [];
  if (settingsOpen.value) settingsStatus.value = "管理员会话已过期，匹配与接口设置已锁定";
}
async function toggleImmersive() {
  if (!current.value) return;
  playerOpen.value = true;
  immersive.value = !immersive.value;
  topVisible.value = false;
  bottomVisible.value = false;
  document.activeElement?.blur?.();
  if (immersive.value) {
    try {
      await document.documentElement.requestFullscreen?.();
    } catch {
      /* CSS fullscreen fallback. */
    }
  } else if (document.fullscreenElement) await document.exitFullscreen();
}
async function closePlayer() {
  if (immersive.value) await toggleImmersive();
  playerOpen.value = false;
}
function reveal(event) {
  if (
    !immersive.value ||
    event.pointerType === "touch" ||
    performance.now() - lastTouchAt < 1000
  )
    return;
  wakeCursor();
  const atTop = event.clientY <= 76,
    atBottom = event.clientY >= innerHeight - 125;
  if (atTop) {
    clearTimeout(topTimer);
    topTimer = null;
    topVisible.value = true;
  } else if (!topTimer)
    topTimer = setTimeout(() => {
      topVisible.value = false;
      topTimer = null;
    }, 180);
  if (atBottom) {
    clearTimeout(bottomTimer);
    bottomTimer = null;
    bottomVisible.value = true;
  } else if (!bottomTimer)
    bottomTimer = setTimeout(() => {
      bottomVisible.value = false;
      bottomTimer = null;
    }, 180);
}
function dismissVolume(event) {
  if (!event.target.closest(".volume-control,.main-miniplayer__volume"))
    volumeOpen.value = false;
}
function leaveControls(event) {
  if (event?.pointerType === "touch" || performance.now() - lastTouchAt < 1000) return;
  clearTimeout(topTimer);
  clearTimeout(bottomTimer);
  topTimer = setTimeout(() => {
    topVisible.value = false;
    topTimer = null;
  }, 180);
  bottomTimer = setTimeout(() => {
    bottomVisible.value = false;
    bottomTimer = null;
  }, 180);
}
function touchControls(event) {
  if (event.pointerType !== "touch") wakeCursor();
}
function handleSurfaceTap() {
  if (!immersive.value) return;
  lastTouchAt = performance.now();
  clearTimeout(topTimer);
  topTimer = null;
  clearTimeout(bottomTimer);
  bottomTimer = null;
  clearTimeout(touchTimer);
  topVisible.value = bottomVisible.value = !bottomVisible.value;
  scheduleTouchHide();
}
function scheduleTouchHide() {
  clearTimeout(touchTimer);
  if (
    !immersive.value ||
    settingsOpen.value ||
    queueOpen.value ||
    volumeOpen.value
  )
    return;
  touchTimer = setTimeout(() => {
    topVisible.value = bottomVisible.value = false;
  }, 5000);
}
watch([settingsOpen, queueOpen, volumeOpen], () => {
  if (lastTouchAt && performance.now() - lastTouchAt < 60_000) {
    if (immersive.value) topVisible.value = bottomVisible.value = true;
    scheduleTouchHide();
  }
});
function fullscreenChanged() {
  if (!document.fullscreenElement) immersive.value = false;
}
function keydown(event) {
  if (event.key === "Escape") {
    if (settingsOpen.value) settingsOpen.value = false;
    else if (queueOpen.value) queueOpen.value = false;
    else if (immersive.value) toggleImmersive();
    else if (playerOpen.value) closePlayer();
    return;
  }
  if (settingsOpen.value) {
    if (event.key === "Tab") {
      const items = [
        ...document.querySelectorAll(
          ".settings-panel button:not(:disabled), .settings-panel input:not(:disabled):not([type=file]), .settings-panel select:not(:disabled)"
        ),
      ].filter((e) => e.offsetParent !== null);
      const index = items.indexOf(document.activeElement);
      if (
        (event.shiftKey && index <= 0) ||
        (!event.shiftKey && index === items.length - 1)
      ) {
        event.preventDefault();
        items[event.shiftKey ? items.length - 1 : 0]?.focus();
      }
    }
    return;
  }
  if (event.target.closest("input,select,textarea,button,a,[contenteditable]")) return;
  if (event.code === "Space") {
    event.preventDefault();
    toggle();
  }
  if (event.key.toLowerCase() === "f") toggleImmersive();
  if (event.key === "ArrowRight") seek(position.value + 5);
  if (event.key === "ArrowLeft") seek(position.value - 5);
}
onMounted(async () => {
  disposeTouchSurface = bindTouchSurface(touchRoot.value, { onTap: handleSurfaceTap });
  window.addEventListener("sky-admin-expired", expireAdminSession);
  window.addEventListener("keydown", keydown);
  document.addEventListener("fullscreenchange", fullscreenChanged);
  syncViewport();
  window.visualViewport?.addEventListener("resize", syncViewport);
  window.addEventListener("resize", syncViewport);
  // LRC timing needs accuracy, not a reactive update at every display frame.
  clockFrame = setInterval(() => {
    if (audio.value && !audio.value.paused && !document.hidden)
      position.value = audio.value.currentTime;
  }, 100);
  try {
    const response = await fetch("/api/v1/player-settings");
    if (response.ok)
      websiteAppearance.value = {
        ...appearanceDefaults,
        ...(await response.json()).appearance,
      };
    if (personalTheme == null && websiteAppearance.value.themeId)
      themeId.value = findTheme(websiteAppearance.value.themeId).id;
  } catch {
    /* Offline pages retain built-in defaults and personal preferences. */
  }
  // 首次进入：从按主题存储里恢复当前主题的可调项，缺失的用默认值补齐
  themeSettings.value = await hydrateThemeSettings(
    fillThemeSettings(themeId.value),
    themeId.value
  );
  updateThemeSetting({});
  for (const font of readPreference("fonts", [])) {
    try {
      await registerFont(font, await asset(`font:${font.id}`));
    } catch {
      /* OPPO Sans fallback. */
    }
  }
  if (library) {
    await checkAdminSession();
    await loadCatalog();
    if (!disposed) document.addEventListener("visibilitychange",resumeCatalog);
    return;
  }
  try {
    const id = location.pathname.split("/").filter(Boolean).at(-1);
    const response = await fetch(`/api/v1/tracks/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error("歌曲不存在或已过期，请重新点歌");
    const track = await response.json();
    publicOriginal.value = track;
    let custom = {};
    try {
      custom = (await asset(`track:${id}`)) || {};
    } catch {
      /* Optional IndexedDB. */
    }
    current.value = {
      ...track,
      coverUrl: custom.cover ?? track.coverUrl,
      lyrics: custom.lyrics ?? track.lyrics,
      favorite: readPreference(`favorite:${id}`, false),
    };
    await loadVisualSettings(current.value);
    queue.value = [current.value];
  } catch (reason) {
    error.value = reason.message;
  } finally {
    loading.value = false;
  }
});
onBeforeUnmount(() => {
  disposeTouchSurface();
  if (playbackPositionFrame) cancelAnimationFrame(playbackPositionFrame);
  playbackPositionFrame = 0;
  disposed = true;
  clearInterval(clockFrame);
  clearTimeout(topTimer);
  clearTimeout(bottomTimer);
  clearTimeout(touchTimer);
  clearTimeout(toastTimer);
  clearTimeout(cursorTimer);
  clearTimeout(catalogPoll);
  document.removeEventListener("visibilitychange",resumeCatalog);
  window.removeEventListener("keydown", keydown);
  window.removeEventListener("sky-admin-expired", expireAdminSession);
  document.removeEventListener("fullscreenchange", fullscreenChanged);
  window.visualViewport?.removeEventListener("resize", syncViewport);
  window.removeEventListener("resize", syncViewport);
  document.documentElement.classList.remove("lyric-page-open");
});

(function () {
  // 每行：颜色 + 内容（从上到下 深橘 → 奶白）
  const rows = [
    ["#FF6B1A", "        /\\_____/\\        "],
    ["#FF8324", "       /  o   o  \\       "],
    ["#FF9A3C", "      ( ==  ^  == )      "],
    ["#FFB25C", "       )         (       "],
    ["#FFC97F", "      (           )      "],
    ["#FFE0A8", "     ( (  )   (  ) )     "],
    ["#FFF3D6", "    (__(__)___(__)__)    "],
  ];

  const base = [
    'font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
    "font-size: 14px",
    "line-height: 1.15",
    "font-weight: 700",
    "text-shadow: 0 0 6px rgba(255, 140, 26, 0.35)",
  ].join(";");

  // 一次 log 输出整只猫，每行一个 %c
  console.log(
    rows.map((r) => "%c" + r[1]).join("\n"),
    ...rows.map((r) => `${base};color:${r[0]}`)
  );

  // 附赠一句喵
  console.log(
    "%c  🐱 喵～你发现了隐藏的橘猫！  ",
    "background: linear-gradient(90deg,#FF6B1A,#FFB25C,#FFE0A8);" +
      "color:#3a1a00;font-size:13px;font-weight:700;" +
      "padding:4px 10px;border-radius:6px;"
  );
})();
</script>
<template>
  <main
    ref="touchRoot"
    class="cucat-app modern-shell"
    :data-global-theme="ui.activeTheme.id"
    :class="{
      'library-app': library,
      'default-theme': themeId === 'default',
      [`theme-${activeTheme.id}`]: true,
      'player-open': playerOpen,
      'mod-player-active': playerOpen && Boolean(activeMod),
      immersive,
      'light-effects': lightEffects,
      'prepared-background': backgroundReady,
      'cursor-hidden': cursorHidden,
      'top-controls-visible': topVisible || settingsOpen,
      'bottom-controls-visible': bottomVisible || queueOpen || volumeOpen,
    }"
    :style="bgStyle"
    @pointermove="reveal"
    @pointerleave="leaveControls"
    @pointerdown="touchControls"
    @click="dismissVolume"
  >
    <header v-if="library" v-show="!playerOpen" class="titlebar">
      <div class="top-navigation">
        <button class="icon-button top-back" aria-label="返回主页" @click="backToLibrary">
          <SkyIcon name="back" /></button
        ><label class="global-search"
          ><SkyIcon name="search" /><input
            v-model="globalSearch"
            aria-label="搜索音乐"
            placeholder="搜索歌曲、歌手、专辑"
            @input="searchLibrary" /><button
            v-if="globalSearch"
            class="icon-button"
            aria-label="清空搜索"
            @click="globalSearch = ''"
          >
            <SkyIcon name="close" /></button
        ></label>
      </div>
      <div class="titlebar-actions">
        <button
          class="icon-button account-button"
          aria-label="管理员账户"
          :title="adminAuthenticated ? '管理员账户' : '管理员登录'"
          @click="
            accountOpen = true;
            adminError = '';
          "
        >
          <SkyIcon name="user" /><i v-if="adminAuthenticated" />
        </button>
        <button
          class="icon-button"
          aria-label="打开设置"
          title="设置"
          @click="openSettings()"
        >
          <SkyIcon name="shezhi" />
        </button>
      </div>
    </header>
    <LibraryView
      v-if="library"
      ref="libraryView"
      :inert="playerOpen || undefined"
      :aria-hidden="playerOpen"
      :catalog="catalog"
      :current-id="current?.id"
      :loading="loading"
      :refreshing="catalogRefreshing"
      :error="error"
      :query="globalSearch"
      :active="!playerOpen"
      @clear-search="globalSearch = ''"
      @play="selectTrack"
      @favorite="favorite"
      @settings="openSettings"
      @refresh="loadCatalog(true)"
      @enqueue="enqueue"
      @play-next="playNext"
      @playlists="catalog.playlists = $event"
      @search-artist="globalSearch = $event"
    />
    <section
      v-else
      class="public-track-summary"
      :inert="playerOpen || undefined"
      :aria-hidden="playerOpen"
    >
      <Artwork :cover="current?.coverUrl" :title="current?.title" />
      <h1>{{ current?.title || "正在加载歌曲" }}</h1>
      <p>{{ current?.artist }}</p>
      <button class="primary" :disabled="!current" @click="playerOpen = true">
        打开歌词页
      </button>
    </section>
    <Transition name="player-sheet" appear>
      <section v-if="playerOpen" class="player-sheet">
        <div class="immersive-background">
          <img
            class="blur-cover"
            :src="backgroundImage || current?.coverUrl || '/cover-default.png'"
            alt=""
            referrerpolicy="no-referrer"
          />
          <div class="background-wash" />
        </div>
        <header class="player-header">
          <button
            class="icon-button"
            :aria-label="library ? '返回音乐库' : '收起歌词页'"
            @click="closePlayer"
          >
            <SkyIcon name="xiangxia" />
          </button>
          <div class="player-header-right">
            <a
              v-if="!library && current?.officialUrl"
              class="text-button official-link"
              :href="current.officialUrl"
              target="_blank"
              rel="noreferrer"
              >原音乐平台</a
            ><button
              class="icon-button"
              aria-label="打开设置"
              title="设置"
              @click="openSettings()"
            >
              <SkyIcon name="shezhi" />
            </button>
          </div>
        </header>
        <component
          :is="activeMod.component"
          v-if="activeMod && current"
          :track="current"
          :position="position"
          :duration="duration"
          :playing="playing"
          :immersive="immersive"
          :can-apply-album="library && adminAuthenticated"
          :close-label="library ? '返回音乐库' : '收起歌词页'"
          :volume="volume"
          :audio="audio"
          :analysis="analysis"
          :mode="mode"
          :font="themeId === 'apple-music' ? '' : (activeMod ? effectiveFont : visualFont)"
          :appearance="activeAppearance"
          :settings="visualSettings"
          :theme-settings="themeSettings"
          :accent-color="accentColor"
          @seek="seek"
          @toggle="toggle"
          @previous="next(-1)"
          @next="next(1)"
          @immersive="toggleImmersive"
          @volume-change="volume = $event"
          @cycle-mode="cycleMode"
          @toggle-shuffle="toggleShuffleMode"
          @cycle-repeat="cycleRepeatMode"
          @queue="queueOpen = !queueOpen"
          @favorite="favorite()"
          @settings="openSettings()"
          @close="closePlayer"
          @cover="saveVisualCover"
          @reset="resetVisualArtwork"
          @visual-settings="persistVisualSettings"
        />
        <LyricsStage
          v-else-if="current"
          :track="current"
          :position="position"
          :playing="playing"
          :appearance="activeAppearance"
          :font="effectiveFont"
          :immersive="immersive"
          :theme-id="themeId"
          :loading="metadataLoading === current.id"
          :light-effects="lightEffects"
          :show-cover="themeSettings.albumFrameStyle !== 'hidden'"
          :cover-scale="Number(themeSettings.albumFrameSize ?? 1)"
          :cover-offset-x="Number(themeSettings.coverOffsetX ?? 0)"
          :lyric-offset-x="Number(themeSettings.lyricOffsetX ?? 0)"
          :album-frame-style="themeSettings.albumFrameStyle || 'filmstrip'"
          :values="frequencyData"
          :time-domain="timeDomainData"
          :rms="rms"
          :visualizer="visualizer"
          :visualization-type="themeSettings.visualizationType ?? 'none'"
          :experimental-animation="Boolean(themeSettings.experimentalLyricAnimation)"
          :lyric-blur="Boolean(themeSettings.lyricBlur)"
          @seek="seek"
          @settings="openSettings()"
          @artist="openArtistFromPlayer"
        />
        <div v-else class="page-status">
          <SkyIcon name="headphone" />
          <h2>{{ error || "正在装载音乐…" }}</h2>
          <p v-if="error">请检查链接，或重新发送音乐卡片。</p>
        </div>
      </section>
    </Transition>
    <MainMiniplayer
      v-if="!activeMod"
      :provider="ui.mini"
      :current="current"
      :queue="queue"
      :position="position"
      :duration="duration"
      :playing="playing"
      :mode="mode"
      :mode-label="modeLabel"
      :queue-open="queueOpen"
      :player-open="playerOpen"
      :immersive="immersive"
      :library="library"
      :playback-error="playbackError"
      :volume="volume"
      :volume-open="volumeOpen"
      :is-phone="isPhone"
      @open="openFromMini"
      @open-track="playerOpen = true"
      @artist="openArtistFromPlayer"
      @favorite="favorite()"
      @seek="seek"
      @cycle-mode="cycleMode"
      @previous="next(-1)"
      @toggle="toggle"
      @next="next(1)"
      @queue-toggle="queueOpen = !queueOpen"
      @lyric-toggle="playerOpen ? closePlayer() : (playerOpen = true)"
      @immersive="toggleImmersive"
      @toggle-volume="volumeOpen = !volumeOpen"
      @volume-change="volume = $event"
    />
    <template v-else>
      <footer class="mini-player" @click="openFromMini">
      <input
        class="seek-rail"
        type="range"
        min="0"
        :max="duration || 0"
        step="0.1"
        :value="position"
        :disabled="!duration"
        :style="{ '--progress': `${duration ? (position / duration) * 100 : 0}%` }"
        aria-label="播放进度"
        @input="seek(Number($event.target.value))"
      />
      <div class="mini-body">
        <div class="mini-song">
          <div
            class="mini-track"
            :class="{ disabled: !current }"
            role="button"
            tabindex="0"
            aria-label="打开歌词页"
            @click="current && (playerOpen = true)"
            @keydown.enter="current && (playerOpen = true)"
          >
            <Artwork
              :cover="current?.coverUrl"
              :title="current?.title"
              :playing="playing"
              disc
              /><span class="mini-track-meta"
              ><strong>{{ current?.title || "选择一首，开始聆听" }}</strong
              ><button
                class="mini-artist-link"
                :disabled="!current?.artist"
                @click.stop="openArtistFromPlayer(current?.artist)"
              >{{ current?.artist || "你的私人音乐收藏" }}</button
              ><em v-if="playbackError">{{ playbackError }}</em></span
            >
          </div
          ><button
            class="icon-button heart"
            :class="{ liked: current?.favorite }"
            :disabled="!current"
            aria-label="喜欢当前歌曲"
            :aria-pressed="Boolean(current?.favorite)"
            @click="favorite()"
          >
            <SkyIcon name="heart" />
          </button>
        </div>
        <div class="transport">
          <button
            class="icon-button mode-button"
            :title="modeLabel"
            :aria-label="modeLabel"
            @click="cycleMode"
          >
            <SkyIcon
              :name="mode === 'shuffle' ? 'random' : 'xunhuan'"
              :single="mode === 'single'"
            />
          </button>
          <button
            class="icon-button previous-button"
            :disabled="!queue.length"
            aria-label="上一首"
            @click="next(-1)"
          >
            <SkyIcon name="previous" /></button
          ><button
            class="play-button"
            :aria-label="playing ? '暂停' : '播放'"
            @click="toggle"
          >
            <SkyIcon :name="playing ? 'pause' : 'play'" /></button
          ><button
            class="icon-button next-button"
            :disabled="!queue.length"
            aria-label="下一首"
            @click="next(1)"
          >
            <SkyIcon name="next" />
          </button>
          <button
            class="icon-button queue-toggle"
            aria-label="播放列表"
            :aria-expanded="queueOpen"
            @click="queueOpen = !queueOpen"
          >
            <SkyIcon name="playlist" />
          </button>
        </div>
        <div class="mini-extras">
          <button
            class="icon-button mobile-mode"
            :title="modeLabel"
            :aria-label="modeLabel"
            @click="cycleMode"
          >
            <SkyIcon
              :name="mode === 'shuffle' ? 'random' : 'xunhuan'"
              :single="mode === 'single'"
            /></button
          ><span class="time-display"
            >{{ fmt(position) }} <i>/</i> {{ fmt(duration) }}</span
          ><button
            class="icon-button lyric-toggle"
            :disabled="!current"
            aria-label="显示歌词"
            @click="playerOpen ? closePlayer() : (playerOpen = true)"
          >
            词</button
          ><button
            class="icon-button"
            :disabled="!current"
            :aria-label="immersive ? '取消全屏' : '沉浸式歌词全屏'"
            :title="immersive ? '取消全屏' : '进入全屏'"
            :aria-pressed="immersive"
            @click="toggleImmersive"
          >
            <SkyIcon :name="immersive ? 'exit-fullscreen' : 'quanping'" />
          </button>
          <div
            class="volume-control"
            :class="{ 'volume-open': volumeOpen }"
            @keydown.esc="volumeOpen = false"
          >
            <button
              class="icon-button"
              :aria-label="isPhone ? '调整音量' : volume ? '静音' : '恢复音量'"
              :aria-expanded="volumeOpen"
              :class="{ muted: !volume }"
              @click="volumeOpen = !volumeOpen"
            >
              <SkyIcon name="shengyin" />
            </button>
            <div class="volume-popover">
              <input
                v-model.number="volume"
                type="range"
                min="0"
                max="1"
                step=".01"
                aria-label="音量"
                :style="{ '--progress': `${volume * 100}%` }"
              />
            </div>
          </div>
          <a
            v-if="!library && current?.downloadUrl"
            class="icon-button download-link"
            :href="current.downloadUrl"
            aria-label="下载歌曲"
            ><SkyIcon name="xiazai"
          /></a>
        </div>
      </div>
      </footer>
    </template>
    <section v-if="queueOpen" class="queue-panel">
      <header>
        <h2>
          播放列表 <small>{{ queue.length }} 首</small>
        </h2>
        <button class="icon-button" aria-label="关闭播放列表" @click.stop="queueOpen = false">
          <SkyIcon name="close" />
        </button>
      </header>
      <div>
        <div
          class="queue-row"
          v-for="track in queue"
          :key="track.id"
          :class="{ selected: track.id === current?.id }"
        >
          <button class="queue-track" @click="selectTrack(track)">
            <Artwork :cover="track.coverUrl" :title="track.title" /><span
              ><strong>{{ track.title }}</strong
              ><small><span class="lyric-artist-link" role="button" tabindex="0" @click.stop="openArtistFromPlayer(track.artist)" @keydown.enter.stop="openArtistFromPlayer(track.artist)">{{ track.artist }}</span></small></span
            ><SkyIcon name="play" />
          </button>
          <button
            class="icon-button"
            :aria-label="`从播放列表移除 ${track.title}`"
            @click.stop="removeQueued(track)"
          >
            <SkyIcon name="shanchu1" />
          </button>
        </div>
        <p v-if="!queue.length">选择一首歌，开始播放。</p>
      </div>
    </section>
    <SettingsPanel
      v-if="settingsOpen"
      :key="editingId"
      :appearance="activeAppearance"
      @update:appearance="themeId === 'apple-music' ? updateAppleLyricAppearance($event) : updateAppearance($event)"
      v-model:page-font="pageFont"
      :fonts="fonts"
      :library="library"
      :admin="adminAuthenticated"
      :track="settingsTrack"
      :meting="catalog.settings"
      :themes="themes"
      :ui="ui"
      @update:global-theme="selectedGlobalThemeId = $event"
      @update:mini-player="selectedMiniId = $event"
      @update:visualizer="selectedVisualizerId = $event"
      :theme-id="themeId"
      :theme-adjustable-settings="currentThemeAdjustableSettings"
      :theme-settings="themeSettings"
      :candidates="candidates"
      :busy="busy"
      :status="settingsStatus"
      @close="settingsOpen = false"
      @reset="resetActiveAppearance"
      @cover="uploadCover"
      @lyrics="uploadLyrics"
      @font="uploadFont"
      @clear="(key, albumCover) => task(() => customize({ [key]: null, albumCover }))"
      @search="searchMetadata"
      @match="matchMetadata"
      @save-meting="saveMeting"
      @update:themeId="setPersonalTheme"
      @update:themeSettings="updateThemeSetting"
    />
    <Transition name="account-dialog">
      <div v-if="accountOpen" class="account-backdrop" @click.self="accountOpen = false">
        <section
          class="account-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-title"
        >
          <button
            class="icon-button account-close"
            aria-label="关闭"
            @click="accountOpen = false"
          >
            <SkyIcon name="close" />
          </button>
          <span class="account-mark"><SkyIcon name="user" /></span>
          <small>CucatMusic · ADMIN</small>
          <h2 id="account-title">
            {{ adminAuthenticated ? "管理员账户" : "管理员登录" }}
          </h2>
          <p>
            {{
              adminAuthenticated
                ? "管理员权限已启用，可以管理曲库匹配与音乐资料接口。"
                : "登录后可管理歌曲匹配、封面和音乐资料接口。"
            }}
          </p>
          <form v-if="!adminAuthenticated" @submit.prevent="loginAdmin">
            <label for="admin-password">管理员密码</label>
            <input
              id="admin-password"
              v-model="adminPasswordInput"
              type="password"
              autocomplete="current-password"
              required
              placeholder="输入管理员密码"
              :disabled="adminBusy"
            />
            <p v-if="adminError" class="account-error" role="alert">{{ adminError }}</p>
            <button
              class="primary account-submit"
              type="submit"
              :disabled="adminBusy || !adminPasswordInput"
            >
              {{ adminBusy ? "正在验证…" : "登录管理账户"
              }}<span v-if="adminBusy" class="account-spinner" />
            </button>
          </form>
          <div v-else class="account-signed-in">
            <span><i />管理员已登录</span>
            <p v-if="adminError" class="account-error" role="alert">{{ adminError }}</p>
            <button class="secondary" :disabled="adminBusy" @click="logoutAdmin">
              {{ adminBusy ? "正在退出…" : "退出管理员账户" }}
            </button>
          </div>
          <small class="account-footnote">个人歌词与歌词外观仍保存在你的音乐库中</small>
        </section>
      </div>
    </Transition>
    <div v-if="message" class="toast" role="status">{{ message }}</div>
    <audio
      :key="audioGeneration"
      :data-audio-mode="usingLibraryStream ? 'analyzed' : 'native'"
      ref="audio"
      playsinline
      webkit-playsinline
      :loop="mode === 'single' && !(usingLibraryStream && !needsAnalyzedStream)"
      preload="metadata"
      @play="handlePlaybackChange(true)"
      @pause="handlePlaybackChange(false)"
      @timeupdate="position = audio.currentTime"
      @loadedmetadata="updateDuration"
      @durationchange="updateDuration"
      @ended="ended"
      @error="playbackError = '音频加载失败，请重试；当前浏览器可能不支持此音频格式'"
    />
  </main>
</template>
