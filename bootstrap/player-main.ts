import { createApp } from "vue";
import App from "../core/fallback-theme/src/App.vue";
import { coreThemeRegistry } from "../core/player/theme-registry.ts";
import type { ThemeRuntimeRegistry } from "../model/index.ts";
import "../core/fallback-theme/src/style.scss";
import "../core/fallback-theme/src/modern.scss";
import "../core/fallback-theme/src/player-layout.scss";
import "../shared/ui/miniplayer/main-miniplayer.scss";
import "../core/fallback-theme/src/collections.scss";
import "../shared/ui/liquid-glass.scss";
import "../shared/ui/global-theme.scss";

async function startPlayer() {
  let themeRegistry: ThemeRuntimeRegistry = coreThemeRegistry;
  try {
    // Optional built-in packs are composed outside Core. A module evaluation
    // failure must leave the compiled-in fallback player available.
    const optionalThemes = await import("../plugins/registry.ts");
    themeRegistry = optionalThemes.registry;
  } catch (error) {
    console.error("Optional theme registry failed to load. Starting Core fallback UI.", error);
  }

  createApp(App).provide("cucat-theme-registry", themeRegistry).mount("#app");
}

void startPlayer();
