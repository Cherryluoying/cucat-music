<script setup lang="ts">
import AudioVisualizer from "./AudioVisualizer.vue";
import type { AudioVisualizationModeId } from "../../../base/ui-api/index.ts";
const props = withDefaults(defineProps<{ mode?: string; width?: number; height?: number; color?: string }>(), {
  mode: "fill", width: 300, height: 40, color: "rgba(56,53,50,.52)",
});
const modes: Record<string,AudioVisualizationModeId> = {
  fill: "envelope-fill", "fill-upper": "envelope-upper", "fill-lower": "envelope-lower",
  stroke: "envelope-stroke", "stroke-both": "envelope-outline",
};
</script>
<template>
  <AudioVisualizer :mode="modes[props.mode] || 'envelope-stroke'" :height="height" :color="color"
    :style="{ maxWidth: width + 'px', aspectRatio: width + '/' + height }" />
</template>

