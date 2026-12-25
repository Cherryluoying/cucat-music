import { toRaw } from "vue";

export function readPreference(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(`sky:${key}`)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function savePreference(key, value) {
  localStorage.setItem(`sky:${key}`, JSON.stringify(value));
}
let dbPromise;

function database() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open("sky-music-personal", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("assets");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}
function cloneStorable(value) {
  if (value === undefined || value === null || typeof value !== "object") return value;
  const raw = toRaw(value);
  if (
    raw instanceof ArrayBuffer ||
    ArrayBuffer.isView(raw) ||
    (typeof Blob !== "undefined" && raw instanceof Blob)
  ) {
    return raw;
  }
  return JSON.parse(JSON.stringify(raw));
}

export async function asset(key, value) {
  const db = await database();
  const payload = value === undefined ? undefined : cloneStorable(value);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("assets", payload === undefined ? "readonly" : "readwrite");
    const store = transaction.objectStore("assets");
    const request = payload === undefined ? store.get(key) : store.put(payload, key);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("本地保存失败"));
  });
}
const catalogCache = new Map();
const catalogRequests = new Map();
export async function api(route, options = {}) {
  if (!route.startsWith('/catalog') || route.startsWith('/catalog-state')) return requestApi(route, options);
  if (!catalogRequests.has(route)) catalogRequests.set(route, requestApi(route, options).finally(() => catalogRequests.delete(route)));
  return catalogRequests.get(route);
}
async function requestApi(route, options = {}) {
  const isCatalog = route === '/catalog' || route.startsWith('/catalog?');
  const cached = isCatalog ? catalogCache.get('/catalog') : null;
  let response;
  try {
    response = await fetch(`/internal/library${route}`, {
      ...options,
      headers: {
        ...(options.body != null ? { "Content-Type": "application/json" } : {}),
        "X-Library-Request": "1",
        ...(cached ? { 'If-None-Match': cached.etag } : {}),
        ...options.headers
      },
    });
  } catch {
    throw Object.assign(new Error('与音乐网关的连接中断，请稍后重试'), {
      networkError: true
    });
  }
  if (response.status === 304 && cached) return structuredClone(cached.data);
  let data;
  try {
    data = await response.json();
  } catch {
    throw Object.assign(new Error(`音乐网关返回异常响应（HTTP ${response.status}），请稍后重试`), {
      status: response.status
    });
  }
  if (!response.ok) {
    if (response.status === 403 && ['/meting', '/matches/', '/metadata/'].some(path => route.startsWith(path)))
      window.dispatchEvent(new Event('sky-admin-expired'));
    throw Object.assign(new Error(response.status === 404 ? "音乐库会话已过期，请从私密入口重新打开" : data.error || "请求失败"), {
      status: response.status
    });
  }
  if (isCatalog && response.headers.get('ETag')) catalogCache.set('/catalog', { etag: response.headers.get('ETag'), data: structuredClone(data) });
  return data;
}
