import type { PluginApi, PluginContext, UiApi } from "../sdk/index.ts";
import { AudioVisualizerBase, BaseUiRegistry, GlobalThemeBase, MiniPlayerBase, type AudioVisualizationOptions, type MiniPlayerContext } from "./index.ts";

export function globalThemeStyle(theme: GlobalThemeBase | null): Record<string,string> {
  if (!theme) return {};
  const { colorScheme, variables } = theme.tokens;
  const style: Record<string,string> = {
    "--cucat-color-scheme": colorScheme === "system" ? "light dark" : colorScheme === "light" ? "light" : "dark",
  };
  for (const [key, value] of Object.entries(variables)) {
    if (!/^--cucat-[a-z0-9-]+$/i.test(key) || typeof value !== "string" || value.length > 120) continue;
    if (/[\x00-\x1f;{}\\]|url\s*\(|expression\s*\(/i.test(value)) continue;
    style[key] = value;
  }
  return style;
}

// The browser host binds each factory to the API of the plugin that registered it.
export type PlayerVisualizer = Omit<AudioVisualizerBase, "create"> & {
  create(host: HTMLElement, options: AudioVisualizationOptions): ReturnType<AudioVisualizerBase["create"]>;
};
export type PlayerMini = Omit<MiniPlayerBase, "mount"> & {
  mount(host: HTMLElement, context: MiniPlayerContext): ReturnType<MiniPlayerBase["mount"]>;
};
export type PlayerUiServices = Pick<UiApi, "registerAudioVisualizer" | "registerMiniPlayer" | "registerGlobalTheme">;

export class PlayerUi {
  readonly visualizers = new BaseUiRegistry<PlayerVisualizer>();
  readonly miniPlayers = new BaseUiRegistry<PlayerMini>();
  readonly themes = new BaseUiRegistry<GlobalThemeBase>();

  services(api: PluginApi, plugin: PluginContext): PlayerUiServices {
    const check = (...permissions: PluginApi["permissions"][number][]) => {
      plugin.signal.throwIfAborted();
      for (const permission of permissions) {
        if (!api.permissions.includes(permission)) throw new Error("缺少权限 " + permission);
      }
    };
    const own = (registration: ReturnType<UiApi["registerTheme"]>) => {
      const dispose = () => {
        plugin.signal.removeEventListener("abort",dispose);
        registration.dispose();
      };
      plugin.signal.addEventListener("abort",dispose,{ once: true });
      return { id: registration.id, dispose };
    };
    return {
      registerAudioVisualizer: definition => {
        check("audio.visualizer", "audio.analyze");
        if (definition.engine === "pixi-webgl2") check("graphics.webgl");
        return own(this.visualizers.register({
          id: definition.id, title: definition.title, engine: definition.engine, modes: [...definition.modes],
          create: (host,options) => definition.create(host,options,api,plugin),
        }));
      },
      registerMiniPlayer: definition => {
        check("ui.mini-player","playback.read","queue.read");
        return own(this.miniPlayers.register({
          id: definition.id, title: definition.title,
          mount: (host,context) => definition.mount(host,context,api,plugin),
        }));
      },
      registerGlobalTheme: definition => {
        check("ui.global-theme");
        const theme = new GlobalThemeBase(definition.id,definition.title,structuredClone(definition.tokens));
        globalThemeStyle(theme);
        return own(this.themes.register(theme));
      },
    };
  }
}
