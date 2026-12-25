import themeList from "./themes/themes.json";
import type { ThemeRuntimeRegistry } from "../model/index.ts";

// Built-in plugin manifests are discovered through glob imports. Core consumes
// stable descriptors and does not import a concrete plugin by name.
import.meta.glob("./themes/*/theme.scss", { eager: true });
const themeConfigModules = import.meta.glob("./themes/*/config.ts", {
  eager: true,
  import: "default",
});
const modModules = import.meta.glob("./mod/*/index.ts", { eager: true });

const themeConfigs = Object.fromEntries(
  Object.entries(themeConfigModules).map(([file, config]) => [
    file.split("/").at(-2),
    config,
  ]),
);

const mods = Object.values(modModules)
  .flatMap((module) => Object.values(module))
  .filter((value) => value && typeof value === "object" && "id" in value);

const modRegistry = new Map(mods.map((mod) => [mod.id, mod]));

export const themes = Object.freeze(themeList);
export const defaultThemeId = "default";

export function findTheme(id: string) {
  return themes.find((theme) => theme.id === id) || themes[0];
}

export function getThemeAdjustableSettings(themeId: string) {
  return themeConfigs[themeId]?.adjustableSettings ?? [];
}

export function getThemeOverrides(themeId: string) {
  return themeConfigs[themeId]?.themeOverrides ?? {};
}

export function modForTheme(theme: { mod?: string; id?: string } | null) {
  if (!theme) return null;
  return modRegistry.get(theme.mod || theme.id || "") || null;
}

export const registry: ThemeRuntimeRegistry = {
  themes,
  defaultThemeId,
  findTheme,
  getThemeAdjustableSettings,
  getThemeOverrides,
  modForTheme,
};
