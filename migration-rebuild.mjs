import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const target = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(target, "../music_web_gateway");

function remove(relativePath) {
  fs.rmSync(path.join(target, relativePath), { recursive: true, force: true });
}

function ensure(relativePath) {
  fs.mkdirSync(path.join(target, relativePath), { recursive: true });
}

function copyTree(from, to, filter = () => true) {
  fs.cpSync(path.join(source, from), path.join(target, to), {
    recursive: true,
    force: true,
    filter: (item) => filter(item),
  });
}

for (const directory of [
  "core/server",
  "core/fallback-theme",
  "core/fallback-player",
  "core/settings",
  "plugins",
  "shared",
  "assets",
]) remove(directory);

for (const directory of [
  "data/repositories",
  "data/cache",
  "data/storage-adapters",
  "core/player",
  "core/lifecycle",
  "base/sdk",
  "base/theme-api",
  "base/player-api",
  "base/lyric-api",
  "base/audio-api",
  "base/settings-api",
  "model/track",
  "model/lyric",
  "model/playlist",
  "model/playback",
  "model/plugin",
  "shared/validation",
  "shared/events",
  "shared/three",
  "assets/fonts",
  "assets/icons",
  "assets/images",
  "assets/fallback",
]) ensure(directory);

copyTree("src", "core/server");
copyTree("web", "core/fallback-theme");
copyTree("plugins", "plugins", (item) => !item.includes(`${path.sep}node_modules${path.sep}`));
copyTree("shared", "shared");
copyTree("fonts", "assets");

function move(from, to) {
  const sourcePath = path.join(target, from);
  const targetPath = path.join(target, to);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.renameSync(sourcePath, targetPath);
}

move("core/server/store.js", "data/repositories/store.js");
move("core/server/storage-adapters.js", "data/storage-adapters/index.js");
move("core/server/artwork-cache.js", "data/cache/artwork-cache.js");
move("core/server/data-location.js", "data/data-location.js");
move("core/fallback-theme/manage.html", "core/settings/manage.html");
move("core/fallback-theme/src/AdminApp.vue", "core/settings/AdminApp.vue");
move("core/fallback-theme/src/admin-main.js", "core/settings/admin-main.js");
move("core/fallback-theme/src/admin.css", "core/settings/admin.css");

for (const file of ["LibraryAdmin.vue", "PointTrackAdmin.vue", "SystemSettings.vue"]) {
  move(`core/fallback-theme/src/components/${file}`, `core/settings/components/${file}`);
}
for (const file of [
  "MainMiniplayer.vue",
  "MainMiniplay.vue",
  "main-miniplayer.js",
  "main-miniplay.js",
  "main-miniplayer.css",
]) {
  move(`core/fallback-theme/src/components/${file}`, `core/fallback-player/${file}`);
}

function walk(directory) {
  const result = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...walk(fullPath));
    else result.push(fullPath);
  }
  return result;
}

const sourceRoots = ["core", "shared", "plugins", "data"].map((item) => path.join(target, item));
for (const root of sourceRoots) {
  for (const file of walk(root)) {
    if (!file.endsWith(".js")) continue;
    if (file.includes(`${path.sep}node_modules${path.sep}`) || file.includes(`${path.sep}vendor${path.sep}`)) continue;
    if (file.endsWith(`${path.sep}rollup.bundle.js`)) continue;
    fs.renameSync(file, file.slice(0, -3) + ".ts");
  }
}

for (const root of [path.join(target, "core"), path.join(target, "plugins"), path.join(target, "shared")]) {
  for (const file of walk(root)) {
    if (!file.endsWith(".css")) continue;
    if (file.includes(`${path.sep}node_modules${path.sep}`) || file.includes(`${path.sep}vendor${path.sep}`) || file.includes(`${path.sep}lib${path.sep}`)) continue;
    fs.renameSync(file, file.slice(0, -4) + ".scss");
  }
}

const editableRoots = ["core", "shared", "plugins", "data", "base", "model"]
  .map((item) => path.join(target, item))
  .filter((item) => fs.existsSync(item));
for (const root of editableRoots) {
  for (const file of walk(root)) {
    if (!/[.]ts$|[.]vue$|[.]scss$/.test(file)) continue;
    let text = fs.readFileSync(file, "utf8");
    text = text.replace(/(from\s+["'](?:\.\.?\/)[^"']+)\.js(["'])/g, "$1.ts$2");
    text = text.replace(/(import\s+["'](?:\.\.?\/)[^"']+)\.css(["'])/g, "$1.scss$2");
    fs.writeFileSync(file, text);
  }
}

function replace(relativePath, pairs) {
  const file = path.join(target, relativePath);
  let text = fs.readFileSync(file, "utf8");
  for (const [from, to] of pairs) text = text.replaceAll(from, to);
  fs.writeFileSync(file, text);
}

