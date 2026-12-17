import { createRouter, createWebHashHistory } from "vue-router";
import { NAV_ITEMS } from "@atlascraft/ui";
import HomeView from "./views/HomeView.vue";
import VersionsView from "./views/VersionsView.vue";
import WorldsView from "./views/WorldsView.vue";
import DownloadsView from "./views/DownloadsView.vue";
import SettingsView from "./views/SettingsView.vue";
import DiagnosticsView from "./views/DiagnosticsView.vue";
import AboutView from "./views/AboutView.vue";

const views = {
  "/": HomeView,
  "/versions": VersionsView,
  "/worlds": WorldsView,
  "/downloads": DownloadsView,
  "/settings": SettingsView,
  "/diagnostics": DiagnosticsView,
  "/about": AboutView,
} as const;

export const router = createRouter({
  history: createWebHashHistory(),
  routes: NAV_ITEMS.map((item) => ({
    path: item.route,
    name: item.id,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    component: (views as Record<string, any>)[item.route],
  })),
});
