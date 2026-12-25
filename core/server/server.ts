import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import {
  config
} from "./config.ts";
import {
  registerAdminRoutes
} from "./admin.ts";
import {
  cleanupMediaCache,
  ensureMedia
} from "./media.ts";
import {
  cleanupStaleTracks,
  deleteOldLogs,
  findTrack,
  getTrack,
  saveTrack,
  writeLog
} from "../../data/repositories/store.ts";
import {
  runtimeConfig,
  deploymentSettings
} from "./runtime-config.ts";
import {
  isMobileClient,
  safeHttpUrl,
  validateSourceUrl
} from "./security.ts";
import {
  registerLibraryRoutes
} from "./library.ts";
import {
  getSetting,
  setSettings
} from "../../data/repositories/store.ts";
import { PluginRuntime } from "../lifecycle/plugin-runtime.ts";
import { registerRecoveryRoutes } from "./recovery.ts";

// Disable automatic request logs so the hidden management entry key never lands in logs.
const app = Fastify({
  logger: true,
  trustProxy: config.trustProxy,
  disableRequestLogging: true,
});
const pluginRuntime = new PluginRuntime(config.rootDir);
registerRecoveryRoutes(app, pluginRuntime);
await app.register(cors, {
  origin: false
});
app.addHook("onError", async (request, _reply, error) => {
  writeLog("error", "HTTP 请求异常", {
    method: request.method,
    url: request.url.split("?", 1)[0],
    statusCode: error.statusCode || 500,
    error: error.message,
  });
});

