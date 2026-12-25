import crypto from "node:crypto";
import {
  createDeploymentSettings
} from './deployment-settings.ts';
import {
  config
} from "./config.ts";
import {
  getSetting,
  setSettings
} from "../../data/repositories/store.ts";

const DEFAULTS = {
  bilibili_cookie: "",
  daily_cleanup_time: config.dailyCleanupTime,
  cache_ttl_hours: String(Math.max(1, Math.round(config.cacheTtlMs / 3_600_000))),
  max_source_mb: String(Math.max(1, Math.round(config.maxSourceBytes / 1024 / 1024))),
  unknown_client: config.unknownClient,
  plugin_api_key: "",
  log_retention_days: "14",
  default_ui_target: "core:library",
};
export const deploymentSettings = createDeploymentSettings(config, {
  getSetting,
  setSettings
});
if (getSetting('runtime:imported', '') !== '1') {
  const values = {
    'runtime:imported': '1'
  };
  for (const key of ['daily_cleanup_time', 'cache_ttl_hours', 'max_source_mb', 'unknown_client']) {
    if (!getSetting(key, '')) values[key] = DEFAULTS[key];
  }
  setSettings(values);
}

function numberSetting(key, min, max) {
  const parsed = Number.parseInt(String(getSetting(key, DEFAULTS[key])), 10);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : Number(DEFAULTS[key]);
}

function encryptionKey() {
  if (!config.configEncryptionKey) throw new Error("后台配置密钥不可用");
  return crypto.createHash("sha256").update(config.configEncryptionKey).digest();
}

function encryptSecret(value) {
  const key = encryptionKey();
  if (!value) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `enc:v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${encrypted.toString("base64url")}`;
}

