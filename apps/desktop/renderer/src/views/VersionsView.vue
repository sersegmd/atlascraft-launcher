<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useLauncherStore, call, bridge } from "../stores/launcher";
import StatusBadge from "../components/StatusBadge.vue";

const store = useLauncherStore();
const catalog = ref<{ latestVersion: string; releases: Array<{ version: string; releaseNotes: string }> } | null>(null);

onMounted(async () => {
  await store.refresh();
  try {
    catalog.value = await call(() => bridge.catalogRefresh());
  } catch {
    catalog.value = null;
  }
});

const rows = computed(() => {
  const installed = new Map(
    (store.state?.installedVersions ?? []).map((v) => [v, true])
  );
  const available = catalog.value?.releases.map((r) => r.version) ?? [];
  const all = [...new Set([...(store.state?.installedVersions ?? []), ...available])];
  return all.map((version) => ({
    version,
    installed: installed.has(version),
    notes: catalog.value?.releases.find((r) => r.version === version)?.releaseNotes ?? "",
  }));
});
</script>

<template>
  <h1 class="page-title">Versions</h1>

  <div class="card table-wrap">
    <table>
      <thead>
        <tr>
          <th>Version</th>
          <th>Status</th>
          <th>Changelog</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.version">
          <td class="mono">{{ row.version }}</td>
          <td><StatusBadge :status="row.installed ? 'installed' : 'available'" /></td>
          <td class="muted notes">{{ row.notes || "—" }}</td>
          <td class="actions">
            <button
              v-if="row.installed"
              class="btn-secondary"
              :disabled="store.busyVersion !== null"
              @click="store.launch(row.version)"
            >
              Launch
            </button>
            <button
              v-else
              class="btn-primary"
              :disabled="store.busyVersion !== null"
              @click="store.install(row.version)"
            >
              Install
            </button>
            <button
              v-if="row.installed"
              class="btn-danger"
              :disabled="store.busyVersion !== null"
              @click="store.remove(row.version)"
            >
              Remove
            </button>
          </td>
        </tr>
        <tr v-if="rows.length === 0">
          <td colspan="4" class="muted">No versions discovered yet. Check your connection.</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.notes {
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.actions {
  display: flex;
  gap: var(--space-2);
}
</style>
