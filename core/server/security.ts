import dns from "node:dns/promises";
import net from "node:net";

const BILIBILI_HOST_SUFFIXES = [".bilivideo.com", ".bilivideo.cn", ".bilibili.com"];

function isPrivateIp(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (net.isIPv6(address)) {
    const normalized = address.toLowerCase();
    return (
      normalized === "::1" ||
      normalized === "::" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb")
    );
  }
  return true;
}

export async function validateSourceUrl(rawUrl, provider) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("sourceUrl 不是有效 URL");
  }
  if (url.protocol !== "https:") throw new Error("sourceUrl 必须使用 HTTPS");
  if (url.username || url.password) throw new Error("sourceUrl 不允许包含凭据");

  const hostname = url.hostname.toLowerCase();
  if (provider === "bilibili") {
    const accepted = BILIBILI_HOST_SUFFIXES.some(
      (suffix) => hostname === suffix.slice(1) || hostname.endsWith(suffix),
    );
    if (!accepted) throw new Error("B站音频源域名不在允许列表中");
  }

  const addresses = await dns.lookup(hostname, {
    all: true,
    verbatim: true
  });
  if (!addresses.length || addresses.some(({
      address
    }) => isPrivateIp(address))) {
    throw new Error("sourceUrl 解析到了不允许访问的网络地址");
  }
  return url;
}

export function safeHttpUrl(rawUrl, fieldName, {
  allowEmpty = true
} = {}) {
  if (!rawUrl && allowEmpty) return "";
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`${fieldName} 不是有效 URL`);
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error(`${fieldName} 仅支持 HTTP(S)`);
  }
  return url.toString();
}

export function isMobileClient(userAgent) {
  return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger/i.test(userAgent || "");
}