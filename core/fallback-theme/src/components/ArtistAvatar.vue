<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { artistKey, splitArtistNames } from '../../../../shared/artists.ts';
const props = defineProps({ name: String, artists: Array });
const failed = ref(false);
const source = computed(() => {
  const names = new Set([props.name, ...splitArtistNames(props.name)].map(artistKey));
  return (props.artists || []).find(a => names.has(artistKey(a.name)))?.avatar;
});
watch(source, () => failed.value = false);
</script>
<template><span class="artist-avatar"><img v-if="source && !failed" :src="source" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="failed = true" /><span v-else>{{ name?.slice(0, 1) || '♪' }}</span></span></template>
