/** Shared UI constants used by the renderer. */
export const APP_NAME = "AtlasCraft";
export const APP_TAGLINE = "Launcher";

export interface NavItem {
  id: string;
  label: string;
  route: string;
}

/** Main navigation (spec §10) — plain labels, no emoji icons. */
export const NAV_ITEMS: NavItem[] = [
  { id: "home", label: "Home", route: "/" },
  { id: "versions", label: "Versions", route: "/versions" },
  { id: "worlds", label: "Worlds", route: "/worlds" },
  { id: "downloads", label: "Downloads", route: "/downloads" },
  { id: "settings", label: "Settings", route: "/settings" },
  { id: "diagnostics", label: "Diagnostics", route: "/diagnostics" },
  { id: "about", label: "About", route: "/about" },
];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
}
