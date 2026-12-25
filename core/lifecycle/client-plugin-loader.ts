import type { PluginManifest } from "../../model/index.ts";
import { validatePluginManifest } from "../../base/sdk/index.ts";

export type MountedClientPlugin = {
  manifest: PluginManifest;
  dispose(): Promise<void>;
};

export type ClientPluginEntry = {
  mount(root: HTMLElement, context: { pluginId: string; version: string }): Promise<(() => void | Promise<void>) | void>;
};

export async function loadClientPlugin(manifest: PluginManifest, root: HTMLElement): Promise<MountedClientPlugin> {
  validatePluginManifest(manifest);
  if (!manifest.entry.client) throw new Error(`插件没有前端入口：${manifest.id}`);
  const module = await import(/* @vite-ignore */ manifest.entry.client) as Partial<ClientPluginEntry>;
  if (typeof module.mount !== "function") throw new Error(`插件前端入口缺少 mount：${manifest.id}`);
  const cleanup = await module.mount(root, { pluginId: manifest.id, version: manifest.version });
  return {
    manifest,
    async dispose() {
      if (typeof cleanup === "function") await cleanup();
      root.replaceChildren();
    },
  };
}
