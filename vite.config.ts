import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import JavaScriptObfuscator from "javascript-obfuscator";

const projectDir = path.dirname(fileURLToPath(import.meta.url));
function obfuscateBlueBloom() {
  return {
    name: "obfuscate-blue-bloom",
    enforce: "post",
    apply: "build",
    transform(code, id) {
      const sourceId = id.split("?", 1)[0];
      // 统一 Windows 和 POSIX 的路径分隔符。
      const normalizedId = sourceId.replaceAll("\\", "/").toLowerCase();
      // Keep CommonJS require calls statically resolvable in nested plugin dependencies.
      if (normalizedId.includes("/node_modules/")) return null;
      if (!normalizedId.includes("/plugins/") && !normalizedId.includes("/shared/")) return null;
      if (!/\.(?:js|ts|vue)$/.test(sourceId)) return null;

      const result = JavaScriptObfuscator.obfuscate(code, {
        compact: true,
        controlFlowFlattening: true,
        controlFlowFlatteningThreshold: 0.75,
        deadCodeInjection: false,
        identifierNamesGenerator: "hexadecimal",
        renameGlobals: false,
        renameProperties: false,
        selfDefending: false,
        stringArray: true,
        stringArrayEncoding: ["base64"],
        stringArrayThreshold: 1,
        transformObjectKeys: false,
        unicodeEscapeSequence: false,
      });

      return { code: result.getObfuscatedCode(), map: null };
    },
  };
}

export default defineConfig(({ mode }) => {
  const isAdminBuild = mode === "admin";
  const isPlayerBuild = mode === "player";

  return {
    plugins: [
      vue(),
      obfuscateBlueBloom(),
      ...(isPlayerBuild ? [{
        name: "clean-static-output",
        buildStart() {
          fs.rmSync(path.join(projectDir, "dist"), { recursive: true, force: true });
        },
      }] : []),
      {
        name: "manage-dev-entry",
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            const url = request.url || "/";
            const parsedUrl = new URL(url, "http://vite.local");
            const pathname = parsedUrl.pathname;
            if (pathname === "/manage" || pathname.startsWith("/manage/")) {
              if (pathname === "/manage" && parsedUrl.searchParams.has("key")) {
                void fetch(`http://127.0.0.1:3210${url}`, {
                  redirect: "manual",
                  signal: AbortSignal.timeout(5000),
                }).then(async (upstream) => {
                  const cookies = upstream.headers.getSetCookie?.() || [];
                  if (cookies.length) response.setHeader("Set-Cookie", cookies);
                  const location = upstream.headers.get("location");
                  if (location) response.setHeader("Location", location);
                  response.setHeader("Cache-Control", "no-store, private");
                  response.statusCode = upstream.status;
                  response.end(await upstream.text());
                }).catch((error) => {
                  response.statusCode = 503;
                  response.setHeader("Content-Type", "text/plain; charset=utf-8");
                  response.end(`管理入口验证服务不可用，${error instanceof Error ? error.message : String(error)}`);
                });
                return;
              }
              request.url = `/core/settings/manage.html${url.slice(pathname.length)}`;
            } else if (
              pathname === "/" ||
              pathname === "/listen" ||
              pathname.startsWith("/player/")
            ) {
              request.url = `/core/fallback-theme/index.html${url.slice(pathname.length)}`;
            }
            next();
          });
        },
      },
    ],
    resolve: {
      alias: {
        "@applemusic-like-lyrics/core/style.css": path.resolve(projectDir, "node_modules/@applemusic-like-lyrics/core/dist/style.css"),
        "@applemusic-like-lyrics/core": path.resolve(projectDir, "node_modules/@applemusic-like-lyrics/core/dist/amll-core.mjs"),
        "@applemusic-like-lyrics/vue": path.resolve(projectDir, "node_modules/@applemusic-like-lyrics/vue/dist/amll-vue.mjs"),
      },
    },
    root: projectDir,
    base: isAdminBuild ? "/manage-assets/" : "/",
    publicDir: isAdminBuild ? false : "assets",
    build: {
      // Keep the general app build small; Blue-Bloom gets targeted obfuscation above.
      minify: "terser",
      sourcemap: false,
      terserOptions: {
        compress: { passes: 2 },
        mangle: { toplevel: true, safari10: true },
        format: { comments: false },
      },
      outDir: isAdminBuild ? "dist/admin" : "dist/player",
      emptyOutDir: true,
      rollupOptions: {
        input: path.join(projectDir, isAdminBuild ? "core/settings/manage.html" : "core/fallback-theme/index.html"),
          output: {
            manualChunks(id) {
              const normalized = id.replaceAll("\\", "/");
              if (normalized.includes("node_modules/pixi.js") || normalized.includes("node_modules/@pixi/")) return "pixi";
              if (normalized.includes("node_modules/node-vibrant") || normalized.includes("node_modules/@vibrant/")) return "image-palette";
              if (normalized.includes("node_modules/three")) return "three-runtime";
              if (normalized.includes("node_modules/@applemusic-like-lyrics")) return "amll";
              if (normalized.includes("/plugins/mod/apple-music/lib/amll-react-full.bundle.mjs")) return "apple-amll";
              if (normalized.includes("node_modules/react") || normalized.includes("node_modules/jotai")) return "react-runtime";
              if (normalized.includes("node_modules/vue") || normalized.includes("node_modules/@vue/")) return "vue-runtime";
              return undefined;
            },
          },
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/api": "http://127.0.0.1:3210",
        "/internal": {
          target: "http://127.0.0.1:3210",
          configure(proxy) {
            proxy.on("proxyReq", (proxyRequest) => proxyRequest.setHeader("X-Cucat-Dev-Mode", "1"));
          },
        },
        "/media": "http://127.0.0.1:3210",
        "/download": "http://127.0.0.1:3210",
        "/jump": "http://127.0.0.1:3210",
      },
    },
  };
});

