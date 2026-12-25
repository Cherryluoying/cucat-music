import crypto from "node:crypto";
import { calendarDate, createCuration, validateTrackIds } from "./curation.ts";
import { registerCommunity } from "./community.ts";
import path from "node:path";
import {
  gzipSync
} from 'node:zlib';
import {
  createCollections
} from './collections.ts';
import {
  createArtworkCache
} from '../../data/cache/artwork-cache.ts';
import {
  createStorageAdapter,
  readSmall,
  storageIdentity
} from '../../data/storage-adapters/index.ts';
import {
  createDeploymentSettings
} from './deployment-settings.ts';
import {
  appearanceDefaults,
  validateAppearance
} from '../../shared/appearance.ts';
import {
  validateSourceUrl
} from "./security.ts";
import {
  coverValue,
  homepageDefaults,
  validateHomepage
} from './homepage.ts';
import {
  saveLibraryCatalog,
  loadLibraryCatalog,
  hasLibraryCatalog,
} from '../../data/repositories/store.ts';

const AUDIO = /\.(flac|mp3|m4a|aac|ogg|opus|wav|ape|wma)$/i;
const IMAGE = /\.(png|jpe?g|webp)$/i;
const LYRIC = /\.(lrc|srt|txt)$/i;
const idFor = (value) => crypto.createHash("sha256").update(value).digest("hex").slice(0, 24);
const normalize = (value) => String(value).toLowerCase().replace(/[\s·・_（）()\-]/g, "");
export const DEFAULT_LDDC_API = 'https://api.cucor.cn/music/';
export const DEFAULT_METING_API = 'https://api.qijieya.cn/meting/';
export const DEFAULT_METING_SOURCE = 'kugou';
export const DEFAULT_LYRIC_LANGS = Object.freeze(['roma', 'orig', 'ts']);
const oldDefaults = new Set(['https://api.moeyao.cn/meting/', 'https://musicapi.chuyel.top/meting/api']);

const PLATFORM_SOURCE_ALIAS = Object.freeze({
  tencent: 'tencent',
  qq: 'tencent',
  qm: 'tencent',
  QM: 'tencent',
  kugou: 'kugou',
  kg: 'kugou',
  KG: 'kugou',
  netease: 'netease',
  ne: 'netease',
  NE: 'netease',
  lrclib: 'lrclib',
  LRCLIB: 'lrclib',
  kuwo: 'kuwo',
});

const LDDC_SOURCE_MAP = Object.freeze({
  tencent: 'QM',
  kugou: 'KG',
  netease: 'NE',
  lrclib: 'LRCLIB',
});

const METING_COVER_SOURCE_MAP = Object.freeze({
  tencent: 'tencent',
  kugou: 'kugou',
  netease: 'netease',
  lrclib: 'tencent',
  kuwo: 'kuwo',
});

export function normalizePlatformSource(source) {
  return PLATFORM_SOURCE_ALIAS[String(source || '').trim()] || '';
}

export function lddcSourceFor(source) {
  const normalized = normalizePlatformSource(source);
  return LDDC_SOURCE_MAP[normalized] || '';
}

export function metingCoverSourceFor(source) {
  const normalized = normalizePlatformSource(source);
  return METING_COVER_SOURCE_MAP[normalized] || 'tencent';
}

export function lddcEndpoint(baseUrl, endpoint) {
  const raw = String(baseUrl || DEFAULT_LDDC_API).trim().replace(/\/+$/, '');
  const prefix = raw.endsWith('/api') ? raw : `${raw}/api`;
  return `${prefix}/${String(endpoint || '').replace(/^\/+/, '')}`;
}

export function downloadUrl(base, filePath, sign = "") {
  const url = new URL(`${base}/d${filePath.split("/").map(encodeURIComponent).join("/")}`);
  if (sign) url.searchParams.set("sign", sign);
  return url.href;
}

export function trackFromFile(file, directory, albumId, album) {
  const filePath = path.posix.join(directory, file.name);
  const stem = file.name.replace(/\.[^.]+$/, "");
  const parts = stem.split(/\s+-\s+/);

  // Extract title and remove leading track numbers (01, 002-, 01., etc.)
  let title = parts.length > 1 ? parts.slice(1).join(" - ") : stem;
  title = title.replace(/^(\d+[-.\s]+)/, "").trim();

  return {
    id: idFor(filePath),
    path: filePath,
    albumId,
    album,
    title: title || stem,
    artist: parts.length > 1 ? parts[0] : "未知歌手",
    format: path.posix.extname(file.name).slice(1).toUpperCase(),
    size: file.size,
    coverUrl: file.thumb || "",
    lyrics: "",
  };
}

