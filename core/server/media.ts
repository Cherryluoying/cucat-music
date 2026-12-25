import {
  createWriteStream
} from "node:fs";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  Readable
} from "node:stream";
import {
  pipeline
} from "node:stream/promises";
import {
  spawn
} from "node:child_process";
import {
  config
} from "./config.ts";
import {
  runtimeConfig
} from "./runtime-config.ts";
import {
  listTracksWithMedia,
  deletePointTrack,
  getTrack,
  mediaDir,
  setMediaStatus,
  writeLog
} from "../../data/repositories/store.ts";
import {
  validateSourceUrl
} from "./security.ts";

const jobs = new Map();
const deletedTrackIds = new Set();

function sourceHeaders(provider) {
  if (provider === "bilibili") {
    const headers = {
      Referer: "https://www.bilibili.com/",
      Origin: "https://www.bilibili.com",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36",
    };
    if (runtimeConfig.bilibiliCookie) headers.Cookie = runtimeConfig.bilibiliCookie;
    return headers;
  }
  return {
    "User-Agent": "Mozilla/5.0 AstrBotMusicGateway/1.0"
  };
}

async function download(track, target) {
  let current = await validateSourceUrl(track.source_url, track.provider);
  for (let redirect = 0; redirect < 5; redirect += 1) {
    const response = await fetch(current, {
      headers: sourceHeaders(track.provider),
      redirect: "manual",
      signal: AbortSignal.timeout(120_000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("音频源返回了无地址的重定向");
      current = await validateSourceUrl(new URL(location, current).toString(), track.provider);
      continue;
    }
    if (!response.ok || !response.body) throw new Error(`下载音频失败: HTTP ${response.status}`);
    const declaredSize = Number(response.headers.get("content-length") || 0);
    if (declaredSize > runtimeConfig.maxSourceBytes) throw new Error("源音频超过大小限制");

    let downloaded = 0;
    const limiter = new TransformStream({
      transform(chunk, controller) {
        downloaded += chunk.byteLength;
        if (downloaded > runtimeConfig.maxSourceBytes) throw new Error("源音频超过大小限制");
        controller.enqueue(chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body.pipeThrough(limiter)), createWriteStream(target));
    return response.headers.get("content-type") || "";
  }
  throw new Error("音频源重定向次数过多");
}

function transcode(input, output) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.ffmpegPath, [
      "-y", "-i", input, "-vn", "-map_metadata", "-1",
      "-c:a", "libmp3lame", "-b:a", "192k", "-ar", "44100", "-ac", "2", output,
    ], {
      windowsHide: true
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`FFmpeg 转码失败 (${code}): ${stderr}`)));
  });
}

async function isMp3File(filePath) {
  let handle;
  try {
    handle = await fs.open(filePath, "r");
    const header = Buffer.alloc(4);
    const result = await handle.read(header, 0, header.length, 0);
    if (result.bytesRead < 2) return false;
    return header.subarray(0, 3).toString("ascii") === "ID3" ||
      (header[0] === 0xff && (header[1] & 0xe0) === 0xe0);
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function processTrack(track) {
  const sourcePath = path.join(mediaDir, `${track.id}.part`);
  const outputPath = path.join(mediaDir, `${track.id}.mp3`);
  setMediaStatus(track.id, "processing");
  writeLog("info", "开始下载并转码音频", {
    trackId: track.id,
    provider: track.provider
  });
  try {
    const contentType = await download(track, sourcePath);
    if (deletedTrackIds.has(track.id) || !getTrack(track.id)) {
      await fs.rm(sourcePath, { force: true });
      return;
    }
    const sourceLooksLikeMp3 = /(?:audio\/mpeg|audio\/mp3)/i.test(contentType) || /\.mp3(?:[?#]|$)/i.test(track.source_url || "") || await isMp3File(sourcePath);
    if (sourceLooksLikeMp3) await fs.rename(sourcePath, outputPath);
    else await transcode(sourcePath, outputPath);
    // The temporary source is only needed while conversion is in progress.
    await fs.rm(sourcePath, {
      force: true
    });
    if (deletedTrackIds.has(track.id) || !getTrack(track.id)) {
      await fs.rm(outputPath, { force: true });
      deletedTrackIds.delete(track.id);
      return;
    }
    setMediaStatus(track.id, "ready", outputPath);
    writeLog("info", "音频转码完成，源文件已删除", {
      trackId: track.id
    });
  } catch (error) {
    await fs.rm(outputPath, {
      force: true
    });
    await fs.rm(sourcePath, {
      force: true
    });
    if (!deletedTrackIds.has(track.id) && getTrack(track.id))
      setMediaStatus(track.id, "failed", null, String(error?.message || error));
    writeLog("error", "音频下载或转码失败", {
      trackId: track.id,
      error: String(error?.message || error),
    });
    throw error;
  }
}

export function ensureMedia(track) {
  if (
    track.media_status === "ready" &&
    track.media_path &&
    fsSync.existsSync(track.media_path)
  ) {
    return Promise.resolve();
  }
  if (!jobs.has(track.id)) {
    const job = processTrack(track).finally(() => {
      jobs.delete(track.id);
      if (!getTrack(track.id)) deletedTrackIds.delete(track.id);
    });
    jobs.set(track.id, job);
  }
  return jobs.get(track.id);
}

export async function deletePointTrackAndMedia(id) {
  const track = getTrack(id);
  if (!track) return null;
  deletedTrackIds.add(id);
  const deleted = deletePointTrack(id);
  const files = new Set([
    track.media_path,
    path.join(mediaDir, `${id}.mp3`),
    path.join(mediaDir, `${id}.part`),
    path.join(mediaDir, `${id}.source`),
  ]);
  for (const filePath of files) {
    if (!filePath) continue;
    try {
      await fs.rm(filePath, { force: true });
    } catch {
      writeLog("warn", "删除曲目缓存文件失败，将由缓存清理任务回收", {
        trackId: id,
        filePath,
      });
    }
  }
  if (!jobs.has(id)) deletedTrackIds.delete(id);
  return deleted;
}

export async function cleanupMediaCache() {
  const activeIds = new Set(jobs.keys());
  let deleted = 0;
  let failed = 0;

  for (const track of listTracksWithMedia()) {
    if (activeIds.has(track.id)) continue;
    const trackFiles = new Set([
      track.media_path,
      path.join(mediaDir, `${track.id}.mp3`),
      path.join(mediaDir, `${track.id}.part`),
      path.join(mediaDir, `${track.id}.source`),
    ]);
    for (const filePath of trackFiles) {
      if (!filePath) continue;
      try {
        if (fsSync.existsSync(filePath)) {
          await fs.rm(filePath, {
            force: true
          });
          deleted += 1;
        }
      } catch {
        failed += 1;
      }
    }
    // Keep metadata/player URLs. A later media request can recreate the cache.
    setMediaStatus(track.id, "pending");
  }

  // Remove orphaned conversion/download files that are no longer referenced by SQLite.
  for (const entry of await fs.readdir(mediaDir, {
      withFileTypes: true
    })) {
    if (!entry.isFile() || !/\.(?:mp3|source|part)$/i.test(entry.name)) continue;
    const fileId = entry.name.split(".", 1)[0];
    if (activeIds.has(fileId)) continue;
    try {
      await fs.rm(path.join(mediaDir, entry.name), {
        force: true
      });
      deleted += 1;
    } catch {
      failed += 1;
    }
  }

  return {
    deleted,
    failed,
    skipped: activeIds.size
  };
}
