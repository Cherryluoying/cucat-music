import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { validatePluginManifest } from "../../base/sdk/index.ts";
import type { PluginManifest } from "../../model/index.ts";

type Registry = { active: Record<string, string> };

export class PluginCatalog {
  readonly installedDir: string;
  readonly registryFile: string;

  constructor(readonly rootDir: string) {
    this.installedDir = path.join(rootDir, "plugins", "installed");
    this.registryFile = path.join(rootDir, "plugins", "registry.json");
    fs.mkdirSync(this.installedDir, { recursive: true });
  }

  readRegistry(): Registry {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.registryFile, "utf8"));
      return { active: parsed?.active && typeof parsed.active === "object" ? parsed.active : {} };
    } catch (error) {
      if (error?.code === "ENOENT") return { active: {} };
      throw error;
    }
  }

  readManifest(directory: string): PluginManifest {
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, "plugin.json"), "utf8"));
    validatePluginManifest(manifest);
    return manifest;
  }

  verifyFiles(directory: string, manifest = this.readManifest(directory)) {
    const realDirectory = fs.realpathSync(directory);
    for (const [relative, expected] of Object.entries(manifest.files)) {
      const file = path.resolve(directory, relative);
      const relativeToRoot = path.relative(directory, file);
      if (!relativeToRoot || relativeToRoot.startsWith(`..${path.sep}`) || path.isAbsolute(relativeToRoot)) {
        throw new Error(`插件文件路径越界：${relative}`);
      }
      const realFile = fs.realpathSync(file);
      const realRelative = path.relative(realDirectory, realFile);
      if (!realRelative || realRelative.startsWith(`..${path.sep}`) || path.isAbsolute(realRelative)) {
        throw new Error(`插件文件符号链接越界：${relative}`);
      }
      if (!fs.statSync(realFile).isFile()) throw new Error(`插件文件不存在：${relative}`);
      const actual = `sha256-${crypto.createHash("sha256").update(fs.readFileSync(realFile)).digest("hex")}`;
      if (actual !== expected) throw new Error(`插件文件哈希不匹配：${relative}`);
    }
    return manifest;
  }

  installDirectory(sourceDirectory: string) {
    const manifest = this.verifyFiles(sourceDirectory);
    const pluginDir = path.join(this.installedDir, manifest.id);
    const versionDir = path.join(pluginDir, manifest.version);
    if (fs.existsSync(versionDir)) throw new Error(`插件版本已存在：${manifest.id}@${manifest.version}`);
    fs.mkdirSync(pluginDir, { recursive: true });
    const temporary = path.join(pluginDir, `.staging-${manifest.version}-${process.pid}`);
    fs.rmSync(temporary, { recursive: true, force: true });
    fs.cpSync(sourceDirectory, temporary, { recursive: true, errorOnExist: true });
    fs.renameSync(temporary, versionDir);
    return { manifest, directory: versionDir };
  }

  installPackage(manifestValue: unknown, files: Record<string, string>, maxBytes = 50 * 1024 * 1024) {
    const stageRoot = path.join(this.installedDir, `.upload-${process.pid}-${Date.now()}`);
    fs.mkdirSync(stageRoot, { recursive: false });
    try {
      const manifestFile = path.join(stageRoot, "plugin.json");
      fs.writeFileSync(manifestFile, JSON.stringify(manifestValue), { flag: "wx", mode: 0o600 });
      const manifest = this.readManifest(stageRoot);
      const declaredFiles = new Set(Object.keys(manifest.files));
      let totalBytes = 0;
      for (const [relative, encoded] of Object.entries(files)) {
        if (typeof encoded !== "string" || encoded.length > maxBytes * 2) throw new Error(`插件文件编码无效：${relative}`);
        const normalized = relative.replaceAll("\\", "/");
        if (!declaredFiles.has(normalized)) throw new Error(`插件包包含未声明文件：${relative}`);
        if (normalized.startsWith("/") || normalized.split("/").some((part) => !part || part === "." || part === "..")) {
          throw new Error(`插件文件路径无效：${relative}`);
        }
        const bytes = Buffer.from(encoded, "base64");
        if (bytes.toString("base64") !== encoded.replace(/\s+/g, "")) throw new Error(`插件文件必须使用标准 Base64：${relative}`);
        totalBytes += bytes.byteLength;
        if (totalBytes > maxBytes) throw new Error("插件包超过大小限制");
        const destination = path.resolve(stageRoot, ...normalized.split("/"));
        const relativeToRoot = path.relative(stageRoot, destination);
        if (!relativeToRoot || relativeToRoot.startsWith(`..${path.sep}`) || path.isAbsolute(relativeToRoot)) {
          throw new Error(`插件文件路径越界：${relative}`);
        }
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, bytes, { flag: "wx", mode: 0o600 });
      }
      for (const relative of declaredFiles) {
        if (!Object.hasOwn(files, relative)) throw new Error(`插件包缺少清单文件：${relative}`);
      }
      this.verifyFiles(stageRoot, manifest);
      const result = this.installDirectory(stageRoot);
      return { id: manifest.id, version: manifest.version, directory: result.directory };
    } finally {
      fs.rmSync(stageRoot, { recursive: true, force: true });
    }
  }

  setActive(id: string, version: string) {
    const directory = path.join(this.installedDir, id, version);
    const manifest = this.verifyFiles(directory);
    if (manifest.id !== id || manifest.version !== version) throw new Error("活动插件指针与清单不一致");
    const registry = this.readRegistry();
    registry.active[id] = version;
    const temporary = `${this.registryFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(registry, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, this.registryFile);
    return manifest;
  }

  disable(id: string) {
    const registry = this.readRegistry();
    delete registry.active[id];
    const temporary = `${this.registryFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(registry, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, this.registryFile);
  }

  removeVersion(id: string, version: string) {
    if (!/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(id) || !/^[0-9][a-z0-9.+-]{0,63}$/i.test(version)) {
      throw new Error("插件 ID 或版本号无效");
    }
    const registry = this.readRegistry();
    if (registry.active[id] === version) throw new Error("请先停用此版本再卸载");
    const pluginRoot = path.resolve(this.installedDir, id);
    const versionDir = path.resolve(pluginRoot, version);
    if (path.dirname(versionDir) !== pluginRoot || !fs.existsSync(versionDir)) {
      throw new Error("插件版本不存在");
    }
    fs.rmSync(versionDir, { recursive: true, force: false });
    if (fs.existsSync(pluginRoot) && fs.readdirSync(pluginRoot).length === 0) fs.rmdirSync(pluginRoot);
  }

  activeDirectory(id: string) {
    const version = this.readRegistry().active[id];
    return version ? path.join(this.installedDir, id, version) : null;
  }
}
