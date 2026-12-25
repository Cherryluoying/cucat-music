<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { AudioVisualizationInstance, AudioVisualizationModeId, AudioVisualizationOptions } from "../../../base/ui-api/index.ts";
import { PixiAudioVisualizer } from "../../../base/ui-api/visualizer.ts";
import type { PlayerVisualizer } from "../../../base/ui-api/player.ts";

const props = withDefaults(defineProps<{
  provider?: PlayerVisualizer;
  mode: AudioVisualizationModeId;
  values?: ArrayLike<number>;
  timeDomain?: ArrayLike<number>;
  playing?: boolean;
  rms?: number;
  progress?: number;
  barCount?: number;
  height?: number;
  color?: string;
}>(), { height: 52, color: "rgba(239,248,255,.9)", barCount: 32, progress: 0, rms: 0 });
const fallback = new PixiAudioVisualizer();
const host = ref<HTMLElement>();
const empty = new Float32Array();
const options = computed<AudioVisualizationOptions>(() => ({ mode: props.mode, color: props.color, barCount: props.barCount }));
let instance: AudioVisualizationInstance | undefined;
let observer: ResizeObserver | undefined;
let generation = 0;
let width = 0, measuredHeight = 0;
let usingDefault = false;

function release() {
  generation++;
  try { instance?.dispose(); } catch (error) { console.warn(error); }
  instance = undefined;
  host.value?.replaceChildren();
}
function recover(error: unknown) {
  console.warn("音频可视化异常", error);
  if (!usingDefault) void mount(fallback);
  else release();
}
function resize() {
  if (!instance) return;
  try { instance.resize(width, measuredHeight, window.devicePixelRatio || 1); }
  catch (error) { recover(error); }
}
function samples(values?: ArrayLike<number>) {
  if (!values) return empty;
  return usingDefault && values instanceof Float32Array ? values : Float32Array.from(values);
}
function update() {
  if (!instance || document.hidden) return;
  try {
    instance.update({
      timestamp: performance.now(), playing: props.playing, progress: props.progress, rms: props.rms,
      spectrum: samples(props.values), timeDomain: samples(props.timeDomain),
    });
  } catch (error) { recover(error); }
}
async function mount(provider: PlayerVisualizer = props.provider ?? fallback) {
  release();
  if (!host.value) return;
  const current = generation;
  usingDefault = provider instanceof PixiAudioVisualizer;
  const surface = document.createElement("div");
  surface.style.cssText = "width:100%;height:100%";
  host.value.append(surface);
  try {
    const initial = options.value;
    const created = await provider.create(surface,{ ...initial });
    if (current !== generation) return created.dispose();
    if (typeof created?.update !== "function" || typeof created.resize !== "function" || typeof created.dispose !== "function")
      throw new Error("可视化实例缺少 update、resize 或 dispose");
    instance = created;
    if (options.value !== initial) {
      if (!created.configure) return void mount(provider);
      created.configure({ ...options.value });
    }
    resize();
    update();
  } catch (error) { if (current === generation) recover(error); }
}
watch(() => props.provider, () => mount());
watch(options, next => {
  if (!instance) return;
  if (!instance.configure) return void mount();
  try { instance.configure({ ...next }); update(); } catch (error) { recover(error); }
});
watch(() => [props.values, props.timeDomain, props.playing, props.rms, props.progress], update);
onMounted(() => {
  const root = host.value!;
  width = root.clientWidth;
  measuredHeight = root.clientHeight;
  observer = new ResizeObserver(([entry]) => {
    width = entry.contentRect.width;
    measuredHeight = entry.contentRect.height;
    resize();
  });
  observer.observe(root);
  document.addEventListener("visibilitychange",update);
  window.addEventListener("resize",resize);
  void mount();
});
onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener("resize",resize);
  document.removeEventListener("visibilitychange",update);
  release();
});
</script>

<template>
  <div ref="host" class="core-audio-visualizer" :style="{ height: height + 'px' }" aria-hidden="true" />
</template>

<style scoped lang="scss">
.core-audio-visualizer { display: block; width: 100%; pointer-events: none; }
</style>


