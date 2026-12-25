import { h, inject, render, type Component, type InjectionKey } from "vue";
import { MiniPlayerBase, type MiniPlayerContext, type MiniPlayerInstance } from "./index.ts";
import type { PluginApi, PluginContext } from "../sdk/index.ts";

import type { PlayerUiServices } from "./player.ts";

type PlayerUiBindings = {
  MiniPlayer: Component;
  services(api: PluginApi, context: PluginContext): PlayerUiServices;
};
export const playerUiKey: InjectionKey<PlayerUiBindings> = Symbol("cucat.player-ui");

/** Only available below the player root, never in the Core console. */
export function usePlayerUi(): PlayerUiBindings {
  const ui = inject(playerUiKey);
  if (!ui) throw new Error("当前页面没有播放器 UI 宿主");
  return ui;
}

/** Adapter for a Vue view receiving { state, api, plugin }. All controls go through the caller's API. */
export class VueMiniPlayer extends MiniPlayerBase {
  constructor(readonly id: string, readonly title: string, readonly component: Component) { super(); }

  async mount(host: HTMLElement, state: MiniPlayerContext, api: PluginApi, plugin: PluginContext): Promise<MiniPlayerInstance> {
    let disposed = false;
    const update = (next: MiniPlayerContext) => {
      if (!disposed) render(h(this.component, { state: next, api, plugin }),host);
    };
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      plugin.signal.removeEventListener("abort",dispose);
      render(null,host);
    };
    plugin.signal.throwIfAborted();
    plugin.signal.addEventListener("abort", dispose, { once: true });
    try { update(state); } catch (error) { dispose(); throw error; }
    return { update, dispose };
  }
}
