<script setup lang="ts">
import { computed } from "vue";
import { formatBytes } from "@atlascraft/ui";

const props = defineProps<{
  bytesDownloaded: number;
  totalBytes: number;
}>();

const percent = computed(() => {
  if (!props.totalBytes) return 0;
  return Math.min(100, Math.round((props.bytesDownloaded / props.totalBytes) * 100));
});
</script>

<template>
  <div class="progress-block">
    <div class="progress-track">
      <div class="progress-fill" :style="{ width: percent + '%' }" />
    </div>
    <div class="progress-label mono">
      {{ percent }}% — {{ formatBytes(bytesDownloaded) }} / {{ formatBytes(totalBytes) }}
    </div>
  </div>
</template>

<style scoped>
.progress-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.progress-track {
  height: 8px;
  background: var(--bg-hover);
  border-radius: 4px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--accent), var(--accent-hover));
  border-radius: 4px;
  transition: width var(--transition-smooth);
}

.progress-label {
  color: var(--text-secondary);
}
</style>
