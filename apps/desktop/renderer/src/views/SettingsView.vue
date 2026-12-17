<script setup lang="ts">
import { onMounted, ref } from "vue";
import { bridge, call } from "../stores/launcher";

const settings = ref<Record<string, string>>({});
const message = ref("");

const editableKeys = [
  { key: "distributionRootUrl", label: "Distribution root URL" },
  { key: "installationsDir", label: "Installation directory" },
  { key: "language", label: "Language" },
  { key: "maxMemoryMb", label: "Maximum memory (MB, when supported)" },
  { key: "downloadThrottle", label: "Download speed limit" },
  { key: "startupBehavior", label: "Startup behavior (window / minimized)" },
];

async function save(key: string, value: string) {
  try {
    await call(() => bridge.setSetting(key, value));
    message.value = `Saved "${key}".`;
  } catch (error) {
    message.value = (error as Error).message;
  }
}

onMounted(async () => {
  settings.value = await call<Record<string, string>>(() => bridge.getSettings());
});
</script>

<template>
  <h1 class="page-title">Settings</h1>
  <p v-if="message" class="card muted message">{{ message }}</p>

  <div class="card settings-list">
    <div v-for="field in editableKeys" :key="field.key" class="setting-row">
      <label :for="field.key">{{ field.label }}</label>
      <input
        :id="field.key"
        v-model="settings[field.key]"
        type="text"
        :placeholder="field.label"
        @change="save(field.key, (settings[field.key] as string) ?? '')"
      />
    </div>
  </div>
</template>

<style scoped>
.message {
  margin-bottom: var(--space-4);
}

.settings-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  max-width: 560px;
}

.setting-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

label {
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

input {
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  color: var(--text-primary);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  font-size: 13px;
}

input:focus {
  outline: none;
  border-color: var(--accent);
}
</style>
