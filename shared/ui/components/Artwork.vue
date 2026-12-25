<script setup lang="ts">
import { computed, ref, watch } from "vue";
const props = defineProps({
  cover: String,
  title: String,
  playing: Boolean,
  record: Boolean,
  disc: Boolean,
});
const failed = ref(false);
watch(
  () => props.cover,
  () => {
    failed.value = false;
  }
);
const hue = computed(() =>
  [...(props.title || "音乐")].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 360, 0)
);
</script>
<template>
  <div
    :class="[
      'artwork',
      { 'record-artwork': record, 'mini-disc': disc, spinning: disc && playing },
    ]"
  >
    <div v-if="record" class="vinyl" :class="{ spinning: playing }">
      <div
        class="vinyl-label"
        :style="{
          backgroundImage: `url(${JSON.stringify(cover || '/cover-default.png')})`,
        }"
      >
        <i />
      </div>
    </div>
    <img
      v-if="cover && !failed"
      class="cover"
      :src="cover"
      :alt="title || '专辑封面'"
      loading="lazy"
      referrerpolicy="no-referrer"
      @error="failed = true"
    />
    <div
      v-else
      class="cover cover-fallback"
      :style="{ '--art-hue': hue }"
      role="img"
      :aria-label="title || '专辑封面'"
    >
      <span>{{ (title || "音乐").slice(0, 2) }}</span
      ><i />
    </div>
  </div>
</template>