function millisecondsUntilDailyTime(rawTime) {
  const match = /^(?:[01]\d|2[0-3]):[0-5]\d$/.exec(rawTime);
  if (!match) throw new Error(`DAILY_CLEANUP_TIME 格式错误: ${rawTime}`);
  const [hour, minute] = rawTime.split(":").map(Number);
  const now = new Date();
  const next = new Date(now);
  next.setHours(hour, minute, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

function scheduleDailyMediaCleanup() {
  const delay = millisecondsUntilDailyTime(runtimeConfig.dailyCleanupTime);
  app.log.info({
      cleanupTime: runtimeConfig.dailyCleanupTime,
      delayMs: delay
    },
    "已安排每日媒体缓存清理",
  );
  const timer = setTimeout(async () => {
    try {
      const result = await cleanupMediaCache();
      deleteOldLogs(Date.now() - runtimeConfig.logRetentionDays * 86_400_000);
      cleanupStaleTracks(Date.now() - runtimeConfig.cacheTtlHours * 3_600_000);
      writeLog("info", "每日媒体缓存清理完成", result);
      app.log.info(result, "每日媒体缓存清理完成");
    } catch (error) {
      app.log.error(error, "每日媒体缓存清理失败");
    } finally {
      scheduleDailyMediaCleanup();
    }
  }, delay);
  timer.unref();
  return timer;
}

function publicTrack(track) {
  const base = config.publicBaseUrl;
  return {
    id: track.id,
    provider: track.provider,
    title: track.title,
    artist: track.artist,
    album: track.album,
    coverUrl: track.cover_url ? `/api/v1/tracks/${encodeURIComponent(track.id)}/artwork` : "",
    officialUrl: track.official_url,
    lyrics: track.lyrics,
    status: track.media_status,
    error: track.media_status === "failed" ? track.media_error : "",
    audioUrl: `${base}/media/${track.id}.mp3`,
    downloadUrl: `${base}/download/${track.id}`,
    playerUrl: `${base}/player/${track.id}`,
    smartJumpUrl: `${base}/jump/${track.id}`,
  };
}

function secretMatches(provided, expected) {
  const expectedBuffer = Buffer.from(String(expected || ""));
  const providedBuffer = Buffer.from(String(provided || ""));
  return expectedBuffer.length > 0 &&
    providedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

function requireApiKey(request, reply, done) {
  const apiKey = runtimeConfig.pluginApiKey;
  if (!apiKey) return reply.code(503).send({
    error: "服务器尚未配置 API_KEY"
  });
  const provided = request.headers.authorization?.replace(/^Bearer\s+/i, "") || request.headers["x-api-key"];
  if (!secretMatches(provided, apiKey)) {
    return reply.code(401).send({
      error: "API key 无效"
    });
  }
  done();
}

app.get("/health", async () => ({
  ok: true
}));

app.post("/api/v1/tracks", {
  preHandler: requireApiKey
}, async (request, reply) => {
  const body = request.body || {};
  const provider = String(body.provider || "").toLowerCase();
  if (!["bilibili", "meting"].includes(provider)) return reply.code(400).send({
    error: "provider 不受支持"
  });
  const sourceKey = String(body.sourceKey || "").trim().slice(0, 256);
  const title = String(body.title || "").trim().slice(0, 300);
  if (!sourceKey || !title || !body.sourceUrl || !body.officialUrl) {
    return reply.code(400).send({
      error: "sourceKey、title、sourceUrl、officialUrl 为必填项"
    });
  }

  let officialUrl;
  let coverUrl;
  try {
    officialUrl = safeHttpUrl(body.officialUrl, "officialUrl", {
      allowEmpty: false
    });
    coverUrl = safeHttpUrl(body.coverUrl, "coverUrl");
  } catch (error) {
    return reply.code(400).send({
      error: error.message
    });
  }

  const existing = findTrack(provider, sourceKey);
  const id = existing?.id || crypto.createHash("sha256").update(`${provider}:${sourceKey}`).digest("hex").slice(0, 24);
  const track = saveTrack({
    id,
    provider,
    source_key: sourceKey,
    title,
    artist: String(body.artist || "未知歌手").trim().slice(0, 300),
    album: String(body.album || "").trim().slice(0, 300),
    cover_url: coverUrl,
    official_url: officialUrl,
    source_url: String(body.sourceUrl),
    lyrics: String(body.lyrics || "").slice(0, 500_000),
  });

  const currentTrack = getTrack(id);
  if (currentTrack.media_status !== "ready") {
    // Downloading and transcoding can take minutes. Keep it outside the HTTP
    // request so reverse proxies cannot terminate the registration midway.
    ensureMedia(currentTrack).catch((error) => request.log.error(error));
  }
  const responseTrack = publicTrack(getTrack(id));
  return reply.code(responseTrack.status === "ready" ? 200 : 202).send(responseTrack);
});

app.get("/api/v1/tracks/:id", async (request, reply) => {
  const track = getTrack(request.params.id);
  if (!track) return reply.code(404).send({
    error: "曲目不存在"
  });
  return publicTrack(track);
});

// Keep third-party artwork same-origin for canvas/WebGL consumers such as AMLL.
// The metadata endpoint is available on deployments that do not expose the
// private library route through their reverse proxy.
app.get("/api/v1/tracks/:id/artwork", async (request, reply) => {
  const track = getTrack(request.params.id);
  if (!track || !track.cover_url) return reply.code(404).send({ error: "artwork unavailable" });
  const dataMatch = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(track.cover_url);
  if (dataMatch) {
    return reply.header("Cache-Control", "private, max-age=86400")
      .header("X-Content-Type-Options", "nosniff")
      .type(dataMatch[1])
      .send(Buffer.from(dataMatch[2], "base64"));
  }
  let url = safeHttpUrl(track.cover_url, "coverUrl");
  const signal = AbortSignal.timeout(15_000);
  for (let hop = 0; hop < 5; hop += 1) {
    await validateSourceUrl(url, "meting");
    const response = await fetch(url, { redirect: "manual", signal });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) return reply.code(502).send({ error: "artwork redirect missing location" });
      url = new URL(location, url).href;
      continue;
    }
    if (!response.ok) return reply.code(502).send({ error: `artwork request failed (${response.status})` });
    const type = response.headers.get("content-type")?.split(";", 1)[0] || "image/jpeg";
    if (!type.startsWith("image/")) {
      await response.body?.cancel();
      return reply.code(502).send({ error: "upstream did not return an image" });
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 5_000_000) {
        await response.body.cancel().catch(() => {});
        return reply.code(502).send({ error: "artwork exceeds 5 MB" });
      }
      chunks.push(chunk);
    }
    return reply.header("Cache-Control", "public, max-age=86400")
      .header("X-Content-Type-Options", "nosniff")
      .type(type)
      .send(Buffer.concat(chunks));
  }
  return reply.code(502).send({ error: "too many artwork redirects" });
});

app.get("/jump/:id", async (request, reply) => {
  const track = getTrack(request.params.id);
  if (!track) return reply.code(404).type("text/plain").send("曲目不存在");
  const mobile = isMobileClient(request.headers["user-agent"]);
  const target = mobile || (!request.headers["user-agent"] && runtimeConfig.unknownClient === "official") ?
    track.official_url :
    `${config.publicBaseUrl}/player/${track.id}`;
  return reply.redirect(target);
});

