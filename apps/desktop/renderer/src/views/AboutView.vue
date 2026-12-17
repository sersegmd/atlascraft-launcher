<script setup lang="ts">
import { onMounted, ref } from "vue";
import { bridge, call } from "../stores/launcher";
import { isInElectron } from "../stores/launcher";

const launcherVersion = ref("—");
const updateInfo = ref<{ available: boolean; latestVersion?: string; releaseNotes?: string } | null>(null);
const updateMessage = ref("");

onMounted(async () => {
  const state = await call<{ launcherVersion: string }>(() => bridge.appGetState());
  launcherVersion.value = state.launcherVersion;
});

async function checkUpdate() {
  updateInfo.value = await call(() => bridge.checkLauncherUpdate());
  updateMessage.value = updateInfo.value.available
    ? `Launcher ${updateInfo.value.latestVersion} is available.`
    : "The launcher is up to date.";
}

async function performUpdate() {
  try {
    await call(() => bridge.performLauncherUpdate());
    updateMessage.value = "Update staged. It will activate after the launcher closes safely.";
  } catch (error) {
    updateMessage.value = (error as Error).message;
  }
}
</script>

<template>
  <h1 class="page-title">About</h1>

  <section class="card hero">
    <div class="brand-mark">AC</div>
    <div>
      <div class="about-title">ATLASCRAFT <span class="muted">Launcher</span></div>
      <p class="muted">
        The official desktop application for discovering, installing, managing,
        updating and launching AtlasCraft. The launcher is an independent product:
        it never touches game source code and works exclusively with verified,
        prebuilt release artifacts.
      </p>
    </div>
  </section>

  <section class="card">
    <h2>Version</h2>
    <div class="kv"><span class="muted">Launcher version</span><span class="mono">{{ launcherVersion }}</span></div>
    <div class="kv"><span class="muted">Runtime environment</span><span class="mono">{{ isInElectron() ? "Electron" : "Browser preview (mock)" }}</span></div>
    <div class="update-block">
      <button class="btn-secondary" @click="checkUpdate">Check for launcher updates</button>
      <p v-if="updateMessage" class="muted">{{ updateMessage }}</p>
      <button
        v-if="updateInfo?.available"
        class="btn-primary"
        @click="performUpdate"
      >
        Download and stage update
      </button>
    </div>
  </section>

  <section class="card">
    <h2>License &amp; project</h2>
    <p class="muted">
      AtlasCraft Launcher is distributed under the MIT license. The AtlasCraft game
      and its assets are separate products with their own terms.
    </p>
    <p class="muted">
      Distribution protocol: HTTPS-only, Ed25519-signed metadata, SHA-256 verified
      packages, provider-independent release catalogs.
    </p>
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

.hero {
  display: flex;
  gap: var(--space-4);
  align-items: flex-start;
}

.brand-mark {
  width: 56px;
  height: 56px;
  border-radius: var(--radius-lg);
  background: linear-gradient(135deg, var(--accent), #c97a17);
  color: var(--accent-contrast);
  font-weight: 800;
  display: grid;
  place-items: center;
  font-size: 20px;
  flex-shrink: 0;
}

.about-title {
  font-weight: 800;
  font-size: 18px;
  letter-spacing: 0.12em;
  margin-bottom: var(--space-2);
}

.kv {
  display: flex;
  justify-content: space-between;
  max-width: 420px;
  margin-bottom: var(--space-2);
}

.update-block {
  margin-top: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  align-items: flex-start;
}
</style>
