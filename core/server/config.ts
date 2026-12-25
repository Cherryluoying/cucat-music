import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { createDeploymentSettings } from "./deployment-settings.ts";
import { resolveDataDirectory } from "../../data/data-location.ts";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const gatewayStateDir = path.join(rootDir, "gateway-state");
fs.mkdirSync(gatewayStateDir, { recursive: true, mode: 0o700 });

function loadOrCreateEncryptionKey() {
  const keyPath = path.join(gatewayStateDir, "config-encryption.key");
  try {
    const existing = fs.readFileSync(keyPath);
    if (existing.length !== 32) throw new Error("后台配置密钥文件格式无效");
    return existing;
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const key = crypto.randomBytes(32);
  try {
    const descriptor = fs.openSync(keyPath, "wx", 0o600);
    try { fs.writeFileSync(descriptor, key); } finally { fs.closeSync(descriptor); }
    return key;
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    const existing = fs.readFileSync(keyPath);
    if (existing.length !== 32) throw new Error("后台配置密钥文件格式无效");
    return existing;
  }
}

export const config = {
  rootDir,
  host: "0.0.0.0",
  port: 3210,
  publicBaseUrl: "http://127.0.0.1:3210",
  apiKey: "",
  adminEntryKey: "",
  adminPassword: "",
  configEncryptionKey: loadOrCreateEncryptionKey(),
  adminSessionHours: 12,
  ...resolveDataDirectory(rootDir, path.join(rootDir, "data"), {
    migrate: Boolean(process.argv[1] && path.resolve(process.argv[1]) === path.join(rootDir, "core", "server", "server.ts")),
  }),
  ffmpegPath: "ffmpeg",
  maxSourceBytes: 200 * 1024 * 1024,
  cacheTtlMs: 168 * 60 * 60 * 1000,
  dailyCleanupTime: "04:30",
  unknownClient: "player",
  trustProxy: false,
  libraryEntryKey: "",
  openlistUrl: "",
  openlistApiUrl: "",
  openlistRoot: "/",
  openlistToken: "",
  openlistPassword: "",
  lddcApiUrl: "https://api.cucor.cn/music/",
  lddcInternalApiUrl: "",
  metingApiUrl: "https://api.qijieya.cn/meting/",
  metingSource: "kugou",
};

// Read existing saved deployment settings before the repository is opened.
const databasePath = path.join(config.dataDir, "tracks.sqlite");
if (fs.existsSync(databasePath)) {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    if (database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings'").get()) {
      const query = database.prepare("SELECT value FROM settings WHERE key = ?");
      const getSetting = (key, fallback) => query.get(key)?.value ?? fallback;
      createDeploymentSettings(config, { getSetting, setSettings: () => {} });
      const metadata = JSON.parse(getSetting("library:settings", "{}"));
      if (metadata.lddcApiUrl) config.lddcApiUrl = metadata.lddcApiUrl;
      if (metadata.metingApiUrl) config.metingApiUrl = metadata.metingApiUrl;
      if (metadata.metingSource) config.metingSource = metadata.metingSource;
    }
  } finally { database.close(); }
}
