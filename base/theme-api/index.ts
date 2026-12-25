import type { PluginHandle, PluginApi, PluginContext } from "../sdk/index.ts";

export type ThemeMount = { element: HTMLElement; dispose(): void };
export type ThemeDefinition = {
  id: string;
  mount(host: HTMLElement, api: PluginApi, context: PluginContext): Promise<ThemeMount>;
  dispose?(reason: "switch" | "crash" | "shutdown"): Promise<void>;
};
export type ThemePluginHandle = PluginHandle & { theme: ThemeDefinition };