function decryptSecret(value) {
  if (!value?.startsWith("enc:v1:")) return value || "";
  const key = encryptionKey();
  if (!key) return "";
  try {
    const [, , iv, tag, encrypted] = value.split(":");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(encrypted, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return "";
  }
}

export const runtimeConfig = {
  get bilibiliCookie() {
    return decryptSecret(String(getSetting("bilibili_cookie", DEFAULTS.bilibili_cookie) || ""));
  },
  get dailyCleanupTime() {
    return getSetting("daily_cleanup_time", DEFAULTS.daily_cleanup_time);
  },
  get cacheTtlHours() {
    return numberSetting("cache_ttl_hours", 1, 8760);
  },
  get maxSourceBytes() {
    return numberSetting("max_source_mb", 10, 2048) * 1024 * 1024;
  },
  get unknownClient() {
    return getSetting("unknown_client", DEFAULTS.unknown_client) === "official" ? "official" : "player";
  },
  get pluginApiKey() {
    const stored = getSetting("plugin_api_key", "");
    return stored ? decryptSecret(stored) : DEFAULTS.plugin_api_key;
  },
  get logRetentionDays() {
    return numberSetting("log_retention_days", 1, 365);
  },
  get adminEntryKeyConfigured() {
    return Boolean(getSetting("admin_entry_key", ""));
  },
  get adminEntryKey() {
    const stored = String(getSetting("admin_entry_key", "") || "");
    return stored ? decryptSecret(stored) : "";
  },
  get adminPassword() {
    const stored = String(getSetting("admin_password", "") || "");
    return stored ? decryptSecret(stored) : "";
  },
  get defaultUiTarget() {
    return String(getSetting("default_ui_target", DEFAULTS.default_ui_target) || DEFAULTS.default_ui_target);
  },
};

export function publicRuntimeConfig() {
  const cookie = runtimeConfig.bilibiliCookie;
  const apiKey = runtimeConfig.pluginApiKey;
  const adminEntryKey = runtimeConfig.adminEntryKey;
  return {
    bilibiliCookieConfigured: Boolean(cookie),
    bilibiliCookieMasked: cookie ? `${cookie.slice(0, 8)}...${cookie.slice(-4)}` : "",
    dailyCleanupTime: runtimeConfig.dailyCleanupTime,
    cacheTtlHours: runtimeConfig.cacheTtlHours,
    maxSourceMb: Math.round(runtimeConfig.maxSourceBytes / 1024 / 1024),
    unknownClient: runtimeConfig.unknownClient,
    pluginApiKeyConfigured: Boolean(apiKey),
    pluginApiKeyMasked: apiKey ? `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}` : "",
    logRetentionDays: runtimeConfig.logRetentionDays,
    adminEntryKeyConfigured: runtimeConfig.adminEntryKeyConfigured,
    adminEntryKeyMasked: adminEntryKey ? `${adminEntryKey.slice(0, 4)}...${adminEntryKey.slice(-4)}` : "",
    adminPasswordConfigured: Boolean(runtimeConfig.adminPassword),
    defaultUiTarget: runtimeConfig.defaultUiTarget,
  };
}

export function updateRuntimeConfig(input) {
  const dailyCleanupTime = String(input.dailyCleanupTime || "");
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(dailyCleanupTime)) {
    throw new Error("每日清理时间必须使用 HH:MM 格式");
  }
  const cacheTtlHours = Math.max(1, Math.min(8760, Number.parseInt(input.cacheTtlHours, 10) || 168));
  const maxSourceMb = Math.max(10, Math.min(2048, Number.parseInt(input.maxSourceMb, 10) || 200));
  const logRetentionDays = Math.max(1, Math.min(365, Number.parseInt(input.logRetentionDays, 10) || 14));
  const unknownClient = input.unknownClient === "official" ? "official" : "player";
  const defaultUiTarget = typeof input.defaultUiTarget === "string" ? input.defaultUiTarget.trim() : runtimeConfig.defaultUiTarget;
  if (!/^(?:core:(?:library|player)|astrbot:[a-z0-9][a-z0-9._-]{1,63}|plugin:[a-z0-9][a-z0-9._-]{1,63})$/.test(defaultUiTarget)) {
    throw new Error("默认界面目标无效");
  }
  const values = /** @type {any} */ (Object.assign(Object.create(null), {
    daily_cleanup_time: dailyCleanupTime,
    cache_ttl_hours: cacheTtlHours,
    max_source_mb: maxSourceMb,
    unknown_client: unknownClient,
    log_retention_days: logRetentionDays,
    default_ui_target: defaultUiTarget,
  }));
  if (typeof input.bilibiliCookie === "string" && input.bilibiliCookie.trim()) {
    values.bilibili_cookie = encryptSecret(input.bilibiliCookie.trim());
  } else if (input.clearBilibiliCookie === true) {
    values.bilibili_cookie = "";
  }
  if (typeof input.pluginApiKey === "string" && input.pluginApiKey.trim()) {
    if (input.pluginApiKey.trim().length < 16) throw new Error("插件 API Key 至少需要 16 个字符");
    values.plugin_api_key = encryptSecret(input.pluginApiKey.trim());
  }
  if (typeof input.adminEntryKey === "string" && input.adminEntryKey.trim()) {
    const key = input.adminEntryKey.trim();
    if (key.length < 16 || key.length > 256) throw new Error("管理员 URL 入口密钥需要 16–256 个字符");
    values.admin_entry_key = encryptSecret(key);
  }
  if (input.clearAdminEntryKey === true) values.admin_entry_key = "";
  if (typeof input.newAdminPassword === "string" && input.newAdminPassword) {
    const current = Buffer.from(String(input.currentAdminPassword || ""));
    const expected = Buffer.from(runtimeConfig.adminPassword || "");
    if (!expected.length || current.length !== expected.length || !crypto.timingSafeEqual(current, expected)) {
      throw new Error("当前管理员密码不正确");
    }
    const nextPassword = input.newAdminPassword;
    if (nextPassword.length < 12 || nextPassword.length > 256) throw new Error("新管理员密码需要 12–256 个字符");
    values.admin_password = encryptSecret(nextPassword);
  }
  setSettings(values);
  return publicRuntimeConfig();
}

export function initializeAdminPassword(password) {
  if (runtimeConfig.adminPassword) throw new Error("管理员密码已完成初始化，请登录后在设置页修改");
  if (typeof password !== "string" || password.length < 12 || password.length > 256) {
    throw new Error("管理员密码需要 12–256 个字符");
  }
  setSettings({ admin_password: encryptSecret(password) });
}
