<script setup lang="ts">
import { onMounted, ref } from "vue";
import { bridge, call } from "../stores/launcher";
import { formatBytes } from "@atlascraft/ui";

interface World {
  id: number;
  name: string;
  folderPath: string;
  sizeBytes: number;
  createdAt: string;
  lastPlayedAt: string | null;
}

const worlds = ref<World[]>([]);
const message = ref("");

async function load() {
  worlds.value = await call<World[]>(() => bridge.listWorlds());
}

async function backup(name: string) {
  const result = await call<{ backupPath: string; sizeBytes: number }>(() => bridge.backupWorld(name));
  message.value = `Backup created: ${result.backupPath}`;
  await load();
}

async function restore(name: string) {
  const result = await call<{ restored: boolean }>(() => bridge.restoreWorld(name));
  message.value = result.restored ? `World "${name}" restored from latest backup.` : `No backup found for "${name}".`;
}

async function openFolder(name: string) {
  await call(() => bridge.openWorldFolder(name));
  message.value = `World folder for "${name}" requested in file manager.`;
}

onMounted(load);
</script>

<template>
  <h1 class="page-title">Worlds</h1>
  <p v-if="message" class="card message muted">{{ message }}</p>

  <div class="card table-wrap">
    <table>
      <thead>
        <tr>
          <th>World</th>
          <th>Storage</th>
          <th>Created</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="world in worlds" :key="world.id">
          <td>{{ world.name }}</td>
          <td class="mono">{{ formatBytes(world.sizeBytes) }}</td>
          <td class="muted">{{ world.createdAt.slice(0, 10) }}</td>
          <td class="actions">
            <button class="btn-secondary" @click="backup(world.name)">Backup</button>
            <button class="btn-secondary" @click="restore(world.name)">Restore</button>
            <button class="btn-secondary" @click="openFolder(world.name)">Open folder</button>
          </td>
        </tr>
        <tr v-if="worlds.length === 0">
          <td colspan="4" class="muted">
            No worlds yet. Worlds created in AtlasCraft appear here and are always
            stored separately from game installations.
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.message {
  margin-bottom: var(--space-4);
}

.actions {
  display: flex;
  gap: var(--space-2);
}
</style>
