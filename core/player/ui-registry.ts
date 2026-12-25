import { h, render, provide, type Component } from "vue";
import { MiniPlayerBase, GlobalThemeBase, type MiniPlayerContext, type MiniPlayerInstance } from "../../base/ui-api/index.ts";
import { playerUiKey } from "../../base/ui-api/vue.ts";
import { PlayerUi } from "../../base/ui-api/player.ts";
import { PixiAudioVisualizer } from "../../base/ui-api/visualizer.ts";

export { globalThemeStyle } from "../../base/ui-api/player.ts";
export { PixiAudioVisualizer as CorePixiAudioVisualizer };

export const playerUi = new PlayerUi();
export const coreAudioVisualizerRegistry = playerUi.visualizers;
export const coreMiniPlayerRegistry = playerUi.miniPlayers;
export const globalThemeRegistry = playerUi.themes;

export const corePixiAudioVisualizer = new PixiAudioVisualizer();
coreAudioVisualizerRegistry.register(corePixiAudioVisualizer);

// The Core wrapper supplies its existing Vue props and event handlers only to built-in views.
// Third-party mini players receive a separate Model snapshot and their own permission facade.
type CoreMiniContext = MiniPlayerContext & { viewProps?: Record<string,unknown> };

export class CoreMiniPlayer extends MiniPlayerBase {
  constructor(readonly id: string, readonly title: string, readonly view: Component) { super(); }
  async mount(host: HTMLElement, state: CoreMiniContext): Promise<MiniPlayerInstance> {
    let disposed = false;
    const update = (next: CoreMiniContext) => {
      if (disposed) return;
      if (next.viewProps) {
        render(h(this.view, { ...next.viewProps, "data-mini-player": this.id }),host);
        return;
      }
      const { track, playback, queue } = next;
      render(h(this.view, {
        current: track && { title: track.title, artist: track.artists.join(" / "), coverUrl: track.artwork?.url },
        position: playback.positionMs/1000, duration: (playback.durationMs || 0)/1000,
        queue: queue.entries, playing: playback.status === "playing", volume: playback.volume,
        mode: playback.shuffle ? "shuffle" : playback.repeat === "one" ? "single" : "list",
        immersive: next.fullscreen, isPhone: next.compact,
        "data-mini-player": this.id,
      }),host);
    };
    update(state);
    return { update, dispose() {
      if (disposed) return;
      disposed = true;
      render(null,host);
    } };
  }
}

export const defaultMiniPlayerId = "core.glass";
export function providePlayerUi(view: Component) {
  provide(playerUiKey, { MiniPlayer: view, services: playerUi.services.bind(playerUi) });
  if (coreMiniPlayerRegistry.get(defaultMiniPlayerId)) return;
  coreMiniPlayerRegistry.register(new CoreMiniPlayer(defaultMiniPlayerId,"悬浮玻璃",view));
  coreMiniPlayerRegistry.register(new CoreMiniPlayer("core.dock","固定底栏",view));
}

export const defaultGlobalTheme = new GlobalThemeBase("cucat.default","雾蓝玻璃",{
  colorScheme: "light",
  variables: {
    "--cucat-surface": "rgb(250 252 255 / 90%)",
    "--cucat-surface-raised": "#edf2fb",
    "--cucat-text": "#1c2940",
    "--cucat-text-muted": "#516584",
    "--cucat-accent": "#3159ac",
    "--cucat-radius": "22px",
    "--cucat-glass-blur": "24px",
  },
});
globalThemeRegistry.register(defaultGlobalTheme);
globalThemeRegistry.register(new GlobalThemeBase("cucat.pearl","珍珠白",{
  colorScheme:"light",
  variables: {
    "--cucat-surface":"rgb(250 252 255 / 90%)", "--cucat-surface-raised":"#edf2fb",
    "--cucat-text":"#1c2940", "--cucat-text-muted":"#516584", "--cucat-accent":"#3159ac",
    "--cucat-radius":"16px", "--cucat-glass-blur":"18px",
  },
}));
globalThemeRegistry.register(new GlobalThemeBase("cucat.ink","墨青",{
  colorScheme:"dark",
  variables: {
    "--cucat-surface":"rgb(12 32 34 / 94%)", "--cucat-surface-raised":"#163636",
    "--cucat-text":"#edfefa", "--cucat-text-muted":"#aed0c9", "--cucat-accent":"#76e4c4",
    "--cucat-radius":"12px", "--cucat-glass-blur":"12px",
  },
}));
