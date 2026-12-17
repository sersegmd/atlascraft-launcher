<script setup lang="ts">
defineProps<{
  status: string;
}>();

const colorFor = (status: string): string => {
  switch (status) {
    case "installed":
    case "completed":
    case "clean-exit":
      return "var(--success)";
    case "downloading":
    case "queued":
    case "installing":
      return "var(--info)";
    case "paused":
    case "verifying":
      return "var(--warning)";
    case "failed":
    case "broken":
      return "var(--danger)";
    default:
      return "var(--text-muted)";
  }
};
</script>

<template>
  <span class="badge" :style="{ color: colorFor(status), borderColor: colorFor(status) }">
    {{ status }}
  </span>
</template>

<style scoped>
.badge {
  display: inline-block;
  border: 1px solid;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
</style>