replace("core/server/config.ts", [
  ["from './data-location.ts'", "from '../../data/data-location.ts'"],
  ['path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")', 'path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")'],
  ["path.join(rootDir, 'src', 'server.js')", "path.join(rootDir, 'core', 'server', 'server.ts')"],
]);
replace("core/server/deployment-settings.ts", [["from './data-location.ts'", "from '../../data/data-location.ts'"]]);
for (const file of ["admin.ts", "media.ts", "runtime-config.ts", "server.ts"]) {
  replace(`core/server/${file}`, [["from \"./store.ts\"", "from \"../../data/repositories/store.ts\""]]);
}
replace("core/server/library.ts", [
  ["from './artwork-cache.ts'", "from '../../data/cache/artwork-cache.ts'"],
  ["from './storage-adapters.ts'", "from '../../data/storage-adapters/index.ts'"],
  ["from './store.ts'", "from '../../data/repositories/store.ts'"],
  ["from '../shared/appearance.ts'", "from '../../shared/appearance.ts'"],
]);
replace("data/repositories/store.ts", [
  ["from './data-location.ts'", "from '../data-location.ts'"],
  ['from "./config.ts"', 'from "../../core/server/config.ts"'],
]);

for (const file of walk(path.join(target, "core/fallback-theme"))) {
  if (!/[.]ts$|[.]vue$/.test(file)) continue;
  replace(file.slice(target.length + 1), [
    ["../../plugins/", "../../../plugins/"],
    ["../../../shared/", "../../../../shared/"],
  ]);
}
replace("core/settings/components/SystemSettings.vue", [["../../../../shared/", "../../../shared/"], ["../../../../plugins/", "../../../plugins/"]]);
replace("core/settings/components/LibraryAdmin.vue", [["../../../../shared/", "../../../shared/"], ["../lib/image.ts", "../../fallback-theme/src/lib/image.ts"]]);
replace("core/settings/components/PointTrackAdmin.vue", [["../lib/image.ts", "../../fallback-theme/src/lib/image.ts"]]);
replace("core/fallback-theme/src/SkyApp.vue", [["./components/MainMiniplay.vue", "../../fallback-player/MainMiniplay.vue"]]);
replace("core/fallback-theme/src/main.ts", [["./components/main-miniplayer.scss", "../../fallback-player/main-miniplayer.scss"]]);
replace("core/fallback-player/MainMiniplayer.vue", [["./SkyIcon.vue", "../fallback-theme/src/components/SkyIcon.vue"], ["./Artwork.vue", "../fallback-theme/src/components/Artwork.vue"], ["../lib/lyrics.ts", "../fallback-theme/src/lib/lyrics.ts"]]);
for (const file of walk(path.join(target, "plugins"))) {
  if (!/[.]ts$|[.]vue$/.test(file)) continue;
  replace(file.slice(target.length + 1), [["../../../../web/src/", "../../../../core/fallback-theme/src/"]]);
}

replace("core/fallback-theme/index.html", [["/src/main.js", "/core/fallback-theme/src/main.ts"]]);
replace("core/settings/manage.html", [["/src/admin-main.js", "/core/settings/admin-main.ts"]]);
replace("plugins/themes/index.ts", [["theme.css", "theme.scss"], ["config.js", "config.ts"]]);

for (const file of ["vite.config.js", "playwright.config.js"]) {
  const sourcePath = path.join(source, file);
  const targetPath = path.join(target, file.replace(/\.js$/, ".ts"));
  fs.copyFileSync(sourcePath, targetPath);
}
replace("vite.config.ts", [
  ['normalizedId.includes("/plugins/","/shared/", "/web/src/lib/", "/web/src/components/")', 'normalizedId.includes("/plugins/") || normalizedId.includes("/shared/") || normalizedId.includes("/core/fallback-theme/src/lib/") || normalizedId.includes("/core/fallback-theme/src/components/")'],
  ['if (!normalizedId.includes("/plugins/") || normalizedId.includes("/shared/") || normalizedId.includes("/core/fallback-theme/src/lib/") || normalizedId.includes("/core/fallback-theme/src/components/")) return null;', 'if (!normalizedId.includes("/plugins/") && !normalizedId.includes("/shared/") && !normalizedId.includes("/core/fallback-theme/src/lib/") && !normalizedId.includes("/core/fallback-theme/src/components/")) return null;'],
  ['request.url = "/manage.html"', 'request.url = "/core/settings/manage.html"'],
  ['root: "web"', 'root: projectDir'],
  ['publicDir: isAdminBuild ? false : "../fonts"', 'publicDir: isAdminBuild ? false : "assets"'],
  ['outDir: isAdminBuild ? "../dist/admin" : "../dist/player"', 'outDir: isAdminBuild ? "dist/admin" : "dist/player"'],
  ['path.join(projectDir, "web", isAdminBuild ? "manage.html" : "index.html")', 'path.join(projectDir, isAdminBuild ? "core/settings/manage.html" : "core/fallback-theme/index.html")'],
]);

const packagePath = path.join(target, "package.json");
const packageJson = JSON.parse(fs.readFileSync(packagePath, "utf8"));
packageJson.name = "cucat-music";
packageJson.scripts["dev:server"] = "tsx watch core/server/server.ts";
packageJson.scripts.start = "tsx core/server/server.ts";
packageJson.devDependencies = {
  ...packageJson.devDependencies,
  sass: "^1.89.2",
  typescript: "^5.8.3",
  tsx: "^4.19.4",
};
packageJson.dependencies = {
  ...packageJson.dependencies,
  "interactjs": "^1.10.27",
};
fs.writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

console.log("CucatMusic source migration completed");
