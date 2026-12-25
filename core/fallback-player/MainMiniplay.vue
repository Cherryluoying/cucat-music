<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useAttrs, watch } from "vue";
import type { MiniPlayerContext, MiniPlayerInstance } from "../../base/ui-api/index.ts";
import type { PlayerMini } from "../../base/ui-api/player.ts";
import type { TrackDto } from "../../model/index.ts";
import { CoreMiniPlayer } from "../player/ui-registry.ts";
import MainMiniplayer from "../../shared/ui/miniplayer/MainMiniplayer.vue";
import { mainMiniPlayerProps } from "../../shared/ui/miniplayer/main-miniplayer.ts";

defineOptions({ inheritAttrs: false });
const props = defineProps({ ...mainMiniPlayerProps, provider: Object as () => PlayerMini });
const listeners = useAttrs();
const root = ref<HTMLElement>();
const failed = ref(false);
let generation = 0;
let revision = 0;
let queueRevision = 0;
let instance: MiniPlayerInstance | undefined;
let pluginQueue: MiniPlayerContext["queue"] | undefined;

type Track = { id: string; title: string; artist?: string; artists?: string[]; album?: string; coverUrl?: string; provider?: string; duration?: number };
function dto(track: Track): TrackDto {
  return {
    id: String(track.id), title: track.title, album: track.album,
    artists: Array.isArray(track.artists) ? [...track.artists] : [track.artist || ""],
    artwork: track.coverUrl ? { url: track.coverUrl } : undefined,
    durationMs: track.duration ? Math.round(track.duration*1000) : undefined,
    source: { id: track.provider || "core", itemId: String(track.id) },
  };
}
const entries = computed(() => ({
  revision: ++queueRevision,
  currentEntryId: props.current ? String(props.current.id) : null,
  entries: (props.queue as Track[]).map(track => ({ id: String(track.id), track: dto(track) })),
}));
const snapshot = computed<MiniPlayerContext>(() => {
  const track = props.current ? dto(props.current as Track) : null;
  return {
    playback: {
      revision: ++revision, track, status: props.playbackError ? "error" : props.playing ? "playing" : track ? "paused" : "idle",
      positionMs: Math.round(props.position*1000), durationMs: Math.round(props.duration*1000) || null,
      shuffle: props.mode === "shuffle", repeat: props.mode === "single" ? "one" : "all",
      volume: props.volume, muted: !props.volume,
    },
    queue: entries.value, track, compact: props.isPhone, fullscreen: props.immersive,
  };
});
function context() {
  if (!(props.provider instanceof CoreMiniPlayer)) {
    const { queue, ...state } = snapshot.value;
    if (pluginQueue?.revision !== queue.revision) pluginQueue = structuredClone(queue);
    return { ...structuredClone(state), queue: pluginQueue };
  }
  const { provider, ...bindings } = props;
  return { ...snapshot.value, viewProps: { ...bindings, ...listeners } };
}
function dispose(target?: MiniPlayerInstance) {
  try { Promise.resolve(target?.dispose()).catch(console.warn); } catch (error) { console.warn(error); }
}
function reset() {
  generation++;
  dispose(instance);
  instance = undefined;
  pluginQueue = undefined;
  root.value?.replaceChildren();
}
function fallback(error: unknown) {
  console.warn("MiniPlayer 已回退到 Core",error);
  reset();
  failed.value = true;
}
async function mount() {
  reset();
  failed.value = false;
  const current = generation;
  if (!root.value || !props.provider) return;
  const surface = document.createElement("div");
  surface.style.display = "contents";
  root.value.append(surface);
  try {
    const next = await props.provider.mount(surface,context());
    if (current !== generation) return dispose(next);
    instance = next;
    instance.update(context());
  } catch (error) { if (current === generation) fallback(error); }
}
watch(() => props.provider, mount, { flush: "pre" });
watch(() => [snapshot.value, { ...props }], () => {
  try { instance?.update(context()); } catch (error) { fallback(error); }
}, { flush: "post", deep: false });
onMounted(mount);
onBeforeUnmount(reset);
</script>

<template>
  <div ref="root" style="display: contents" />
  <MainMiniplayer v-if="failed || !provider" v-bind="{ ...props, provider: undefined, ...listeners }" />
</template>
