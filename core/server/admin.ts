import crypto from "node:crypto";
import { registerCommunityAdmin } from "./community.ts";
import { existsSync } from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import {
  config
} from "./config.ts";
import {
  cleanupMediaCache,
  deletePointTrackAndMedia,
} from "./media.ts";
import {
  publicRuntimeConfig,
  updateRuntimeConfig,
  initializeAdminPassword,
} from "./runtime-config.ts";
import { runtimeConfig } from "./runtime-config.ts";
import {
  getStats,
  getTrack,
  listPointTracks,
  listLogs,
  updatePointTrack,
  writeLog
} from "../../data/repositories/store.ts";
import {
  coverValue,
  registerLibraryAdminRoutes
} from './homepage.ts';
import type { PluginRuntime } from "../lifecycle/plugin-runtime.ts";
import { isLocalDevelopmentRequest, resolveAdminEntryAccess } from "./admin-entry-access.ts";

const ENTRY_COOKIE = "music_admin_entry";
const SESSION_COOKIE = "music_admin_session";
const entryTokens = new Map();
const sessions = new Map();
const loginAttempts = new Map();

function parseCookies(header = "") {
  return Object.fromEntries(
    header.split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
      const index = part.indexOf("=");
      return index < 0 ? [part, ""] : [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
    }),
  );
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function cookie(name, value, maxAge, secure) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function clearCookie(name, secure) {
  return cookie(name, "", 0, secure);
}

function isSecureRequest(request) {
  return request.protocol === "https" || request.headers["x-forwarded-proto"] === "https";
}

function isDevelopmentAdminRequest(request) {
  return isLocalDevelopmentRequest(request.headers["x-cucat-dev-mode"], request.ip);
}

function cleanExpired() {
  const now = Date.now();
  for (const [token, entry] of entryTokens)
    if (entry.expires <= now) entryTokens.delete(token);
  for (const [token, session] of sessions)
    if (session.expires <= now) sessions.delete(token);
  for (const [ip, attempt] of loginAttempts)
    if (attempt.resetAt <= now) loginAttempts.delete(ip);
}

function issueEntry(request, reply) {
  const token = crypto.randomBytes(32).toString("base64url");
  entryTokens.set(token, { expires: Date.now() + 10 * 60_000, ip: request.ip });
  reply.header("Set-Cookie", cookie(ENTRY_COOKIE, token, 600, isSecureRequest(request)));
}

function hasEntry(request) {
  const token = parseCookies(request.headers.cookie)[ENTRY_COOKIE];
  const entry = token ? entryTokens.get(token) : null;
  return Boolean(entry && entry.expires > Date.now() && entry.ip === request.ip);
}

function getSession(request) {
  const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
  const session = token ? sessions.get(token) : null;
  if (!session || session.expires <= Date.now() || session.ip !== request.ip) return null;
  session.expires = Date.now() + config.adminSessionHours * 3_600_000;
  return session;
}

function requireAdmin(request, reply, done) {
  cleanExpired();
  if (request.headers["x-admin-request"] !== "1") {
    return reply.code(404).send({
      error: "Not Found"
    });
  }
  const session = getSession(request);
  if (!session) return reply.code(404).send({
    error: "Not Found"
  });
  request.adminSession = session;
  done();
}

function pointTrackView(track) {
  return {
    id: track.id,
    provider: track.provider,
    title: track.title,
    artist: track.artist,
    album: track.album,
    coverUrl: track.cover_url || "",
    lyrics: track.lyrics || "",
    status: track.media_status,
    error: track.media_status === "failed" ? track.media_error : "",
    updatedAt: track.updated_at,
  };
}

function pointTrackSummary(track) {
  return {
    id: track.id,
    provider: track.provider,
    title: track.title,
    artist: track.artist,
    album: track.album,
    status: track.media_status,
    error: track.media_status === "failed" ? track.media_error : "",
    updatedAt: track.updated_at,
  };
}

