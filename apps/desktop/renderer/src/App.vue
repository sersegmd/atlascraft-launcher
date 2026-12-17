<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import { NAV_ITEMS } from "@atlascraft/ui";
import { useLauncherStore } from "./stores/launcher";

const route = useRoute();
const store = useLauncherStore();

const items = computed(() =>
  NAV_ITEMS.map((item) => ({
    ...item,
    active: route.path === item.route,
  }))
);

store.refresh();
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark">AC</div>
        <div class="brand-name">
          <span class="brand-title">ATLASCRAFT</span>
          <span class="brand-sub">Launcher</span>
        </div>
      </div>
      <nav class="nav">
        <RouterLink
          v-for="item in items"
          :key="item.id"
          :to="item.route"
          class="nav-item"
          :class="{ active: item.active }"
        >
          {{ item.label }}
        </RouterLink>
      </nav>
      <div class="sidebar-footer">
        <span
          class="status-dot"
          :class="store.connectionStatus.startsWith('online') ? 'ok' : 'warn'"
        />
        <span class="muted">{{ store.connectionStatus }}</span>
      </div>
    </aside>
    <main class="content">
      <div v-if="store.error" class="error-banner">{{ store.error }}</div>
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  height: 100%;
}

.sidebar {
  width: 220px;
  flex-shrink: 0;
  background: var(--bg-elevated);
  border-right: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  padding: var(--space-4);
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) 0 var(--space-6);
}

.brand-mark {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  background: linear-gradient(135deg, var(--accent), #c97a17);
  color: var(--accent-contrast);
  font-weight: 800;
  display: grid;
  place-items: center;
  font-size: 15px;
}

.brand-title {
  display: block;
  font-weight: 800;
  letter-spacing: 0.14em;
  font-size: 13px;
}

.brand-sub {
  display: block;
  color: var(--text-secondary);
  font-size: 11px;
}

.nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
}

.nav-item {
  color: var(--text-secondary);
  text-decoration: none;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  font-weight: 600;
  font-size: 13px;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.nav-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.nav-item.active {
  background: var(--bg-hover);
  color: var(--accent);
  border-left: 2px solid var(--accent);
}

.sidebar-footer {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding-top: var(--space-4);
  border-top: 1px solid var(--border-subtle);
  font-size: 12px;
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.status-dot.ok {
  background: var(--success);
}

.status-dot.warn {
  background: var(--warning);
}

.content {
  flex: 1;
  padding: var(--space-8);
  overflow-y: auto;
}

.error-banner {
  background: rgba(229, 72, 77, 0.12);
  border: 1px solid var(--danger);
  color: var(--danger);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-sm);
  margin-bottom: var(--space-4);
}

@media (max-width: 720px) {
  .app-shell {
    flex-direction: column;
  }
  .sidebar {
    width: 100%;
    flex-direction: row;
    align-items: center;
    padding: var(--space-2);
  }
  .brand {
    padding: 0;
  }
  .nav {
    flex-direction: row;
    overflow-x: auto;
  }
  .sidebar-footer {
    display: none;
  }
  .content {
    padding: var(--space-4);
  }
}
</style>
