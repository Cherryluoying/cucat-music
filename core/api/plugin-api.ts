import { randomUUID } from "node:crypto";
import type { PluginApi, Registration } from "../../base/sdk/index.ts";
import type { PluginManifest, Permission } from "../../model/index.ts";
import { requirePermission } from "../../base/sdk/index.ts";

export type PluginApiServices = Omit<PluginApi, "plugin" | "permissions">;

export type PluginApiSession = {
  api: PluginApi;
  commit(): void;
  dispose(): void;
  readonly committed: boolean;
};

/** Wraps every capability with the manifest permission and owns its registrations. */
export function createPluginApiSession(manifest: PluginManifest, services: PluginApiServices): PluginApiSession {
  const registrations = new Map<string, { registration: Registration | null; activate: () => Registration; disposed: boolean }>();
  let committed = false;
  let disposed = false;
  const permissions = Object.freeze([...new Set(manifest.permissions)]);
  const assert = (permission: Permission) => {
    if (disposed) throw new Error("插件能力已撤销");
    requirePermission(permissions, permission);
  };
  const track = (activate: () => Registration) => {
    if (disposed) {
      throw new Error("插件能力已撤销");
    }
    const id = randomUUID();
    const record = { registration: null as Registration | null, activate, disposed: false };
    registrations.set(id, record);
    if (committed) record.registration = activate();
    return {
      id,
      dispose() {
        const current = registrations.get(id);
        if (!current) return;
        current.disposed = true;
        current.registration?.dispose();
        registrations.delete(id);
      },
    };
  };
  const storagePermission = (operation: "storage.read" | "storage.write") => assert(operation);

  const api: PluginApi = {
    plugin: Object.freeze({ id: manifest.id, version: manifest.version }),
    permissions,
    playback: {
      getSnapshot(signal) { assert("playback.read"); return services.playback.getSnapshot(signal); },
      play(signal) { assert("playback.control"); return services.playback.play(signal); },
      pause(signal) { assert("playback.control"); return services.playback.pause(signal); },
      seek(positionMs, signal) { assert("playback.control"); return services.playback.seek(positionMs, signal); },
      setVolume(volume, signal) { assert("playback.control"); return services.playback.setVolume(volume, signal); },
    },
    queue: {
      getSnapshot(signal) { assert("queue.read"); return services.queue.getSnapshot(signal); },
      add(track, signal) { assert("queue.write"); return services.queue.add(track, signal); },
      remove(entryId, signal) { assert("queue.write"); return services.queue.remove(entryId, signal); },
      select(entryId, signal) { assert("queue.write"); return services.queue.select(entryId, signal); },
      move(entryId, targetIndex, signal) { assert("queue.write"); return services.queue.move(entryId, targetIndex, signal); },
    },
    tracks: {
      get(id, signal) { assert("tracks.read"); return services.tracks.get(id, signal); },
      search(query, signal) { assert("tracks.read"); return services.tracks.search(query, signal); },
      update(id, patch, signal) { assert("tracks.write"); return services.tracks.update(id, patch, signal); },
    },
    music: {
      registerProvider(provider) { assert("music.search"); assert("music.resolve"); return track(() => services.music.registerProvider(provider)); },
      search(query, signal) { assert("music.search"); return services.music.search(query, signal); },
      resolve(track, signal) { assert("music.resolve"); return services.music.resolve(track, signal); },
    },
    lyrics: {
      getCurrent(signal) { assert("lyrics.read"); return services.lyrics.getCurrent(signal); },
      registerProvider(provider) { assert("lyrics.provide"); return track(() => services.lyrics.registerProvider(provider)); },
    },
    events: {
      on(name, handler) {
        const permission = name.startsWith("queue.") ? "queue.read" : name.startsWith("lyrics.") ? "lyrics.read" : "playback.read";
        assert(permission);
        return track(() => services.events.on(name, handler));
      },
    },
    ui: {
      registerTheme(definition) { assert("ui.theme"); return track(() => services.ui.registerTheme(definition)); },
      registerPlayerMode(definition) { assert("ui.player-mode"); return track(() => services.ui.registerPlayerMode(definition)); },
      registerAudioVisualizer(definition) {
        assert("audio.visualizer");
        assert("audio.analyze");
        if (definition.engine === "pixi-webgl2") assert("graphics.webgl");
        return track(() => services.ui.registerAudioVisualizer(definition));
      },
      registerMiniPlayer(definition) {
        assert("ui.mini-player");
        assert("playback.read");
        assert("queue.read");
        return track(() => services.ui.registerMiniPlayer(definition));
      },
      registerGlobalTheme(definition) { assert("ui.global-theme"); return track(() => services.ui.registerGlobalTheme(definition)); },
      registerSettingsSection(definition) { assert("settings.register"); return track(() => services.ui.registerSettingsSection(definition)); },
    },
    settings: {
      registerSchema(definition) { assert("settings.register"); return track(() => services.settings.registerSchema(definition)); },
      get<T>(key: string) { assert("settings.register"); return services.settings.get<T>(key); },
      set<T>(key: string, value: T) { assert("settings.register"); return services.settings.set(key, value); },
    },
    network: {
      async fetch(url, init, signal) {
        const parsed = new URL(url);
        const permission = `network:${parsed.origin}` as Permission;
        if (!permissions.includes(permission)) throw new Error(`插件没有网络权限：${parsed.origin}`);
        assert(permission);
        return services.network.fetch(parsed.href, init, signal);
      },
    },
    audio: {
      subscribeFrames(options, handler) { assert("audio.analyze"); return track(() => services.audio.subscribeFrames(options, handler)); },
    },
    storage: {
      namespace(name) {
        if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(name)) throw new Error("插件存储命名空间无效");
        const namespace = services.storage.namespace(`${manifest.id}:${name}`);
        return {
          get<T>(key: string) { storagePermission("storage.read"); return namespace.get<T>(key); },
          set<T>(key: string, value: T) { storagePermission("storage.write"); return namespace.set(key, value); },
          delete(key: string) { storagePermission("storage.write"); return namespace.delete(key); },
        };
      },
    },
    log: {
      debug(message, fields) { services.log.debug(message, { ...fields, pluginId: manifest.id }); },
      info(message, fields) { services.log.info(message, { ...fields, pluginId: manifest.id }); },
      warn(message, fields) { services.log.warn(message, { ...fields, pluginId: manifest.id }); },
      error(message, fields) { services.log.error(message, { ...fields, pluginId: manifest.id }); },
    },
  };

  return {
    api,
    get committed() { return committed; },
    commit() {
      if (disposed) throw new Error("插件能力已撤销");
      if (committed) return;
      try {
        for (const entry of registrations.values()) {
          if (!entry.disposed && !entry.registration) entry.registration = entry.activate();
        }
        committed = true;
      } catch (error) {
        for (const entry of registrations.values()) entry.registration?.dispose();
        registrations.clear();
        throw error;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of registrations.values()) entry.registration?.dispose();
      registrations.clear();
    },
  };
}
