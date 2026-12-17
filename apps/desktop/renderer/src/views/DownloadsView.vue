<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { bridge, call, useLauncherStore } from "../stores/launcher";
import { formatBytes, formatSpeed } from "@atlascraft/ui";
import StatusBadge from "../components/StatusBadge.vue";
import ProgressBar from "../components/ProgressBar.vue";

interface DownloadRecord {
  downloadId: string;
  label: string;
  artifactUrl: string;
  state: string;
  downloadedBytes: number;
  expectedSizeBytes: number | null;
  updatedAt: string;
}

const store = useLauncherStore();
const history = ref<DownloadRecord[]>([]);

const active = computed(() => Object.values(store.activeDownloads));

async function load() {
  history.value = await call<DownloadRecord[]>(() => bridge.listDownloads());
}

async function pause(id: string) {
  await call(() => bridge.pauseDownload(id));
  await load();
}

async function resume(id: string) {
  await call(() => bridge.resumeDownload(id));
  await load();
}

async function retry(id: string) {
  await call(() => bridge.retryDownload(id));
  await load();
}

onMounted(load);
</script>

<template>
  <h1 class="page-title">Downloads</h1>

  <section v-if="active.length" class="card">
    <h2>Active downloads</h2>
    <div v-for="download in active" :key="download.downloadId" class="active-download">
      <div class="download-row">
        <span>{{ download.label }}</span>
        <StatusBadge :status="download.state" />
      </div>
      <ProgressBar :bytes-downloaded="download.bytesDownloaded" :total-bytes="download.totalBytes" />
      <div class="mono muted">{{ formatSpeed(download.bytesPerSecond) }}</div>
    </div>
  </section>

  <section class="card table-wrap">
    <h2>Download history</h2>
    <table>
      <thead>
        <tr>
          <th>File</th>
          <th>State</th>
          <th>Progress</th>
          <th>Updated</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="record in history" :key="record.downloadId + record.updatedAt">
          <td>{{ record.label }}</td>
          <td><StatusBadge :status="record.state" /></td>
          <td class="mono">
            {{ formatBytes(record.downloadedBytes) }}
            <span v-if="record.expectedSizeBytes"> / {{ formatBytes(record.expectedSizeBytes) }}</span>
          </td>
          <td class="muted">{{ record.updatedAt.replace("T", " ").slice(0, 19) }}</td>
          <td class="actions">
            <button
              v-if="record.state === 'downloading'"
              class="btn-secondary"
              @click="pause(record.downloadId)"
            >
              Pause
            </button>
            <button
              v-if="record.state === 'paused'"
              class="btn-secondary"
              @click="resume(record.downloadId)"
            >
              Resume
            </button>
            <button
              v-if="['failed', 'cancelled', 'paused'].includes(record.state)"
              class="btn-secondary"
              @click="retry(record.downloadId)"
            >
              Retry
            </button>
          </td>
        </tr>
        <tr v-if="history.length === 0">
          <td colspan="5" class="muted">No downloads recorded yet.</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
section {
  margin-bottom: var(--space-6);
}

h2 {
  font-size: 15px;
  margin-bottom: var(--space-3);
}

.active-download {
  margin-bottom: var(--space-4);
}

.download-row {
  display: flex;
  justify-content: space-between;
  margin-bottom: var(--space-2);
}

.actions {
  display: flex;
  gap: var(--space-2);
}
</style>
