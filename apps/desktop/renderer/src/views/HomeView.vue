<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useLauncherStore } from "../stores/launcher";
import { formatBytes } from "@atlascraft/ui";
import StatusBadge from "../components/StatusBadge.vue";
import ProgressBar from "../components/ProgressBar.vue";

const store = useLauncherStore();
onMounted(() => store.refresh());

const latestVersion = computed(() => store.state?.latestAvailableVersion ?? null);
const activeVersion = computed(() => store.state?.activeVersion ?? null);
const updateAvailable = computed(
  () => latestVersion.value !== null && latestVersion.value !== activeVersion.value
);
const downloads = computed(() => Object.values(store.activeDownloads));
const mainDownload = computed(() => downloads.value[0] ?? null);
</script>

<template>
  <h1 class="page-title">Home</h1>

  <section class="hero card">
    <div class="hero-text">
      <div class="hero-kicker">ATLASCRAFT</div>
      <div class="hero-version mono">
        Installed:
        <strong>{{ activeVersion ?? "Not installed" }}</strong>
        <span v-if="latestVersion"> · Latest available: {{ latestVersion }}</span>
      </div>
      <p class="muted hero-notes">{{ store.state?.releaseNotes || "Release notes appear here when the distribution catalog is reachable." }}</p>
    </div>
    <div class="hero-actions">
      <button
        v-if="activeVersion && !updateAvailable"
        class="btn-primary hero-play"
        :disabled="store.busyVersion !== null"
        @click="store.launch(activeVersion)"
      >
        {{ store.busyVersion === activeVersion ? "Launching…" : "Play" }}
      </button>
      <button
        v-else-if="latestVersion"
        class="btn-primary hero-play"
        :disabled="store.busyVersion !== null"
        @click="store.install(latestVersion)"
      >
        {{ activeVersion ? "Update" : "Install" }}
      </button>
      <button class="btn-secondary" :disabled="store.loading" @click="store.refresh()">
        Refresh catalog
      </button>
    </div>
  </section>

  <section v-if="mainDownload" class="card">
    <h2>Active download</h2>
    <div class="download-row">
      <span>{{ mainDownload.label }}</span>
      <StatusBadge :status="mainDownload.state" />
    </div>
    <ProgressBar
      :bytes-downloaded="mainDownload.bytesDownloaded"
      :total-bytes="mainDownload.totalBytes"
    />
    <div class="mono muted">{{ formatBytes(mainDownload.bytesPerSecond) }}/s</div>
  </section>

  <section class="stats">
    <div class="card stat">
      <div class="stat-value">{{ store.state?.installedVersions.length ?? 0 }}</div>
      <div class="stat-label muted">Installed versions</div>
    </div>
    <div class="card stat">
      <div class="stat-value">{{ downloads.length }}</div>
      <div class="stat-label muted">Active downloads</div>
    </div>
    <div class="card stat">
      <div class="stat-value mono">{{ store.state?.launcherVersion ?? "—" }}</div>
      <div class="stat-label muted">Launcher version</div>
    </div>
  </section>
</template>

<style scoped>
.hero {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-6);
  margin-bottom: var(--space-6);
  padding: var(--space-6);
  background:
    radial-gradient(1200px 300px at 80% -20%, rgba(240, 163, 60, 0.15), transparent),
    var(--bg-card);
}

.hero-kicker {
  font-weight: 800;
  font-size: 26px;
  letter-spacing: 0.18em;
  color: var(--accent);
}

.hero-version {
  color: var(--text-secondary);
  margin: var(--space-2) 0;
}

.hero-notes {
  max-width: 520px;
}

.hero-actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 200px;
}

.hero-play {
  font-size: 16px;
  padding: 14px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
}

.download-row {
  display: flex;
  justify-content: space-between;
  margin-bottom: var(--space-2);
}

.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--space-4);
  margin-top: var(--space-6);
}

.stat-value {
  font-size: 24px;
  font-weight: 700;
}

.stat-label {
  font-size: 12px;
}

section h2 {
  font-size: 15px;
  margin-bottom: var(--space-3);
}
</style>
