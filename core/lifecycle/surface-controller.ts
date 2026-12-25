import type { PluginManifest } from "../../model/index.ts";
import { loadClientPlugin, type MountedClientPlugin } from "./client-plugin-loader.ts";

export class SurfaceController {
  #mounted: MountedClientPlugin | null = null;

  async switchTo(manifest: PluginManifest | null, root: HTMLElement, mountFallback: () => Promise<void> | void) {
    if (!manifest) {
      await this.#mounted?.dispose();
      this.#mounted = null;
      root.replaceChildren();
      return mountFallback();
    }
    const staging = document.createElement("div");
    staging.dataset.pluginId = manifest.id;
    staging.dataset.pluginVersion = manifest.version;
    try {
      const candidate = await loadClientPlugin(manifest, staging);
      const previous = this.#mounted;
      this.#mounted = candidate;
      root.replaceChildren(staging);
      await previous?.dispose();
    } catch {
      staging.remove();
      if (!this.#mounted) {
        root.replaceChildren();
        await mountFallback();
      }
    }
  }

  async dispose() {
    await this.#mounted?.dispose();
    this.#mounted = null;
  }
}