export async function registerAdminRoutes(app, adminDistDir, library, pluginRuntime?: PluginRuntime) {
  await app.register(async admin => {
    admin.addHook("preHandler", requireAdmin);
    admin.addHook("onRequest", async (_request, reply) => {
      reply.header("Cache-Control", "private, no-store");
    });
    admin.setErrorHandler((error, _request, reply) => {
      reply.code(error.statusCode || 500).send({ error: error.statusCode ? error.message : "社区数据处理失败" });
    });
    registerCommunityAdmin(admin);
  }, { prefix: "/internal/admin" });
  if (library) await registerLibraryAdminRoutes(app, library, requireAdmin);
  const adminEntry = "core/settings/manage.html";
  const hasAdminBuild = existsSync(path.join(adminDistDir, adminEntry));
  if (hasAdminBuild) await app.register(fastifyStatic, {
    root: adminDistDir,
    prefix: "/manage-assets/",
    decorateReply: false,
    cacheControl: false,
    setHeaders(reply) {
      reply.header("Cache-Control", "no-store, private");
      reply.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    },
    allowedPath(_pathname, _root, request) {
      cleanExpired();
      return hasEntry(request) || Boolean(getSession(request));
    },
  });

  app.get("/manage", async (request, reply) => {
    reply.header("Cache-Control", "no-store, private");
    cleanExpired();
    const entryKey = runtimeConfig.adminEntryKey;
    const keyRequired = runtimeConfig.adminEntryKeyConfigured && !isDevelopmentAdminRequest(request);
    const hasAdminEntry = hasEntry(request);
    const hasAdminSession = Boolean(getSession(request));
    const decision = resolveAdminEntryAccess(
      keyRequired,
      Boolean(entryKey) && safeEqual(request.query?.key, entryKey),
      hasAdminEntry,
      hasAdminSession,
    );
    if (decision === "deny") {
      return reply.code(404).type("text/plain").send("Not Found");
    }
    if (decision !== "allow") issueEntry(request, reply);
    if (request.query?.key !== undefined) return reply.redirect("/manage");
    if (!hasAdminBuild) return reply.code(503).type("text/plain").send("管理端尚未构建，请运行 npm run build");
    reply.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    return reply.sendFile(adminEntry, adminDistDir, {
      cacheControl: false
    });
  });

  app.post("/internal/admin/login", async (request, reply) => {
    reply.header("Cache-Control", "no-store, private");
    cleanExpired();
    if (!runtimeConfig.adminPassword || !hasEntry(request) || request.headers["x-admin-request"] !== "1") {
      return reply.code(404).send({
        error: "Not Found"
      });
    }
    const ip = request.ip;
    const attempt = loginAttempts.get(ip) || {
      count: 0,
      resetAt: Date.now() + 15 * 60_000
    };
    if (attempt.count >= 8) return reply.code(429).send({
      error: "登录失败次数过多，请稍后重试"
    });
    if (!safeEqual(request.body?.password, runtimeConfig.adminPassword)) {
      attempt.count += 1;
      loginAttempts.set(ip, attempt);
      writeLog("warn", "管理后台登录失败", {
        ip
      });
      return reply.code(401).send({
        error: "登录密钥错误"
      });
    }
    loginAttempts.delete(ip);
    const token = crypto.randomBytes(48).toString("base64url");
    sessions.set(token, {
      ip,
      createdAt: Date.now(),
      expires: Date.now() + config.adminSessionHours * 3_600_000
    });
    writeLog("info", "管理后台登录成功", {
      ip
    });
    reply.header("Set-Cookie", [
      cookie(SESSION_COOKIE, token, config.adminSessionHours * 3600, isSecureRequest(request)),
      clearCookie(ENTRY_COOKIE, isSecureRequest(request)),
    ]);
    return {
      ok: true
    };
  });

  app.post("/internal/admin/setup", async (request, reply) => {
    reply.header("Cache-Control", "no-store, private");
    cleanExpired();
    const devRequest = isDevelopmentAdminRequest(request);
    if (runtimeConfig.adminPassword || !hasEntry(request) || request.headers["x-admin-request"] !== "1" ||
        (runtimeConfig.adminEntryKeyConfigured && !devRequest)) {
      return reply.code(404).send({ error: "Not Found" });
    }
    try {
      initializeAdminPassword(request.body?.password);
      writeLog("info", "管理员账户已在后台完成初始化", { ip: request.ip });
      return { ok: true };
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post("/internal/admin/logout", {
    preHandler: requireAdmin
  }, async (request, reply) => {
    reply.header("Cache-Control", "no-store, private");
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (token) sessions.delete(token);
    reply.header("Set-Cookie", clearCookie(SESSION_COOKIE, isSecureRequest(request)));
    return {
      ok: true
    };
  });

  app.get("/internal/admin/session", async (request, reply) => {
    reply.header("Cache-Control", "no-store, private");
    cleanExpired();
    const session = getSession(request);
    if (session) return {
      authenticated: true
    };
    // During development Vite serves /manage itself. Bootstrap its login cookie here.
    if (!hasEntry(request)) {
      const devRequest = isDevelopmentAdminRequest(request);
      if ((runtimeConfig.adminEntryKeyConfigured && !devRequest) || request.headers["x-admin-request"] !== "1") {
        return reply.code(404).send({ error: "Not Found" });
      }
      issueEntry(request, reply);
    }
    return {
      authenticated: false,
      entryGranted: true,
      passwordConfigured: Boolean(runtimeConfig.adminPassword),
      setupRequired: !runtimeConfig.adminPassword,
    };
  });

  app.get("/internal/admin/config", {
    preHandler: requireAdmin
  }, async () => ({
    config: publicRuntimeConfig(),
    stats: getStats(),
  }));

  app.get("/internal/admin/plugins", {
    preHandler: requireAdmin,
  }, async () => ({ plugins: pluginRuntime?.list() ?? [] }));

  app.post("/internal/admin/plugins/install", {
    preHandler: requireAdmin,
    bodyLimit: 55 * 1024 * 1024,
  }, async (request, reply) => {
    if (!pluginRuntime) return reply.code(503).send({ error: "插件运行时不可用" });
    try {
      const body = request.body || {};
      const result = pluginRuntime.installPackage(body.manifest, body.files || {});
      writeLog("info", "管理员安装插件版本", { ip: request.ip, pluginId: result.id, version: result.version });
      return reply.code(201).send({ ok: true, plugin: result });
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post("/internal/admin/plugins/:id/disable", {
    preHandler: requireAdmin,
  }, async (request, reply) => {
    if (!pluginRuntime) return reply.code(503).send({ error: "插件运行时不可用" });
    pluginRuntime.catalog.disable(request.params.id);
    await pluginRuntime.manager.deactivate(request.params.id, "user-disabled");
    return { ok: true, id: request.params.id };
  });

  app.post("/internal/admin/plugins/:id/:version/activate", {
    preHandler: requireAdmin,
  }, async (request, reply) => {
    if (!pluginRuntime) return reply.code(503).send({ error: "插件运行时不可用" });
    try {
      const manifest = pluginRuntime.activateVersion(request.params.id, request.params.version);
      writeLog("info", "管理员切换插件活动版本", { ip: request.ip, pluginId: manifest.id, version: manifest.version });
      return { ok: true, id: manifest.id, version: manifest.version, runtime: "pointer-only" };
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.delete("/internal/admin/plugins/:id/:version", {
    preHandler: requireAdmin,
  }, async (request, reply) => {
    if (!pluginRuntime) return reply.code(503).send({ error: "插件运行时不可用" });
    try {
      const isActiveVersion = pluginRuntime.catalog.readRegistry().active[request.params.id] === request.params.version;
      const runtime = pluginRuntime.manager.list().find((entry) => entry.id === request.params.id);
      if (isActiveVersion && runtime?.active) await pluginRuntime.manager.deactivate(request.params.id, "uninstall");
      if (isActiveVersion) {
        pluginRuntime.catalog.disable(request.params.id);
      }
      pluginRuntime.catalog.removeVersion(request.params.id, request.params.version);
      writeLog("info", "管理员卸载插件版本", { ip: request.ip, pluginId: request.params.id, version: request.params.version });
      return { ok: true, id: request.params.id, version: request.params.version };
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.put("/internal/admin/config", {
    preHandler: requireAdmin
  }, async (request, reply) => {
    try {
      const updated = updateRuntimeConfig(request.body || {});
      if (request.body?.adminEntryKey || request.body?.clearAdminEntryKey === true) entryTokens.clear();
      writeLog("info", "管理后台更新运行配置", {
        ip: request.ip
      });
      app.rescheduleDailyMediaCleanup?.();
      return {
        config: updated,
        stats: getStats()
      };
    } catch (error) {
      return reply.code(400).send({
        error: error.message
      });
    }
  });

  app.get("/internal/admin/point-tracks", {
    preHandler: requireAdmin
  }, async (request) => {
    const result = listPointTracks({
      search: String(request.query?.search || "").slice(0, 100),
      limit: Math.min(200, Math.max(1, Number(request.query?.limit) || 100)),
      offset: Math.max(0, Number(request.query?.offset) || 0),
    });
    return {
      tracks: result.items.map(pointTrackSummary),
      total: result.total,
    };
  });

  app.get("/internal/admin/point-tracks/:id", {
    preHandler: requireAdmin,
  }, async (request, reply) => {
    const track = getTrack(request.params.id);
    if (!track) return reply.code(404).send({ error: "歌曲不存在" });
    return pointTrackView(track);
  });

  app.put("/internal/admin/point-tracks/:id", {
    preHandler: requireAdmin,
    bodyLimit: 8_000_000,
  }, async (request, reply) => {
    const body = request.body || {};
    const title = String(body.title || "").trim().slice(0, 300);
    const artist = String(body.artist || "").trim().slice(0, 300);
    const album = String(body.album || "").trim().slice(0, 300);
    const lyrics = String(body.lyrics || "").slice(0, 500_000);
    if (!title) return reply.code(400).send({ error: "歌曲名称不能为空" });
    let coverUrl;
    try {
      coverUrl = coverValue(body.coverUrl || "");
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
    const updated = updatePointTrack(request.params.id, {
      title,
      artist: artist || "未知歌手",
      album,
      lyrics,
      cover_url: coverUrl,
    });
    if (!updated) return reply.code(404).send({ error: "歌曲不存在" });
    writeLog("info", "管理后台更新点歌歌曲", {
      ip: request.ip,
      trackId: request.params.id,
    });
    return pointTrackView(updated);
  });

  app.delete("/internal/admin/point-tracks/:id", {
    preHandler: requireAdmin,
  }, async (request, reply) => {
    const deleted = await deletePointTrackAndMedia(request.params.id);
    if (!deleted) return reply.code(404).send({ error: "歌曲不存在" });
    writeLog("info", "管理后台删除点歌歌曲", {
      ip: request.ip,
      trackId: request.params.id,
    });
    return { ok: true, id: request.params.id };
  });

  app.get("/internal/admin/logs", {
    preHandler: requireAdmin
  }, async (request) => {
    const level = ["debug", "info", "warn", "error"].includes(request.query?.level) ? request.query.level : "";
    const search = String(request.query?.search || "").slice(0, 100);
    const limit = Math.max(1, Math.min(200, Number.parseInt(request.query?.limit, 10) || 100));
    const offset = Math.max(0, Number.parseInt(request.query?.offset, 10) || 0);
    return listLogs({
      level,
      search,
      limit,
      offset
    });
  });

  app.post("/internal/admin/cleanup", {
    preHandler: requireAdmin
  }, async (request) => {
    const result = await cleanupMediaCache();
    writeLog("info", "管理员手动清理媒体缓存", {
      ip: request.ip,
      ...result
    });
    return {
      ok: true,
      result,
      stats: getStats()
    };
  });
}