app.get("/media/:file", async (request, reply) => {
  const id = String(request.params.file).replace(/\.mp3$/i, "");
  const track = getTrack(id);
  if (!track) return reply.code(404).send({
    error: "曲目不存在"
  });
  if (track.media_status !== "ready" || !track.media_path || !fs.existsSync(track.media_path)) {
    if (track.media_status !== "processing") ensureMedia(track).catch((error) => request.log.error(error));
    return reply.code(202).header("Retry-After", "3").send({
      status: track.media_status
    });
  }

  const stat = fs.statSync(track.media_path);
  const range = request.headers.range;
  reply.header("Accept-Ranges", "bytes").header("Cache-Control", "public, max-age=86400").type("audio/mpeg");
  if (!range) return reply.header("Content-Length", stat.size).send(fs.createReadStream(track.media_path));
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) return reply.code(416).header("Content-Range", `bytes */${stat.size}`).send();
  const isSuffixRange = !match[1] && Boolean(match[2]);
  const suffixLength = isSuffixRange ? Number(match[2]) : 0;
  const start = isSuffixRange ?
    Math.max(stat.size - suffixLength, 0) :
    Number(match[1] || 0);
  const end = isSuffixRange ?
    stat.size - 1 :
    match[2] ?
    Math.min(Number(match[2]), stat.size - 1) :
    stat.size - 1;
  if (start > end || start >= stat.size) return reply.code(416).header("Content-Range", `bytes */${stat.size}`).send();
  return reply
    .code(206)
    .header("Content-Range", `bytes ${start}-${end}/${stat.size}`)
    .header("Content-Length", end - start + 1)
    .send(fs.createReadStream(track.media_path, {
      start,
      end
    }));
});

app.get("/download/:id", async (request, reply) => {
  const track = getTrack(request.params.id);
  if (!track || track.media_status !== "ready" || !track.media_path || !fs.existsSync(track.media_path)) {
    return reply.code(404).send({
      error: "音频尚未准备好"
    });
  }
  const filename = `${track.title.replace(/[\\/:*?\"<>|]/g, "_") || track.id}.mp3`;
  return reply.header("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`).type("audio/mpeg").send(fs.createReadStream(track.media_path));
});

const playerDistDir = path.join(config.rootDir, "dist", "player");
const adminDistDir = path.join(config.rootDir, "dist", "admin");
app.get("/", async (request, reply) => {
  const target = runtimeConfig.defaultUiTarget;
  if (target === "core:player") return reply.redirect("/player/default");
  if (target.startsWith("plugin:") || target.startsWith("astrbot:")) {
    const pluginId = target.slice(target.indexOf(":") + 1);
    const active = pluginRuntime.catalog.activeDirectory(pluginId);
    const runtime = pluginRuntime.manager.list().find((entry) => entry.id === pluginId && entry.active);
    if (active && runtime) {
      if (target.startsWith("astrbot:")) return reply.redirect(`/services/${encodeURIComponent(pluginId)}/`);
      return reply.redirect(`/plugins/${encodeURIComponent(pluginId)}/`);
    }
    request.log.warn({ pluginId, target }, "默认 UI 插件未处于活动运行状态，回退到 Core 播放器");
    return reply.redirect("/player/default");
  }
  const key = deploymentSettings.publicValue().libraryEntryKeyConfigured ? config.libraryEntryKey : "";
  return reply.redirect(key ? `/listen?key=${encodeURIComponent(key)}` : "/player/default");
});
// Vite serves the development HTML. Its API routes must also work before the first build.
const playerEntry = path.join(playerDistDir, "core/fallback-theme");
const hasPlayer = fs.existsSync(path.join(playerEntry, "index.html"));
await app.register(fastifyStatic, hasPlayer ? { root: playerDistDir, wildcard: false } : { serve: false });
app.get("/player/:id", async (_request, reply) => {
  if (!hasPlayer) return reply.code(503).type("text/plain").send("播放器尚未构建，请运行 npm run build");
  return reply.sendFile("index.html", playerEntry);
});
const library = await registerLibraryRoutes(app, config, {
  getSetting,
  setSettings,
  deployment: deploymentSettings
}, playerEntry);
await registerAdminRoutes(app, adminDistDir, library, pluginRuntime);

let dailyCleanupTimer = scheduleDailyMediaCleanup();
app.decorate("rescheduleDailyMediaCleanup", () => {
  clearTimeout(dailyCleanupTimer);
  dailyCleanupTimer = scheduleDailyMediaCleanup();
});
cleanupStaleTracks(Date.now() - runtimeConfig.cacheTtlHours * 3_600_000);

await app.listen({
  host: config.host,
  port: config.port
});
