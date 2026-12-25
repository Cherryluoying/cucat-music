import type { AudioAnalysisFrame } from "../audio-api/index.ts";
import type { PlaybackSnapshot, QueueSnapshot, TrackDto } from "../../model/index.ts";
import type { PluginApi, PluginContext, Registration } from "../sdk/index.ts";

export type AudioVisualizationModeId =
  | "wave-line"
  | "wave-packet"
  | "wave-pulse"
  | "spectrum-bars"
  | "spectrum-horizontal"
  | "spectrum-dots"
  | "spectrum-ring"
  | "spectrum-mirror"
  | "envelope-fill"
  | "envelope-upper"
  | "envelope-lower"
  | "envelope-stroke"
  | "envelope-outline";

export type AudioVisualizationOptions = {
  mode: AudioVisualizationModeId;
  color: string;
  barCount?: number;
};

export type AudioVisualizationFrame = AudioAnalysisFrame & {
  playing: boolean;
  progress: number;
};

export type AudioVisualizationInstance = {
  configure?(options: AudioVisualizationOptions): void;
  update(frame: AudioVisualizationFrame): void;
  resize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
};

export abstract class AudioVisualizerBase {
  abstract id: string;
  abstract title: string;
  abstract engine: "pixi-webgl2" | "canvas2d";
  abstract modes: readonly AudioVisualizationModeId[];
  abstract create(
    host: HTMLElement,
    options: AudioVisualizationOptions,
    api: PluginApi,
    context: PluginContext,
  ): Promise<AudioVisualizationInstance>;
};

export type MiniPlayerContext = {
  playback: PlaybackSnapshot;
  queue: QueueSnapshot;
  track: TrackDto | null;
  compact: boolean;
  fullscreen: boolean;
};

export type MiniPlayerInstance = {
  update(context: MiniPlayerContext): void;
  dispose(): void | Promise<void>;
};

export abstract class MiniPlayerBase {
  abstract id: string;
  abstract title: string;
  abstract mount(host: HTMLElement, context: MiniPlayerContext, api: PluginApi, plugin: PluginContext): Promise<MiniPlayerInstance>;
}

export type GlobalThemeTokens = {
  colorScheme: "light" | "dark" | "system";
  variables: Record<`--cucat-${string}`, string>;
};

export class GlobalThemeBase {
  constructor(
    readonly id: string,
    readonly title: string,
    readonly tokens: GlobalThemeTokens,
  ) {}
}

export type BaseUiContribution = AudioVisualizerBase | MiniPlayerBase | GlobalThemeBase;

export class BaseUiRegistry<T extends BaseUiContribution> {
  readonly #items = new Map<string, T>();
  readonly #listeners = new Set<() => void>();

  subscribe(listener: () => void) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  register(item: T): Registration {
    if (!/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(item.id)) throw new Error("UI 扩展 ID 无效");
    if (this.#items.has(item.id)) throw new Error(`UI 扩展已注册：${item.id}`);
    this.#items.set(item.id, item);
    this.#listeners.forEach(listener => listener());
    let disposed = false;
    return {
      id: item.id,
      dispose: () => {
        if (disposed) return;
        disposed = true;
        if (this.#items.get(item.id) === item) {
          this.#items.delete(item.id);
          this.#listeners.forEach(listener => listener());
        }
      },
    };
  }

  get(id: string): T | null {
    return this.#items.get(id) ?? null;
  }

  list(): readonly T[] {
    return [...this.#items.values()];
  }
}
