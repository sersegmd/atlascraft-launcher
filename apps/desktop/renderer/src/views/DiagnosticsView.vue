<script setup lang="ts">
import { onMounted, ref } from "vue";
import { bridge, call } from "../stores/launcher";
import StatusBadge from "../components/StatusBadge.vue";

interface Diagnostics {
  launcherVersion: string;
  system: {
    platform: string;
    architecture: string;
    osRelease: string;
    totalMemoryBytes: number;
    hostname: string;
    electronVersion: string;
  };
  installationVerification: Array<{ version: string; status: string; installPath: string }>;
  downloadFailures: Array<{ id: string; label: string; state: string; updatedAt: string }>;
  launchHistory: Array<{ version: string; launchedAt: string; exitCode: number | null; exitReason: string | null }>;
  keySetVersion: number;
}

const data = ref<Diagnostics | null>(null);
const exportPath = ref("");

async function load() {
  data.value = await call<Diagnostics>(() => bridge.getDiagnostics());
}

async function exportReport() {
  const result = await call<{ reportPath: string }>(() => bridge.exportDiagnostics());
  exportPath.value = result.reportPath;
}

onMounted(load);
</script>

<template>
  <h1 class="page-title">Diagnostics</h1>

  <template v-if="data">
    <section class="card">
      <h2>System information</h2>
      <div class="grid">
        <div class="kv"><span class="muted">Platform</span><span class="mono">{{ data.system.platform }}</span></div>
        <div class="kv"><span class="muted">Architecture</span><span class="mono">{{ data.system.architecture }}</span></div>
        <div class="kv"><span class="muted">OS release</span><span class="mono">{{ data.system.osRelease }}</span></div>
        <div class="kv"><span class="muted">Launcher version</span><span class="mono">{{ data.launcherVersion }}</span></div>
        <div class="kv"><span class="muted">Electron</span><span class="mono">{{ data.system.electronVersion }}</span></div>
        <div class="kv"><span class="muted">Trusted key-set version</span><span class="mono">{{ data.keySetVersion }}</span></div>
      </div>
    </section>

    <section class="card">
      <h2>Installation verification</h2>
      <table>
        <thead>
          <tr><th>Version</th><th>Status</th><th>Path</th></tr>
        </thead>
        <tbody>
          <tr v-for="item in data.installationVerification" :key="item.version">
            <td class="mono">{{ item.version }}</td>
            <td><StatusBadge :status="item.status" /></td>
            <td class="mono muted">{{ item.installPath }}</td>
          </tr>
          <tr v-if="data.installationVerification.length === 0">
            <td colspan="3" class="muted">No installations to verify.</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="card">
      <h2>Download failure reports</h2>
      <table>
        <thead>
          <tr><th>Download</th><th>State</th><th>Updated</th></tr>
        </thead>
        <tbody>
          <tr v-for="item in data.downloadFailures" :key="item.id">
            <td>{{ item.label }}</td>
            <td><StatusBadge :status="item.state" /></td>
            <td class="muted mono">{{ item.updatedAt.slice(0, 19) }}</td>
          </tr>
          <tr v-if="data.downloadFailures.length === 0">
            <td colspan="3" class="muted">No download failures recorded.</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="card">
      <h2>Runtime diagnostics — launch history</h2>
      <table>
        <thead>
          <tr><th>Version</th><th>Launched</th><th>Exit code</th><th>Reason</th></tr>
        </thead>
        <tbody>
          <tr v-for="item in data.launchHistory" :key="item.launchedAt">
            <td class="mono">{{ item.version }}</td>
            <td class="muted mono">{{ item.launchedAt.slice(0, 19) }}</td>
            <td class="mono">{{ item.exitCode ?? "—" }}</td>
            <td>{{ item.exitReason ?? "—" }}</td>
          </tr>
          <tr v-if="data.launchHistory.length === 0">
            <td colspan="4" class="muted">No launches recorded.</td>
          </tr>
        </tbody>
      </table>
    </section>

    <button class="btn-secondary" @click="exportReport">Export diagnostic report</button>
    <p v-if="exportPath" class="mono muted">Report written to {{ exportPath }}</p>
  </template>
</template>

<style scoped>
section {
  margin-bottom: var(--space-6);
}

h2 {
  font-size: 15px;
  margin-bottom: var(--space-3);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--space-3);
}

.kv {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
}
</style>
