import path from "node:path";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import type { PluginApi, PluginContext, PluginDefinition } from "../../base/sdk/index.ts";
import { PluginCatalog } from "./plugin-catalog.ts";
import { PluginManager } from "./plugin-manager.ts";
import { createPluginApiSession, type PluginApiServices } from "../api/plugin-api.ts";

/** Coordinates catalog pointers and live instances without touching playback state. */
export class PluginRuntime {
  readonly catalog: PluginCatalog;
  readonly manager = new PluginManager();

  constructor(rootDir: string) {
    this.catalog = new PluginCatalog(rootDir);
  }

  list() {
    const registry = this.catalog.readRegistry();
    const runtimeEntries = this.manager.list();
    const results = new Map<string, { id: string; version: string; directory: string | null; active: boolean; runtime: unknown }>();
    for (const id of fs.readdirSync(this.catalog.installedDir)) {
      const pluginDir = path.join(this.catalog.installedDir, id);
      if (!fs.statSync(pluginDir).isDirectory() || id.startsWith(".")) continue;
      const versions = fs.readdirSync(pluginDir).filter((version) => fs.statSync(path.join(pluginDir, version)).isDirectory());
      for (const version of versions) {
        const active = registry.active[id] === version;
        let manifest = null;
        try { manifest = this.catalog.readManifest(path.join(pluginDir, version)); } catch { /* Keep corrupt versions visible for removal. */ }
        results.set(`${id}@${version}`, {
          id,
          version,
          name: manifest?.name ?? id,
          types: manifest?.types ?? [],
          directory: path.join(pluginDir, version),
          active,
          runtime: active ? runtimeEntries.find((plugin) => plugin.id === id) ?? null : null,
        });
      }
    }
    return [...results.values()];
  }

  install(sourceDirectory: string) {
    return this.catalog.installDirectory(sourceDirectory);
  }

  installPackage(manifest: unknown, files: Record<string, string>) {
    return this.catalog.installPackage(manifest, files);
  }

  activateVersion(id: string, version: string) {
    return this.catalog.setActive(id, version);
  }

  async activateActive(id: string, api: PluginApi, context: PluginContext) {
    const directory = this.catalog.activeDirectory(id);
    if (!directory) throw new Error(`插件没有活动版本：${id}`);
    const manifest = this.catalog.verifyFiles(directory);
    if (!manifest.entry.server) throw new Error(`插件没有服务端入口：${id}`);
    const entry = path.resolve(directory, manifest.entry.server);
    const module = await import(`${pathToFileURL(entry).href}?v=${Date.now()}`);
    const definition = (module.default ?? module.plugin) as PluginDefinition;
    if (!definition || definition.manifest?.id !== manifest.id || definition.manifest?.version !== manifest.version) {
      throw new Error(`插件入口清单与 plugin.json 不一致：${id}`);
    }
    return this.manager.replace(id, definition, api, context);
  }

  async activateActiveWithServices(id: string, services: PluginApiServices, context: PluginContext) {
    const directory = this.catalog.activeDirectory(id);
    if (!directory) throw new Error(`插件没有活动版本：${id}`);
    const manifest = this.catalog.verifyFiles(directory);
    if (!manifest.entry.server) throw new Error(`插件没有服务端入口：${id}`);
    const entry = path.resolve(directory, manifest.entry.server);
    const module = await import(`${pathToFileURL(entry).href}?v=${Date.now()}`);
    const definition = (module.default ?? module.plugin) as PluginDefinition;
    if (!definition || definition.manifest?.id !== manifest.id || definition.manifest?.version !== manifest.version) {
      throw new Error(`插件入口清单与 plugin.json 不一致：${id}`);
    }
    const session = createPluginApiSession(manifest, services);
    try {
      return await this.manager.replace(id, definition, session.api, context, {
        commit: () => session.commit(),
        dispose: () => session.dispose(),
      });
    } catch (error) {
      session.dispose();
      throw error;
    }
  }
}
