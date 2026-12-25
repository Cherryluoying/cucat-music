import { visualizationSetting } from "../../base/ui-api/modes.ts";
import type { ThemeRuntimeRegistry } from "../../model/index.ts";

export type { ThemeRuntimeRegistry } from "../../model/index.ts";

export const coreThemeRegistry: ThemeRuntimeRegistry = {
  themes: [{ id: "default", name: "默认", description: "Core 内置歌词主题。", entry: "core:fallback-theme" }],
  defaultThemeId: "default",
  findTheme(id) {
    return this.themes.find((theme) => theme.id === id) || this.themes[0];
  },
  getThemeAdjustableSettings() { return [visualizationSetting]; },
  getThemeOverrides() { return {}; },
  modForTheme() { return null; },
};