// Injectable I/O keeps catalog/redirect tests independent of production credentials.
export function createLibrary(config, {
  getSetting,
  setSettings,
  fetch: fetcher = fetch,
  validate = validateSourceUrl,
  deployment
}) {
  // Server-only origin; browser-facing /d links keep the public OpenList URL.
  const openlistApiUrl = () => (config.openlistApiUrl || config.openlistUrl || '').replace(/\/$/, '');
  const storageRoot = () => (config.storageType || 'openlist') === 'openlist' ? config.openlistRoot : '/';
  let adapter = createStorageAdapter(config, {
    fetcher
  });
  let identity = storageIdentity(config);
  let catalog = null;
  let catalogAt = 0;
  let pendingCatalog;
  const searches = new Map();
  const pendingMetadata = new Map();
  let detectedSingleApi = false;
  const decodedSettings = new Map();
  const read = (key, fallback = {}) => {
    try {
      const raw = getSetting(`library:${key}`, null);
      if (raw == null) return fallback;
      // Image bytes are durable in SQLite; don't retain the whole image library in RAM.
      if (key.startsWith('image:')) return JSON.parse(raw);
      const cached = decodedSettings.get(key);
      if (cached?.raw === raw) return cached.value;
      const value = JSON.parse(raw);
      decodedSettings.set(key, {
        raw,
        value
      });
      return value;
    } catch {
      return fallback;
    }
  };
  let contentRevision = 0;
  const write = (key, value) => {
    setSettings({ [`library:${key}`]: JSON.stringify(value) });
    if (["playlists","homepage","curation","artists"].includes(key) || key.startsWith("hidden:")) contentRevision++;
  };
  const collections = createCollections({
    read,
    write,
    find
  });
  const curation = createCuration({read,write,getCatalog: visibleCatalog});
  const cachedArtwork = createArtworkCache({
    read,
    write,
    fetcher,
    validate
  });
  // Scope snapshots to both the storage and root; never reuse another library.
  let snapshotKey = `catalog:${idFor(identity)}`;
  // 优先从规范化表加载（完整 tracks + albums 数组）
  catalog = loadLibraryCatalog(snapshotKey);
  if (!catalog) {
    // 兼容旧 JSON 快照（首次升级时可能还在 library_repositories）
    const snapshot = read(snapshotKey, null);
    if (snapshot && Array.isArray(snapshot.albums) && Array.isArray(snapshot.tracks)) {
      catalog = snapshot;
    }
  }
  catalogAt = Number(catalog?.updatedAt) || 0;

  function syncStorage() {
    const next = storageIdentity(config);
    if (next === identity) {
      adapter = createStorageAdapter(config, {
        fetcher
      });
      return;
    }
    identity = next;
    adapter = createStorageAdapter(config, {
      fetcher
    });
    snapshotKey = `catalog:${idFor(identity)}`;
    catalog = loadLibraryCatalog(snapshotKey);
    if (!catalog) {
      const snapshot = read(snapshotKey, null);
      if (snapshot && Array.isArray(snapshot.albums) && Array.isArray(snapshot.tracks)) {
        catalog = snapshot;
      }
    }
    catalogAt = Number(catalog?.updatedAt) || 0;
    searches.clear();
  }
  const resourceId = value => adapter ? idFor(identity + ':' + value) : idFor(value);
  const settings = () => {
    const rawSaved = read('settings');
    let value = {
      lddcApiUrl: config.lddcApiUrl || DEFAULT_LDDC_API,
      metingApiUrl: config.metingApiUrl || DEFAULT_METING_API,
      metingSource: normalizePlatformSource(config.metingSource) || DEFAULT_METING_SOURCE,
      lyricLangs: [...DEFAULT_LYRIC_LANGS],
      ...rawSaved
    };
    value.metingSource = normalizePlatformSource(value.metingSource) || DEFAULT_METING_SOURCE;
    if (!Array.isArray(value.lyricLangs) || !value.lyricLangs.length) {
      value.lyricLangs = [...DEFAULT_LYRIC_LANGS];
    }
    // Migrate former shipped defaults, including saved database configuration.
    if (oldDefaults.has(value.metingApiUrl) && !value.endpointVersion) value = {
      ...value,
      metingApiUrl: DEFAULT_METING_API,
      metingApiType: 'auto'
    };
    // Migrate the shipped QQ default, including existing database settings.
    // Saving a source explicitly records the revision and keeps that choice.
    if (value.metingApiUrl === DEFAULT_METING_API && value.metingSource === 'tencent' && !value.sourceRevision) value = {
      ...value,
      metingSource: DEFAULT_METING_SOURCE
    };
    return value;
  };
  const savedSettings = read('settings', null);
  if (!savedSettings) {
    const initialSettings = settings();
    if (!config.lddcApiUrl) delete initialSettings.lddcApiUrl;
    write('settings', initialSettings);
  }
  // The merged settings object always contains the default LDDC URL. Keep the
  // enablement decision based on configuration or a URL explicitly persisted
  // before defaults were initialized.
  let lddcConfigured = Boolean(config.lddcApiUrl || savedSettings?.lddcApiUrl);
  const useLddc = () => {
    return lddcConfigured;
  };
  const metadataSource = () => {
    const prefs = settings();
    if (useLddc()) {
      return JSON.stringify([
        prefs.lddcApiUrl,
        prefs.metingApiUrl,
        prefs.metingSource,
        prefs.metingApiType || 'auto',
        prefs.lyricLangs || DEFAULT_LYRIC_LANGS,
        'lddc-v1'
      ]);
    }
    return JSON.stringify([prefs.metingApiUrl, prefs.metingSource, prefs.metingApiType || 'auto', 'cover-v2']);
  };
  const qijieApi = () => new URL(settings().metingApiUrl).hostname === 'api.qijieya.cn';
  const singleApi = () => settings().metingApiType === 'single' || (settings().metingApiType !== 'standard' &&
    (detectedSingleApi || ['api.moeyao.cn', 'api.injahow.cn'].includes(new URL(settings().metingApiUrl).hostname)));

  async function openlist(action, body, signal) {
    if (!openlistApiUrl()) throw new Error('请先在后台“存储与网站默认设置”中配置音乐库存储');
    const timeout = AbortSignal.timeout(20_000);
    let response, result;
    try {
      response = await fetcher(`${openlistApiUrl()}/api/fs/${action}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(config.openlistToken ? {
            Authorization: config.openlistToken
          } : {})
        },
        body: JSON.stringify({
          password: config.openlistPassword,
          ...body
        }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`OpenList 请求失败 (HTTP ${response.status})`);
      }
      result = await response.json();
    } catch (error) {
      const codes = [error.cause?.code, ...(error.cause?.errors || []).map(item => item.code)].filter(Boolean);
      const code = codes[0] || '';
      const reason = ['AbortError', 'TimeoutError'].includes(error.name) || codes.some(c => /TIMEOUT|TIMEDOUT/.test(c)) ? '连接或目录读取超时' :
        codes.some(c => ['ENOTFOUND', 'EAI_AGAIN'].includes(c)) ? 'DNS 解析失败，请检查服务器 DNS' :
        codes.some(c => /CERT|TLS|SSL/.test(c)) ? 'TLS 证书校验失败，请检查 OpenList 的 HTTPS 证书' :
        codes.some(c => c === 'ECONNREFUSED') ? '连接被拒绝，请检查 OpenList 服务和反向代理' :
        error instanceof SyntaxError ? '返回了非 JSON 内容，请检查反向代理是否放行 /api/fs/' :
        error.message === 'fetch failed' || codes.length ? '网络连接失败，请检查服务器到 OpenList 的网络' :
        error.message;
      // Include diagnostic codes, never the request headers, token or signed URL.
      throw new Error(`OpenList ${action} ${body.path}: ${reason}${code ? ` (${code})` : ''}`);
    }
    if (!result || typeof result !== 'object') throw new Error('OpenList 返回了无效响应');
    if (result.code !== 200) throw new Error(`OpenList: ${result.message || "目录不可用"}`);
    return result.data;
  }

  async function list(directory, signal) {
    if (adapter) return adapter.list(directory, signal);
    const files = [];
    for (let page = 1; page <= 100; page += 1) {
      if (signal.aborted) throw new Error('曲库扫描超时，请稍后刷新或缩小 OPENLIST_ROOT 范围');
      const result = await openlist("list", {
        path: directory,
        page,
        per_page: 200,
        refresh: false
      }, signal);
      if (!result || (result.content != null && !Array.isArray(result.content))) throw new Error('OpenList 返回了无效目录');
      const content = result.content || [];
      files.push(...content);
      if (!content.length || files.length >= result.total || (result.total == null && content.length < 200)) return files;
    }
    throw new Error("目录过大，请缩小 OPENLIST_ROOT 范围");
  }

  async function scan() {
    const albums = [],
      tracks = [],
      warnings = [],
      scannedDirectories = [];
    const mountPoints = read('directories', {
      mountPoints: []
    }).mountPoints || [];
    // Bound the whole scan, not just each individual request, to avoid proxy timeouts.
    const signal = AbortSignal.timeout(25_000);
    let directories = [storageRoot()];
    let count = 0;
    while (directories.length) {
      if ((count += directories.length) > 500) throw new Error("子目录超过 500 个，请缩小音乐库范围");
      const next = [];
      for (let i = 0; i < directories.length; i += 4) {
        await Promise.all(directories.slice(i, i + 4).map(async (directory) => {
          let files;
          try {
            files = await list(directory, signal);
          } catch (error) {
            if (directory === storageRoot()) throw error;
            const within = value => value === directory || value.startsWith(`${directory}/`);
            const previousAlbums = catalog?.albums.filter(item => within(item.path)) || [];
            const previousTracks = catalog?.tracks.filter(item => within(item.path)) || [];
            albums.push(...previousAlbums);
            tracks.push(...previousTracks);
            warnings.push(`${directory} 暂时无法读取${previousTracks.length ? '，已保留上次目录' : '，已跳过'}：${error.message}`);
            return;
          }
          const audio = files.filter((file) => !file.is_dir && AUDIO.test(file.name));
          const mount = mountPoints.find(item => item.path === directory);
          const isSingles = directory === storageRoot() || Boolean(mount);
          scannedDirectories.push({
            path: directory,
            name: mount?.name || path.posix.basename(directory) || '根目录'
          });
          const albumId = resourceId(directory);
          const album = mount?.name || path.posix.basename(directory) || "单曲收藏";
          const cover = files.find((f) => !f.is_dir && /^(cover|folder|front)\./i.test(f.name) && IMAGE.test(f.name)) ||
            files.find((f) => !f.is_dir && IMAGE.test(f.name));
          if (audio.length) albums.push({
            id: albumId,
            title: album,
            path: directory,
            count: audio.length,
            isSingles,
            coverUrl: cover ? adapter ? `/internal/library/storage-artwork/${albumId}` : downloadUrl(config.openlistUrl, path.posix.join(directory, cover.name), cover.sign) : "",
            ...(cover && adapter ? {
              coverPath: path.posix.join(directory, cover.name)
            } : {})
          });
          for (const file of audio) {
            const track = trackFromFile(file, directory, albumId, album);
            if (adapter) track.id = resourceId(track.path);
            track.isSingle = isSingles;
            const stem = file.name.replace(/\.[^.]+$/, "");
            const sidecar = files.find((f) => !f.is_dir && LYRIC.test(f.name) && f.name.replace(/\.[^.]+$/, "") === stem);
            if (sidecar) track.lyricPath = path.posix.join(directory, sidecar.name);
            tracks.push(track);
          }
          for (const file of files) {
            if (!file.is_dir || /[\\/\x00]/.test(file.name) || [".", ".."].includes(file.name)) continue;
            next.push(path.posix.join(directory, file.name));
          }
        }));
      }
      directories = next;
    }
    albums.sort((a, b) => a.title.localeCompare(b.title, "zh-CN", {
      numeric: true
    }));
    tracks.sort((a, b) => a.path.localeCompare(b.path, "zh-CN", {
      numeric: true
    }));
    const nextCatalog = {
      albums,
      tracks,
      directories: scannedDirectories.sort((a, b) => a.path.localeCompare(b.path)),
      warnings,
      stale: warnings.length > 0,
      updatedAt: Date.now()
    };
    // 写入规范化表（原子操作：tracks + albums + meta），同时删除已消失的文件行
    saveLibraryCatalog(snapshotKey, tracks, albums, {
      warnings: nextCatalog.warnings,
      directories: nextCatalog.directories,
      stale: nextCatalog.stale,
      updatedAt: nextCatalog.updatedAt,
    });
    // 同时保留一份轻量 JSON 元数据在 library_repositories，供快速冷启动使用
    write(snapshotKey, {
      updatedAt: nextCatalog.updatedAt,
      stale: nextCatalog.stale,
      warnings: nextCatalog.warnings,
      directories: nextCatalog.directories,
    });
    catalog = nextCatalog;
    catalogAt = Date.now();
    return catalog;
  }

  function refreshCatalog() {
    if (!pendingCatalog) pendingCatalog = scan().catch(error => {
      if (!catalog) throw error;
      catalog = {
        ...catalog,
        stale: true,
        warnings: [`曲库刷新失败，正在显示上次目录：${error.message}`]
      };
      catalogAt = Date.now();
      return catalog;
    }).finally(() => {
      pendingCatalog = null;
    });
    return pendingCatalog;
  }

  async function getCatalog(refresh = false, background = false) {
    if (!refresh && catalog && Date.now() - catalogAt < (catalog.stale ? 60_000 : 900_000)) return catalog;
    const pending = refreshCatalog();
    if (catalog && (!refresh || background)) {
      pending.catch(() => {});
      return catalog;
    }
    return pending;
  }

  // Keep the scanner snapshot intact. Removing a song from the library must
  // survive a rescan without deleting a file from the user's storage.
  const hiddenKey = () => `hidden:${snapshotKey}`;
  const hiddenIds = () => new Set<string>(read(hiddenKey(), []));
  async function visibleCatalog(refresh = false, lightweight = false) {
    const data = await getCatalog(refresh, lightweight);
    const hidden = hiddenIds();
    if (!hidden.size) return data;
    const tracks = data.tracks.filter(item => !hidden.has(item.id));
    const counts = new Map<string,number>();
    for (const track of tracks) counts.set(track.albumId,(counts.get(track.albumId) || 0)+1);
    const albums = data.albums.filter(album => counts.has(album.id)).map(album => ({
      ...album, count:counts.get(album.id)
    }));
    return { ...data, tracks, albums };
  }

  async function find(id, includeHidden = false) {
    const data = await getCatalog();
    const track = data.tracks.find((item) => item.id === id);
    if (!track || (!includeHidden && hiddenIds().has(id))) throw Object.assign(new Error("歌曲不存在，请刷新音乐库"), {
      statusCode: 404
    });
    return track;
  }

  function decorate(track) {
    const metadata = read(`track:${track.id}`);
    const album = read(`album:${track.albumId}`);
    const directoryCover = catalog?.albums.find((a) => a.id === track.albumId)?.coverUrl;
    const coverUrl = metadata.customCover || album.customCover || metadata.coverUrl || album.coverUrl || track.coverUrl || directoryCover || "";
    return {
      ...track,
      ...metadata,
      title: metadata.customTitle ?? metadata.title ?? track.title,
      album: metadata.customAlbum ?? track.album,
      artist: metadata.customArtist ?? metadata.artist ?? track.artist,
      customArtist: metadata.customArtist != null,
      coverUrl,
      lyrics: metadata.customLyrics ?? metadata.lyrics ?? "",
      favorite: Boolean(read(`favorite:${track.id}`, false)),
      // Resolve OpenList links at playback time so signed URLs stay fresh and
      // audio bytes go directly from OpenList to the browser.
      audioUrl: `/internal/library/play/${track.id}`,
      downloadUrl: `/internal/library/download/${track.id}`,
      customCover: Boolean(metadata.customCover),
      customLyrics: metadata.customLyrics != null,
      // This flag means that automatic cover matching has never been attempted
      // for the current provider. A failed attempt is still remembered until
      // the user explicitly asks for a rematch.
      metadataNeedsRefresh: !coverUrl && !metadata.coverCheckedSource && !metadata.metadataSource && !album.coverCheckedSource && !album.metadataSource
    };
  }

  function artworkUrl(value, kind, id) {
    return /^(?:data:image\/|https?:\/\/)/.test(value || '') ?
      `/internal/library/artwork/${kind}/${id}?v=${idFor(value)}` : value;
  }

  function remoteArtworkUrl(value) {
    return /^https?:\/\//.test(value || '')
      ? `/internal/library/remote-artwork?url=${encodeURIComponent(value)}`
      : '';
  }

  function playerTrack(track) {
    return {
      ...track,
      coverUrl: artworkUrl(track.coverUrl, 'track', track.id)
    };
  }

  async function publicCatalog(refresh = false, lightweight = false) {
    const data = await visibleCatalog(refresh, lightweight);
    const savedHomepage = read('homepage') || {};
    const homepage = {
      ...homepageDefaults,
      ...savedHomepage,
      featuredArtist: {
        ...homepageDefaults.featuredArtist,
        ...(savedHomepage.featuredArtist || {})
      }
    };
    if (lightweight && homepage.featuredArtist.avatar) homepage.featuredArtist = {
      ...homepage.featuredArtist,
      avatar: artworkUrl(homepage.featuredArtist.avatar, 'homepage-artist', 'featured')
    };
    const available = new Set<string>(data.tracks.map(track => track.id));
    return {
      contentRevision,
      playlists: collections.playlists(),
      ...curation.discovery(available),
      artists: collections.artists().map(a => ({
        ...a,
        avatar: lightweight ? artworkUrl(a.avatar, 'artist', a.id) : a.avatar
      })),
      albums: data.albums.map((album) => {
        const meta = read(`album:${album.id}`);
        const coverUrl = meta.customCover || meta.coverUrl || album.coverUrl || '';
        return {
          ...album,
          description: meta.description || '',
          releaseDate: meta.releaseDate || '',
          coverUrl: lightweight ? artworkUrl(coverUrl, 'album', album.id) : coverUrl,
          metadataNeedsRefresh: !coverUrl && !meta.coverCheckedSource && !meta.metadataSource
        };
      }),
      tracks: data.tracks.map(track => {
        const item = decorate(track);
        if (!lightweight) return item;
        const meta = read(`track:${track.id}`);
        const albumMeta = read(`album:${track.albumId}`);
        const albumArtwork = !meta.customCover && (albumMeta.customCover || (!meta.coverUrl && albumMeta.coverUrl));
        return {
          id: item.id,
          albumId: item.albumId,
          album: item.album,
          title: item.title,
          artist: item.artist,
          customArtist: item.customArtist,
          format: item.format,
          duration: item.duration,
          isSingle: item.isSingle,
          favorite: item.favorite,
          audioUrl: item.audioUrl,
          downloadUrl: item.downloadUrl,
          coverUrl: artworkUrl(item.coverUrl, albumArtwork ? 'album' : 'track', albumArtwork ? item.albumId : item.id),
          metadataNeedsRefresh: item.metadataNeedsRefresh
        };
      }),
      warnings: data.warnings || [],
      stale: Boolean(data.stale),
      updatedAt: data.updatedAt,
      ...(lightweight ? {} : { settings: settings() }),
      homepage: {
        ...homepage,
        ...(lightweight ? {
          banners: (homepage.banners || []).map(b => ({
            ...b,
            image: artworkUrl(b.image, 'banner', b.id)
          }))
        } : {})
      },
      directories: data.directories || [],
      directorySettings: read('directories', {
        mountPoints: []
      })
    };
  }

  // Only text/image metadata passes through this service; never request audio here.
  async function publicText(url, maxBytes = 1_000_000, requestOptions = null) {
    for (let hop = 0; hop < 5; hop += 1) {
      const internalLddc = config.lddcInternalApiUrl && (() => {
        try {
          return new URL(url).origin === new URL(config.lddcInternalApiUrl).origin;
        } catch {
          return false;
        }
      })();
      if (!internalLddc) await validate(url, "meting");
      let response;
      try {
        const fetchOpts = requestOptions
          ? {
              ...requestOptions,
              redirect: "manual",
              signal: AbortSignal.timeout(12_000)
            }
          : {
              redirect: "manual",
              signal: AbortSignal.timeout(12_000)
            };
        response = await fetcher(url, fetchOpts);
      } catch (error) {
        const reason = ['TimeoutError', 'AbortError'].includes(error.name) ? '请求超时' : '连接失败';
        const code = error?.cause?.code || error?.code;
        const detail = code ? `（${code}）` : '';
        throw new Error(`元数据上游 ${new URL(url).hostname} ${reason}${detail}`);
      }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new Error("上游重定向缺少地址");
        url = new URL(location, url).href;
        requestOptions = null;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`元数据上游 ${new URL(url).hostname} 返回 HTTP ${response.status}`);
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > maxBytes) throw new Error("元数据响应过大");
        chunks.push(chunk);
      }
      return Buffer.concat(chunks).toString("utf8");
    }
    throw new Error("元数据重定向次数过多");
  }

  function apiUrl(type, id, sourceOverride = "") {
    const prefs = settings();
    const url = new URL(prefs.metingApiUrl);
    const serverSource = metingCoverSourceFor(sourceOverride || prefs.metingSource);
    url.searchParams.set("server", serverSource);
    url.searchParams.set("type", (singleApi() || qijieApi()) && type === 'lyric' ? 'lrc' : qijieApi() && type === 'cover' ? 'pic' : qijieApi() && type === 'single' ? 'song' : type);
    url.searchParams.set("id", id);
    if (qijieApi() && type === 'cover') url.searchParams.set('cover', '1000');
    if (type === "search") url.searchParams.set("keyword", id);
    return url.href;
  }

  async function lddcSearch(keyword, sourceName) {
    const lddcSource = lddcSourceFor(sourceName);
    if (!lddcSource) return null;
    const prefs = settings();
    const url = lddcEndpoint(config.lddcInternalApiUrl || prefs.lddcApiUrl, 'search');
    const text = await publicText(url, 1_000_000, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        keyword,
        source: lddcSource,
        search_type: 'SONG',
        page: 1
      })
    });
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('LDDC 搜索返回了非 JSON 内容');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.results)) {
      throw new Error('LDDC 未返回有效搜索结果');
    }
    return parsed.results;
  }

  async function lddcLyrics(candidate) {
    const prefs = settings();
    const lddcSource = candidate.lddcSource || lddcSourceFor(candidate.source || prefs.metingSource) || 'QM';
    const rawId = String(candidate.lddcId || candidate.id || '');
    const url = lddcEndpoint(config.lddcInternalApiUrl || prefs.lddcApiUrl, 'lyrics');
    const langs = Array.isArray(prefs.lyricLangs) && prefs.lyricLangs.length
      ? prefs.lyricLangs
      : [...DEFAULT_LYRIC_LANGS];
    const payload = {
      song_id: rawId,
      title: String(candidate.title || ''),
      artist: String(candidate.artist || ''),
      album: String(candidate.album || ''),
      duration: Number.isFinite(Number(candidate.duration)) ? Number(candidate.duration) : null,
      mid: candidate.mid ?? (lddcSource === 'QM' ? rawId : null),
      hash: candidate.hash ?? (lddcSource === 'KG' ? rawId : null),
      source: lddcSource,
      format: 'verbatim',
      langs
    };
    return publicText(url, 1_000_000, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
  }

  async function metingSearchItems(keyword) {
    const coverSource = metingCoverSourceFor(settings().metingSource);
    let items;
    if (singleApi() || /^(?:00[A-Za-z0-9]{12}|\d{3,20})$/.test(keyword)) {
      items = await singleMatches(keyword, coverSource);
    } else {
      let searchError;
      try {
        const text = await publicText(apiUrl("search", keyword, coverSource));
        let response;
        try {
          response = JSON.parse(text);
        } catch {
          throw new Error('Meting 搜索返回了非 JSON 内容');
        }
        if (settings().metingApiType !== 'standard' && /unknown type/i.test(String(response?.error || ''))) detectedSingleApi = true;
        items = Array.isArray(response) ? response : response?.data;
        if (!Array.isArray(items)) throw new Error('Meting 未返回有效搜索结果');
      } catch (error) {
        searchError = error;
      }
      if ((!items?.length || searchError) && ['tencent', 'netease'].includes(coverSource)) {
        try {
          items = await singleMatches(keyword, coverSource);
        } catch (error) {
          throw new Error(`${searchError ? `${searchError.message}；` : ''}备用歌曲搜索失败：${error.message}`);
        }
      } else if (searchError) throw searchError;
    }
    if (!Array.isArray(items)) throw new Error("Meting 未返回搜索结果，请检查 API 地址");
    return items.slice(0, 20).map((item) => {
      const lyricId = String(item.lyric_id || item.id || item.songmid || parseId(item.lrc) || "");
      return {
        id: lyricId,
        source: coverSource,
        title: String(item.name || item.title || ""),
        artist: Array.isArray(item.artist || item.author) ? (item.artist || item.author).join(" / ") : String(item.artist || item.author || ""),
        album: String(item.album || ""),
        coverUrl: coverSource === 'kugou' ? '' : httpUrl(item.pic || item.cover || ""),
        coverProxyUrl: coverSource === 'kugou' ? '' : remoteArtworkUrl(item.pic || item.cover || ""),
        kugouHash: coverSource === 'kugou' ? lyricId : '',
        lyric: item.lrc || item.lyric || item.lyrics || ""
      };
    }).filter((item) => item.id);
  }

  async function matches(id, query, { coverOnly = false } = {}) {
    const track = await find(id);
    const keyword = (query || `${track.artist === '未知歌手' ? '' : track.artist} ${track.title}`).trim();
    const prefs = settings();
    const currentSource = prefs.metingSource;
    const shouldUseLddc = !coverOnly && useLddc() && Boolean(lddcSourceFor(currentSource));

    if (!shouldUseLddc) {
      const candidates = await metingSearchItems(keyword);
      searches.set(`${metadataSource()}:${id}`, candidates);
      return candidates.map(({ lyric, ...item }) => item);
    }

    const lddcItems = await lddcSearch(keyword, currentSource);
    const candidates = lddcItems.slice(0, 20).map((item) => {
      const lddcId = String(item.id || item.mid || item.hash || "");
      const kugouHash = currentSource === 'kugou'
        ? String(item.hash || (lddcId.length === 32 ? lddcId : ''))
        : '';
      return {
        id: lddcId,
        lddcId: String(item.id || lddcId),
        mid: item.mid ?? null,
        hash: item.hash ?? (kugouHash || null),
        duration: item.duration ?? null,
        lddcSource: String(item.source || lddcSourceFor(currentSource)),
        source: currentSource,
        title: String(item.title || item.name || ""),
        artist: Array.isArray(item.artist) ? item.artist.join(" / ") : String(item.artist || ""),
        album: String(item.album || ""),
        coverUrl: "",
        coverProxyUrl: "",
        kugouHash,
        lyric: ""
      };
    }).filter((item) => item.id);
    searches.set(`${metadataSource()}:${id}`, candidates);
    return candidates.map(({ lyric, ...item }) => item);
  }

  async function singleMatches(keyword, sourceOverride = "") {
    // injahow-style APIs expose single/cover/lrc but no search. Search only for IDs;
    // covers and lyrics still come from the configured Meting service, never its audio.
    const source = metingCoverSourceFor(sourceOverride || settings().metingSource);
    if (/^(?:00[A-Za-z0-9]{12}|\d{3,20})$/.test(keyword)) {
      const response = JSON.parse(await publicText(apiUrl('single', keyword, source)));
      const item = Array.isArray(response) ? response[0] : response;
      if (!item || item.error || !item.name) throw new Error('未找到该歌曲 ID，请确认音源和 ID');
      return [{
        ...item,
        id: keyword
      }];
    }
    let songs;
    if (source === 'tencent') {
      const url = new URL('https://c.y.qq.com/soso/fcgi-bin/client_search_cp');
      for (const [key, value] of Object.entries({
          format: 'json',
          p: '1',
          n: '20',
          w: keyword
        })) url.searchParams.set(key, value);
      const response = JSON.parse(await publicText(url.href));
      if (response.code !== 0 || !Array.isArray(response.data?.song?.list)) throw new Error('歌曲搜索暂不可用，可填写 QQ 音乐歌曲 ID 匹配');
      songs = response.data.song.list.map(song => ({
        id: song.songmid,
        coverId: song.albummid,
        name: song.songname,
        artist: song.singer?.map(s => s.name),
        album: song.albumname
      }));
    } else if (source === 'netease') {
      const url = new URL('https://music.163.com/api/search/get/web');
      for (const [key, value] of Object.entries({
          s: keyword,
          type: '1',
          limit: '20',
          offset: '0'
        })) url.searchParams.set(key, value);
      const response = JSON.parse(await publicText(url.href));
      if (response.code !== 200) throw new Error('歌曲搜索暂不可用，可填写网易云歌曲 ID 匹配');
      songs = (response.result?.songs || []).map(song => ({
        id: String(song.id),
        coverId: song.album?.picId_str || song.album?.picId,
        name: song.name,
        artist: song.artists?.map(s => s.name),
        album: song.album?.name
      }));
    } else throw new Error('当前接口仅支持 QQ 音乐和网易云搜索，请切换音源');
    return songs.filter(song => song.id).map(song => ({
      ...song,
      pic: apiUrl('cover', qijieApi() ? song.coverId || song.id : song.id, source),
      lrc: apiUrl('lyric', song.id, source)
    }));
  }

  async function enrich(id, {
    candidateId,
    coverOnly = false,
    force = false
  } = {}) {
    const track = await find(id);
    const saved = read(`track:${id}`);
    const source = metadataSource();
    // Cache attempts are tied to the configured provider. An old Meting
    // attempt must not prevent a new LDDC request after the source changes.
    // Manual candidate selection bypasses these checks for the current song.
    const coverChecked = Boolean(saved.coverCheckedSource || saved.metadataSource || saved.coverUrl);
    const lyricsChecked = Boolean(
      saved.customLyrics != null || saved.metadataCheckedSource === source || saved.lyricSource === source
    );
    if (!candidateId && !force && (coverOnly ? coverChecked : coverChecked && lyricsChecked)) return decorate(track);
    let candidates = searches.get(`${source}:${id}`),
      searchError = '';
    if (!candidates) {
      try {
        await matches(id, undefined, { coverOnly });
        candidates = searches.get(`${source}:${id}`);
      } catch (error) {
        // A local lyric sidecar must remain available even when Meting/LDDC is down.
        if (candidateId) throw error;
        searchError = error.message;
        if (!track.lyricPath || coverOnly) {
          const failed = read(`track:${id}`);
          const checked = {
            ...failed,
            coverCheckedSource: source,
            coverError: coverOnly ? searchError : failed.coverError
          };
          if (!coverOnly) Object.assign(checked, {
            metadataChecked: true,
            metadataCheckedSource: source,
            metadataError: searchError
          });
          write(`track:${id}`, checked);
          write(`album:${track.albumId}`, {
            ...read(`album:${track.albumId}`),
            coverCheckedSource: source,
            coverError: coverOnly ? searchError : undefined
          });
          return {
            ...decorate(track),
            metadataUnavailable: true,
            metadataError: `自动匹配暂不可用：${searchError}。可手动重新匹配或上传歌词。`
          };
        }
        candidates = [];
      }
    }
    const candidate = candidateId ? candidates.find((c) => c.id === String(candidateId)) : candidates
      .filter((c) => normalize(c.title) === normalize(track.title) && (track.artist === '未知歌手' || normalize(c.artist).includes(normalize(track.artist.split(/[,，/]/)[0]))))
      .sort((a, b) => Number(normalize(b.album) === normalize(track.album)) - Number(normalize(a.album) === normalize(track.album)))[0];
    if (candidateId && !candidate) throw new Error("请重新搜索后选择匹配结果");
    let coverUrl = candidate?.coverUrl || '',
      coverError = '';
    if (candidate?.source === 'kugou') {
      // Meting's Kugou pic endpoint currently returns an empty body. Fetch only
      // song metadata and use the album JPEG on Kugou's image CDN, never audio.
      coverUrl = '';
      try {
        const hashId = String(candidate.kugouHash || candidate.hash || candidate.id || '');
        if (!/^[a-f\d]{32}$/i.test(hashId)) throw new Error('无效的酷狗歌曲标识');
        const url = new URL('https://m.kugou.com/app/i/getSongInfo.php');
        url.searchParams.set('cmd', 'playInfo');
        url.searchParams.set('hash', hashId);
        const info = JSON.parse(await publicText(url.href));
        const raw = info.album_img || info.trans_param?.union_cover || '';
        const cover = new URL(String(raw).replace(/\{size\}/g, '400'));
        if (!['http:', 'https:'].includes(cover.protocol) || !(cover.hostname === 'kugou.com' || cover.hostname.endsWith('.kugou.com'))) throw new Error('未返回酷狗专辑封面');
        cover.protocol = 'https:';
        coverUrl = cover.href;
      } catch {
        coverError = '酷狗专辑封面暂不可用，可稍后重试或上传封面';
      }
    }
    let lyrics = saved.lyricSource === source ? saved.lyrics || '' : '';
    let lyricError = searchError;
    if (!coverOnly && saved.customLyrics == null) {
      if (track.lyricPath && !candidateId) {
        try {
          if (adapter) {
            const file = await adapter.read(track.lyricPath, {
              signal: AbortSignal.timeout(15_000)
            });
            lyrics = (await readSmall(file.stream)).toString('utf8');
          } else {
            const file = await openlist('get', {
              path: track.lyricPath
            });
            lyrics = await publicText(file.raw_url);
          }
          if (lyrics) lyricError = '';
        } catch (error) {
          lyricError = error.message;
        }
      }
      if ((!lyrics || candidateId) && candidate) {
        try {
          let text = '';
          if (candidate.lddcId || (useLddc() && lddcSourceFor(candidate.source || settings().metingSource))) {
            try {
              text = await lddcLyrics(candidate);
            } catch (lddcErr) {
              if (!candidate.lyric) throw lddcErr;
            }
          }
          if (!text) {
            const raw = candidate.lyric;
            text = typeof raw === "string" && /^https?:\/\//.test(raw)
              ? await publicText(raw)
              : raw || await publicText(apiUrl("lyric", candidate.id, candidate.source));
          }
          lyrics = normalizeLyrics(text);
          if (lyrics) lyricError = '';
          if (!/\[\d+:\d+/.test(lyrics)) {
            lyrics = '';
            lyricError = '上游未返回带时间轴的歌词';
          }
        } catch (error) {
          lyricError = error.message;
        }
      }
    }
    // Read after awaits so an upload made while Meting was loading is preserved.
    const current = read(`track:${id}`);
    write(`track:${id}`, {
      ...current,
      coverCheckedSource: source,
      ...(coverUrl ? {
        coverUrl,
        metadataSource: source
      } : {}),
      coverError,
      ...(candidate && track.artist === '未知歌手' ? {
        artist: candidate.artist
      } : {}),
      ...(!coverOnly ? {
        ...(lyrics ? {
          lyrics,
          lyricSource: source
        } : {}),
        metadataChecked: true,
        metadataCheckedSource: source,
        metadataError: lyricError || (!candidate && !lyrics ? '未找到对应版本，可在设置中搜索匹配' : '')
      } : {})
    });
    write(`album:${track.albumId}`, {
      ...read(`album:${track.albumId}`),
      coverCheckedSource: source,
      ...(coverUrl ? {
        coverUrl,
        metadataSource: source,
        coverError: ''
      } : {}),
      ...(coverError ? {
        coverError
      } : {})
    });
    return decorate(track);
  }

  return {
    ...collections,
    ...curation,
    async commentTitle(kind:string,id:string) {
      if (kind === "track") return decorate(await find(id)).title;
      if (kind === "playlist") return collections.playlists().find(item=>item.id === id)?.name;
      if (kind === "album") return (await visibleCatalog()).albums.find(item=>item.id === id)?.title;
    },
    async saveOrderedPlaylist(id: string | null, body) {
      const ids = validateTrackIds(body.trackIds,(await visibleCatalog()).tracks);
      return collections.savePlaylist(id,body,ids);
    },
    async adminTracks() {
      const data = await getCatalog();
      const hidden = hiddenIds();
      return data.tracks.map(track => {
        const meta = read(`track:${track.id}`);
        return { id:track.id, hidden:hidden.has(track.id), album:meta.customAlbum ?? track.album, title:meta.customTitle ?? meta.title ?? track.title,
          artist:meta.customArtist ?? meta.artist ?? track.artist, hasLyrics:Boolean(meta.customLyrics ?? meta.lyrics) };
      });
    },
    async adminTrack(id:string) { return decorate(await find(id,true)); },
    async setTrackHidden(id:string, hidden:boolean) {
      await find(id,true);
      const ids = hiddenIds();
      if (hidden) ids.add(id);
      else ids.delete(id);
      write(hiddenKey(),[...ids]);
      return {id,hidden};
    },
    playerTrack,
    appearanceDefaults: () => ({
      ...appearanceDefaults,
      ...read('appearance-defaults'),
      themeId: read('appearance-theme', 'default')
    }),
    saveAppearanceDefaults(body) {
      const value = validateAppearance(body);
      write('appearance-defaults', value);
      const validThemes = new Set(['default', 'blue-bloom', 'love-letter', 'apple-music']);
      const themeId = validThemes.has(body.themeId) ? body.themeId : 'default';
      write('appearance-theme', themeId);
      return { ...value, themeId };
    },
    deployment: () => deployment?.publicValue() || {},
    async saveDeployment(body) {
      if (!deployment) throw new Error('运行配置管理未初始化');
      if (pendingCatalog) await pendingCatalog;
      await Promise.allSettled([...pendingMetadata.values()]);
      const result = await deployment.update(body);
      syncStorage();
      return result;
    },
    async testStorage() {
      return {
        ok: true,
        count: (await list(storageRoot(), AbortSignal.timeout(20_000))).length,
        storageType: config.storageType || 'openlist'
      };
    },
    async stream(id, range, signal) {
      const track = await find(id);
      if (adapter) {
        return adapter.read(track.path, {
          range,
          signal
        });
      }
      // OpenList: proxy the audio stream to avoid CORS with Web Audio API
      const file = await openlist("get", {
        path: track.path
      });
      const url = httpUrl(file.raw_url);
      if (!url) throw Object.assign(new Error("OpenList 未返回可播放直链"), {
        statusCode: 404
      });

      // Proxy the OpenList stream with Range support
      const headers = {};
      if (range) headers.Range = range;

      let response;
      try {
        response = await fetcher(url, {
          headers,
          signal: signal || AbortSignal.timeout(30_000)
        });
      } catch (error) {
        throw Object.assign(new Error(`音频流请求失败: ${error.message}`), {
          statusCode: 502
        });
      }

      if (!response.ok && response.status !== 206) {
        await response.body?.cancel();
        throw Object.assign(new Error(`音频流返回 HTTP ${response.status}`), {
          statusCode: response.status
        });
      }

      const contentRange = response.headers.get('content-range');
      const contentLength = response.headers.get('content-length');
      const contentType = response.headers.get('content-type') || 'audio/mpeg';
      // OpenList often omits ETag on signed download URLs. The catalog still
      // gives us a stable path and size, which is enough to cache byte ranges
      // for the lifetime of that catalog snapshot and reuse them on seeks.
      const etag = response.headers.get('etag') ||
        (Number.isSafeInteger(Number(track.size)) ? `"openlist-${idFor(track.path)}-${Number(track.size)}"` : '');

      if (response.status === 206 && contentRange) {
        const match = /bytes (\d+)-(\d+)\/(\d+)/.exec(contentRange);
        if (match) {
          return {
            status: 206,
            type: contentType,
            stream: response.body,
            start: parseInt(match[1]),
            end: parseInt(match[2]),
            size: parseInt(match[3]),
            length: parseInt(match[2]) - parseInt(match[1]) + 1,
            etag
          };
        }
      }

      return {
        status: 200,
        type: contentType,
        stream: response.body,
        length: contentLength ? parseInt(contentLength) : undefined,
        etag
      };
    },
    async download(id, signal) {
      const track = await find(id);
      if (!adapter) {
        const file = await openlist("get", { path: track.path });
        const redirect = httpUrl(file.raw_url);
        if (!redirect) throw new Error("OpenList link unavailable");
        return { redirect };
      }
      const file = await adapter.read(track.path, { signal });
      return { ...file, filename: path.posix.basename(track.path) };
    },
    async storageArtwork(id) {
      const data = await getCatalog(),
        album = data.albums.find(a => a.id === id);
      if (!adapter || !album?.coverPath) throw Object.assign(new Error('封面不存在'), {
        statusCode: 404
      });
      const file = await adapter.read(album.coverPath, {
        signal: AbortSignal.timeout(15_000)
      });
      return {
        type: file.type,
        body: await readSmall(file.stream, 5_000_000),
        etag: file.etag
      };
    },
    async lyrics(id) {
      const track = await find(id);
      return {
        id: track.id,
        lyrics: decorate(track).lyrics || ''
      };
    },
    publicCatalog,
    refreshCatalog,
    catalogState: () => ({
      contentRevision,
      date:calendarDate(),
      refreshing: Boolean(pendingCatalog),
      updatedAt: catalog?.updatedAt || 0,
      warnings: catalog?.warnings || []
    }),
    async artwork(kind, id) {
      if (!['track', 'album', 'banner', 'artist', 'homepage-artist'].includes(kind)) throw Object.assign(new Error('封面不存在'), {
        statusCode: 404
      });
      const meta = read(`${kind}:${id}`);
      const value = kind === 'homepage-artist' ? (id === 'featured' ? read('homepage').featuredArtist?.avatar : '') :
        kind === 'artist' ? collections.artists().find(a => a.id === id)?.avatar :
        kind === 'banner' ? read('homepage').banners?.find(b => b.id === id)?.image :
        kind === 'track' ? decorate(catalog?.tracks.find(t => t.id === id) || {
          id
        }).coverUrl :
        meta.customCover || meta.coverUrl || catalog?.albums.find(a => a.id === id)?.coverUrl;
      const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value || '');
      if (/^https?:\/\//.test(value || '')) return cachedArtwork(value);
      if (!match) throw Object.assign(new Error('封面不存在'), {
        statusCode: 404
      });
      return {
        type: match[1],
        body: Buffer.from(match[2], 'base64'),
        etag: `"${idFor(value)}"`
      };
    },
    async remoteArtwork(url) {
      const value = httpUrl(url);
      if (!value) throw Object.assign(new Error('封面地址无效'), {
        statusCode: 400
      });
      return cachedArtwork(value);
    },
    matches,
    settings,
    async saveDirectories(body) {
      if (!Array.isArray(body.mountPoints) || body.mountPoints.length > 100) throw new Error('挂载点必须是列表，最多 100 个');
      const root = path.posix.normalize(storageRoot());
      const seen = new Set();
      const mountPoints = body.mountPoints.map(item => {
        if (!item || typeof item.path !== 'string' || !item.path.startsWith('/') || /[\\\x00-\x1f]/.test(item.path) || item.path.split('/').includes('..')) throw new Error('目录必须是 OpenList 绝对路径，不能包含 .. 或反斜杠');
        const directory = path.posix.normalize(item.path).replace(/\/$/, '') || '/';
        if (root !== '/' && directory !== root && !directory.startsWith(`${root}/`)) throw new Error('挂载点必须位于 OPENLIST_ROOT 内');
        if (seen.has(directory)) throw new Error('挂载点目录重复');
        seen.add(directory);
        const name = String(item.name || '').trim();
        if (!name || name.length > 100) throw new Error('请填写 1–100 字的挂载点名称');
        return {
          path: directory,
          name
        };
      });
      // Finish an existing scan before changing its classification rules.
      if (pendingCatalog) await pendingCatalog;
      write('directories', {
        mountPoints
      });
      catalogAt = 0;
      await refreshCatalog();
      return {
        mountPoints
      };
    },
    async saveDuration(id, value) {
      const track = await find(id);
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 86400) throw Object.assign(new Error('无效的歌曲时长'), {
        statusCode: 400
      });
      const saved = read(`track:${id}`);
      if (!saved.duration || Math.abs(saved.duration - value) > .5) write(`track:${id}`, {
        ...saved,
        duration: value
      });
      return decorate(track);
    },
    async saveHomepage(body) {
      const value = validateHomepage(body, await getCatalog());
      write('homepage', value);
      return value;
    },
    async saveBanners(body) {
      const {banners,carouselInterval} = validateHomepage({
        banners:body.banners,carouselInterval:body.carouselInterval
      },await visibleCatalog());
      const value = {...read("homepage"),banners,carouselInterval};
      if (JSON.stringify(value).length > 16_000_000) throw new Error("主页图片总大小过大，请压缩图片");
      write("homepage",value);
      return {banners,carouselInterval};
    },
    async customizeAlbum(id, body) {
      const data = await getCatalog();
      if (!data.albums.some(album => album.id === id)) throw new Error('专辑不存在');
      const saved = read(`album:${id}`);
      if ('cover' in body) {
        const cover = coverValue(body.cover);
        if (cover) saved.customCover = cover;
        else delete saved.customCover;
      }
      if ('description' in body) saved.description = String(body.description || '').slice(0, 3000);
      if ('releaseDate' in body) {
        const date = String(body.releaseDate || '');
        if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)))) throw new Error('发行日期格式错误');
        saved.releaseDate = date;
      }
      write(`album:${id}`, saved);
      contentRevision++;
      return (await publicCatalog()).albums.find(album => album.id === id);
    },
    async metadata(id, options = {}) {
      const key = `${metadataSource()}:${id}:${options.candidateId || "auto"}:${Boolean(options.coverOnly)}:${Boolean(options.force)}`;
      if (!pendingMetadata.has(key)) pendingMetadata.set(key, enrich(id, options).finally(() => pendingMetadata.delete(key)));
      return pendingMetadata.get(key);
    },
    async play(id) {
      const track = await find(id);
      if (adapter) return `/internal/library/stream/${track.id}`;
      const file = await openlist("get", { path: track.path });
      const direct = httpUrl(file.raw_url);
      if (!direct) throw Object.assign(new Error("OpenList 鏈繑鍥炲彲鎾斁鐩撮摼"), {
        statusCode: 404
      });
      return direct;
    },
    async favorite(id, value) {
      const track = await find(id);
      write(`favorite:${id}`, Boolean(value));
      return decorate(track);
    },
    async customize(id, body) {
      const track = await find(id);
      const saved = { ...read(`track:${id}`) };
      if ("album" in body) {
        if (body.album === null) delete saved.customAlbum;
        else {
          if (typeof body.album !== "string" || body.album.length > 300) throw new Error("专辑名称不能超过 300 个字符");
          saved.customAlbum = body.album.trim();
        }
      }
      if ("title" in body) {
        if (body.title === null) delete saved.customTitle;
        else {
          if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 300) throw new Error("歌曲名称应为 1–300 字");
          saved.customTitle = body.title.trim();
        }
      }
      if ("lyrics" in body) {
        if (body.lyrics !== null && (typeof body.lyrics !== "string" || body.lyrics.length > 500_000)) throw new Error("歌词不能超过 500 KB");
        if (body.lyrics === null) {
          delete saved.customLyrics;
          // If there is no automatic lyric underneath the upload, allow one
          // fresh automatic attempt after the user restores the default.
          if (!saved.lyrics || saved.lyricSource !== metadataSource()) {
            delete saved.metadataCheckedSource;
            delete saved.lyricSource;
            saved.metadataChecked = false;
          }
        } else saved.customLyrics = body.lyrics;
      }
      if ("artist" in body) {
        if (body.artist !== null && (typeof body.artist !== "string" || body.artist.length > 300)) throw new Error("艺人名称不能超过 300 个字符");
        if (body.artist === null || !body.artist.trim()) delete saved.customArtist;
        else saved.customArtist = body.artist.trim();
      }
      if ("cover" in body) {
        body = {
          ...body,
          cover: coverValue(body.cover) || null
        };
        if (body.albumCover) {
          const album = read(`album:${track.albumId}`);
          if (body.cover === null) delete album.customCover;
          else album.customCover = body.cover;
          write(`album:${track.albumId}`, album);
        } else if (body.cover === null) delete saved.customCover;
        else saved.customCover = body.cover;
      }
      write(`track:${id}`, saved);
      contentRevision++;
      return decorate(track);
    },
    async saveSettings(body) {
      const current = settings();
      const rawMetingUrl = body.metingApiUrl !== undefined ? body.metingApiUrl : current.metingApiUrl;
      const url = new URL(String(rawMetingUrl || ""));
      await validate(url.href, "meting");

      let lddcHref = current.lddcApiUrl || DEFAULT_LDDC_API;
      const hasExplicitLddc = body.lddcApiUrl !== undefined && String(body.lddcApiUrl || "").trim() !== "";
      if (hasExplicitLddc) {
        const lddcUrl = new URL(String(body.lddcApiUrl));
        await validate(lddcUrl.href, "meting");
        lddcHref = lddcUrl.href;
      }

      const normalizedSource = normalizePlatformSource(body.metingSource);
      if (!["tencent", "netease", "kugou", "lrclib", "kuwo"].includes(normalizedSource)) {
        throw new Error("不支持的音源");
      }
      const metingApiType = ['auto', 'standard', 'single'].includes(body.metingApiType)
        ? body.metingApiType
        : (current.metingApiType || 'auto');
      const allowedLangs = new Set(['roma', 'orig', 'ts']);
      const lyricLangs = Array.isArray(body.lyricLangs)
        ? body.lyricLangs.filter((lang) => allowedLangs.has(lang))
        : (current.lyricLangs || [...DEFAULT_LYRIC_LANGS]);

      const prevRaw = read("settings");
      write("settings", {
        ...(hasExplicitLddc || prevRaw.lddcApiUrl ? { lddcApiUrl: lddcHref } : {}),
        metingApiUrl: url.href,
        metingSource: normalizedSource,
        metingApiType,
        lyricLangs: lyricLangs.length ? lyricLangs : [...DEFAULT_LYRIC_LANGS],
        endpointVersion: 2,
        sourceRevision: 1
      });
      if (hasExplicitLddc) lddcConfigured = true;
      detectedSingleApi = false;
      searches.clear();
      return settings();
    },
  };
}

function httpUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function parseId(url) {
  try {
    return new URL(url).searchParams.get("id");
  } catch {
    return "";
  }
}
export function normalizeLyrics(input, depth = 0) {
  if (depth > 5) return "";
  if (typeof input === "string") {
    try {
      return normalizeLyrics(JSON.parse(input), depth + 1);
    } catch {
      return /^https?:\/\//.test(input) ? "" : input;
    }
  }
  if (!input || typeof input !== "object") return "";
  let text = normalizeLyrics(input.lyric || input.lrc || input.lyrics || input.data, depth + 1);
  const translation = normalizeLyrics(input.tlyric || input.trans || input.translation, depth + 1);
  if (text && translation) text += "\n" + translation.split(/\r?\n/).filter((line) => /\[\d+:\d+/.test(line)).map((line) => `[tr]${line}`).join("\n");
  return text;
}

export async function registerLibraryRoutes(app, config, storage, playerDistDir) {
  if (!storage.deployment) {
    config = {
      ...config
    };
    storage = {
      ...storage,
      deployment: createDeploymentSettings(config, storage)
    };
  }
  const library = createLibrary(config, storage);
  app.get('/api/v1/player-settings', (_request, reply) => reply.header('Cache-Control', 'no-cache').send({
    appearance: library.appearanceDefaults()
  }));
  // Refresh even without visitors; retain the durable snapshot on an outage.
  const refreshTimer = setInterval(() => library.refreshCatalog().catch(error => app.log.warn(error, '曲库后台刷新失败')), 900_000);
  refreshTimer.unref();
  app.addHook('onClose', async () => clearInterval(refreshTimer));
  const sessions = new Map();
  const adminSessions = new Map();
  const adminLoginAttempts = new Map();
  const cookieName = "sky_library";
  const adminCookieName = "sky_library_admin";
  const adminSessionHours = Math.min(24, Math.max(1, Number(config.adminSessionHours) || 12));
  const safeEqual = (left, right) => {
    const a = Buffer.from(String(left || ""));
    const b = Buffer.from(String(right || ""));
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const adminAuthorized = request => {
    const token = String(request.headers.cookie || "").split(";").map(s => s.trim())
      .find(s => s.startsWith(`${adminCookieName}=`))?.slice(adminCookieName.length + 1);
    const session = token && adminSessions.get(token);
    if (!session || session.expires <= Date.now() || session.ip !== request.ip) return false;
    session.expires = Date.now() + adminSessionHours * 3_600_000;
    return true;
  };
  app.get('/internal/library/admin-session', (request, reply) => {
    reply.header('Cache-Control', 'no-store, private');
    return { authenticated: Boolean(adminAuthorized(request)) };
  });
  app.post('/internal/library/admin-login', (request, reply) => {
    reply.header('Cache-Control', 'no-store, private');
    if (request.headers['x-library-request'] !== '1') return reply.code(403).send({ error: '无效请求' });
    if (!config.adminPassword) return reply.code(404).send({ error: '管理员密码尚未配置' });
    const now = Date.now();
    for (const [ip, attempt] of adminLoginAttempts) if (attempt.resetAt <= now) adminLoginAttempts.delete(ip);
    const attempt = adminLoginAttempts.get(request.ip) || { count: 0, resetAt: now + 15 * 60_000 };
    if (attempt.count >= 8) return reply.code(429).send({ error: '登录尝试次数过多，请 15 分钟后重试' });
    if (!safeEqual(request.body?.password, config.adminPassword)) {
      attempt.count += 1;
      adminLoginAttempts.set(request.ip, attempt);
      return reply.code(401).send({ error: '管理员密码不正确' });
    }
    adminLoginAttempts.delete(request.ip);
    const token = crypto.randomBytes(48).toString('base64url');
    adminSessions.set(token, { ip: request.ip, expires: now + adminSessionHours * 3_600_000 });
    const secure = request.protocol === 'https' || request.headers['x-forwarded-proto'] === 'https';
    reply.header('Set-Cookie', `${adminCookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${adminSessionHours * 3600}${secure ? '; Secure' : ''}`);
    return { authenticated: true };
  });
  app.post('/internal/library/admin-logout', (request, reply) => {
    reply.header('Cache-Control', 'no-store, private');
    if (request.headers['x-library-request'] !== '1' || !adminAuthorized(request)) return reply.code(403).send({ error: '管理员未登录' });
    const token = String(request.headers.cookie || '').split(';').map(s => s.trim())
      .find(s => s.startsWith(`${adminCookieName}=`))?.slice(adminCookieName.length + 1);
    if (token) adminSessions.delete(token);
    const secure = request.protocol === 'https' || request.headers['x-forwarded-proto'] === 'https';
    reply.header('Set-Cookie', `${adminCookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`);
    return { authenticated: false };
  });
  const authorized = (request) => {
    const token = String(request.headers.cookie || "").split(";").map((s) => s.trim()).find((s) => s.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    return token && (sessions.get(token) || 0) > Date.now();
  };
  const requireSession = (request, reply, done) => {
    reply.header("Cache-Control", "no-store, private").header("X-Robots-Tag", "noindex, nofollow");
    if (!authorized(request)) return reply.code(404).send({
      error: "Not Found"
    });
    if (request.method !== "GET" && request.headers["x-library-request"] !== "1") return reply.code(403).send({
      error: "无效请求"
    });
    done();
  };
  app.get("/listen", async (request, reply) => {
    reply.header("Cache-Control", "no-store, private").header("X-Robots-Tag", "noindex, nofollow, noarchive");
    const expected = Buffer.from(config.libraryEntryKey);
    const supplied = Buffer.from(String(request.query.key || ""));
    if (expected.length && expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied)) {
      for (const [token, expiry] of sessions)
        if (expiry < Date.now()) sessions.delete(token);
      const token = crypto.randomBytes(32).toString("base64url");
      sessions.set(token, Date.now() + 30 * 86400_000);
      reply.header("Set-Cookie", `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${request.protocol === "https" ? "; Secure" : ""}`);
      return reply.redirect("/listen");
    }
    if (!authorized(request)) return reply.code(404).send("Not Found");
    return reply.sendFile("index.html", playerDistDir, {
      cacheControl: false
    });
  });
  await app.register(async (privateApp) => {
    privateApp.addHook("preHandler", requireSession);
    privateApp.setErrorHandler((error, _request, reply) => reply.code(error.statusCode || 502).send({
      error: error.message
    }));
    registerCommunity(privateApp,library);
    privateApp.get("/catalog", async (request, reply) => {
      const body = JSON.stringify(await library.publicCatalog(request.query.refresh === "1", true));
      const etag = `"${idFor(body)}"`;
      reply.header('Cache-Control', 'private, no-cache').header('ETag', etag).header('Vary', 'Accept-Encoding, Cookie');
      if (request.headers['if-none-match'] === etag) return reply.code(304).send();
      reply.type('application/json; charset=utf-8');
      if (/\bgzip\b/.test(request.headers['accept-encoding'] || '') && body.length > 1024) {
        reply.header('Content-Encoding', 'gzip');
        return reply.send(gzipSync(body));
      }
      return reply.send(body);
    });
    privateApp.get('/catalog-state', () => library.catalogState());
    privateApp.get('/lyrics/:id', request => library.lyrics(request.params.id));
    privateApp.get('/storage-artwork/:id', async (request, reply) => {
      const file = await library.storageArtwork(request.params.id);
      reply.header('Cache-Control', 'private, max-age=86400').header('X-Content-Type-Options', 'nosniff');
      if (file.etag) {
        reply.header('ETag', file.etag);
        if (request.headers['if-none-match'] === file.etag) return reply.code(304).send();
      }
      return reply.type(file.type).send(file.body);
    });
    privateApp.get('/stream/:id', async (request, reply) => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      request.raw.once('aborted', abort);
      reply.raw.once('close', abort);
      const file = await library.stream(request.params.id, request.headers.range, controller.signal);
      const status = file.status || (Number.isFinite(file.start) && Number.isFinite(file.end) ? 206 : 200);
      reply.code(status).type(file.type).header('Accept-Ranges', 'bytes')
        .header('Cache-Control', file.etag ? 'private, max-age=300' : 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff');
      if (file.etag) reply.header('ETag', file.etag);
      if (Number.isFinite(file.length)) reply.header('Content-Length', file.length);
      if (status === 206) reply.header('Content-Range', `bytes ${file.start}-${file.end}/${file.size}`);
      return reply.send(file.stream);
    });
    privateApp.get('/download/:id', async (request, reply) => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      request.raw.once('aborted', abort);
      reply.raw.once('close', abort);
      const file = await library.download(request.params.id, controller.signal);
      if (file.redirect) return reply.header('Referrer-Policy', 'no-referrer').redirect(file.redirect);
      const filename = encodeURIComponent(file.filename || `${request.params.id}.audio`);
      return reply
        .header('Content-Disposition', `attachment; filename*=UTF-8''${filename}`)
        .header('Cache-Control', 'private, no-store')
        .type(file.type || 'application/octet-stream')
        .send(file.stream);
    });
    privateApp.get('/artwork/:kind/:id', async (request, reply) => {
      const {
        type,
        body,
        etag
      } = await library.artwork(request.params.kind, request.params.id);
      reply.header('Cache-Control', 'private, max-age=86400').header('ETag', etag).header('X-Content-Type-Options', 'nosniff');
      if (request.headers['if-none-match'] === etag) return reply.code(304).send();
      return reply.type(type).send(body);
    });
    privateApp.get('/remote-artwork', async (request, reply) => {
      const {
        type,
        body,
        etag
      } = await library.remoteArtwork(String(request.query.url || ''));
      reply.header('Cache-Control', 'private, max-age=86400').header('ETag', etag).header('X-Content-Type-Options', 'nosniff');
      if (request.headers['if-none-match'] === etag) return reply.code(304).send();
      return reply.type(type).send(body);
    });
    privateApp.get("/play/:id", async (request, reply) => reply.header('Referrer-Policy', 'no-referrer').redirect(await library.play(request.params.id)));
    privateApp.register(async adminApp => {
      adminApp.addHook('preHandler', (request, reply, done) => {
        if (!adminAuthorized(request)) return reply.code(403).send({ error: '需要管理员登录' });
        done();
      });
      adminApp.get('/matches/:id', request => library.matches(request.params.id, String(request.query.q || '').slice(0, 200)));
      adminApp.post('/metadata/:id', async request => {
        const result = library.playerTrack(await library.metadata(request.params.id, request.body || {}));
        if (!request.body?.coverOnly) return result;
        const { lyrics, customLyrics, ...summary } = result;
        delete summary.candidates;
        return summary;
      });
      adminApp.get('/meting', () => library.settings());
      adminApp.put('/meting', request => library.saveSettings(request.body || {}));
    });
    privateApp.put("/favorites/:id", async request => library.playerTrack(await library.favorite(request.params.id, request.body?.favorite)));
    privateApp.put("/duration/:id", async request => library.playerTrack(await library.saveDuration(request.params.id, request.body?.duration)));
    privateApp.put("/custom/:id", {
      bodyLimit: 8_000_000
    }, async (request, reply) => {
      if (!adminAuthorized(request)) return reply.code(403).send({ error: '修改曲库资料需要管理员登录' });
      return library.playerTrack(await library.customize(request.params.id, request.body || {}));
    });
    privateApp.get('/playlists', () => library.playlists());
    privateApp.post('/playlists', request => library.savePlaylist(null, request.body || {}));
    privateApp.put('/playlists/:id', request => library.savePlaylist(request.params.id, request.body || {}));
    privateApp.delete('/playlists/:id', request => library.deletePlaylist(request.params.id));
    privateApp.post('/playlists/:id/tracks/:trackId', request => library.playlistTrack(request.params.id, request.params.trackId));
    privateApp.delete('/playlists/:id/tracks/:trackId', request => library.playlistTrack(request.params.id, request.params.trackId, true));
  }, {
    prefix: "/internal/library"
  });
  return library;
}
