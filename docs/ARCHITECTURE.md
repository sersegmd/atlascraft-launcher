# AtlasCraft Launcher — Architecture

This document maps the implementation to the technical specification and the
architecture addendum. Section references: `S§n` = base spec, `A§n` = addendum.

## Process model (Electron)

Three isolated layers (S§3, S§12):

- **Main process** (`apps/desktop/electron/main/`) — Application Core. Owns all
  privileged work: distribution, installation, runtime, database, diagnostics.
- **Preload** (`apps/desktop/electron/preload/index.ts`) — exposes a typed,
  allowlisted `window.atlascraft` API via `contextBridge`. No raw `ipcRenderer`
  channels, no Node APIs leak to the renderer.
- **Renderer** (`apps/desktop/renderer/`) — Vue 3 + Pinia + Vue Router UI.
  Talks exclusively through the preload bridge. Falls back to an in-page mock
  adapter when not running inside Electron (used for development previews).

Security hardening in the main window factory (`window.ts`):
`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict
CSP injected on every response, `setWindowOpenHandler` denied (external HTTPS
links go to the OS browser), navigation prevented.

## IPC gateway

`ipc-channels.ts` defines the closed channel set. `ipc.ts` registers one
handler per channel; every payload is validated with Zod before reaching core
services, and every result is wrapped `{ ok, result | error }`. Event
channels (`download:progress`, `game:exited`) are main → renderer only.

## Module wiring

`appContext.ts#buildServices()` constructs the entire service graph:

```text
LauncherDatabase (node:sqlite, WAL) → migrations
  ├─ SettingsRepository      ─┐
  ├─ InstallationRepository  ├─ consumed by cores
  ├─ DownloadRepository      │
  ├─ WorldRepository         │
  ├─ LaunchHistoryRepository │
  └─ RuntimeRepository       ─┘
TrustStore (root key embedded, persisted highest key-set version)
HttpDistributionProvider (root URL configurable, platform+arch aware)
InstallManager (staging → validate → activate → registry)
RuntimeManager (isolated runtimes/ directory, provider catalog)
ProcessManager (spawn, monitor, launch history, crash logs)
SelfUpdateManager (launcher-releases catalog, platform-specific activation)
```

Directory layout follows S§9 under the OS application-data root:

```text
<userData>/                     # AtlasCraft/ root
├── launcher-data/{database,logs,cache,downloads,staging}
├── installations/<version>/
├── user-data/{worlds,backups,screenshots,config}
└── runtimes/<vendor>-java-<major>/
```

Worlds and user data never live inside replaceable package directories.

## Installation workflow (S§7)

`InstallManager.install(version)`:

1. Catalog → manifest resolution for `version × platform × architecture` (A§1).
2. Manifest schema validation + signature verification + host compatibility +
   `minimumLauncherVersion` gate.
3. Disk space check (`statfs`, package ×4 headroom).
4. Download (resumable; a cached package with a valid checksum short-circuits).
5. Size + SHA-256 verification; corrupted packages are deleted, not installed.
6. Extraction into `launcher-data/staging/install-<version>` with budgets.
7. Layout validation (executable + required paths present, no unsafe paths).
8. Activation: previous install renamed to `<version>.previous`, staging
   renamed into place, previous removed only after success. Any failure rolls
   the previous installation back into place.
9. Registry upsert (SQLite) records the installation and its manifest JSON.

`recoverInterrupted()` clears leftover staging directories at startup.

## Resumable downloads (A§4)

`HttpDownloader` maintains per-artifact state (URL, expected size, downloaded
bytes, ETag/Last-Modified, SHA-256, partial file path, state) persisted through
`DownloadRepository`. Resume sends `Range: bytes=N-` with `If-Range`; a `200`
response (validator mismatch or server ignoring Range) restarts from zero. The
mock server implements 206 + `Content-Range` + `Accept-Ranges` + `ETag` so the
contract is exercised in integration tests.

## Trust architecture (A§5)

- **Root key**: embedded/public half in the launcher; signs key sets only.
- **Release keys**: sign catalogs and manifests (`signingKeyId` + `signature`
  over the canonical bytes with both fields stripped).
- **Key sets**: versioned monotonically; the store persists the highest
  accepted version and rejects anything lower (rollback protection), rejects
  expired sets (`expiresAt`), and refuses to resurrect revoked keys.
- Release signing keys can never authorize their own replacement — only a
  root-signed key set updates the trusted set.

Canonical serialization (`packages/security/src/canonical.ts`) sorts keys and
strips `undefined`; the fixture generator implements the identical algorithm.

## Launcher self-update (A§2)

`SelfUpdateManager` reads `launcher-releases/releases.json`, compares versions,
downloads + verifies the per-platform manifest and package into staging, and
defers activation to application quit:

- Windows: silent NSIS installer (`/S --force-run`) after the process exits.
- Linux: atomic AppImage swap with `.previous` backup + relaunch.
- macOS: staged `.app` directory swap + relaunch.

The running executable is never overwritten in place; the previous version
remains recoverable until the new one starts.

## Java runtime provisioning (A§3)

`RuntimeManager` resolves a launch descriptor's `javaMajorVersion` against the
managed `runtimes/` registry (shared across game versions when compatible).
When missing, it fetches `runtimes/catalog.json` from the distribution root,
selects a descriptor matching `javaMajorVersion × platform × architecture`,
downloads (resumable), verifies SHA-256 + size, extracts into an isolated
directory, validates the `java` executable, and registers it. It never touches
the system Java installation. Providers (Temurin, Microsoft OpenJDK,
Corretto) are metadata sources; adding one requires only a new catalog entry
shape, no changes to the Game Runtime Core.

## Launch execution (S§8)

`resolveLaunchDescriptor()` converts validated descriptors into
`{ executable, args[], cwd, env }` with:

- Executable path confinement (approved directories: installations + runtimes).
- Relative paths resolved against the installation root.
- JVM arg assembly (`-Djava.library.path`, `-cp`, main class, app args).
- `spawn(..., { shell: false })` — argv array, no shell interpolation.

Exit codes and reasons are recorded in `launch_history`; stdout/stderr stream
to per-launch log files for crash diagnostics.

## Diagnostics core (S§4.6)

`diagnostics.ts` aggregates system info, installation verification status,
download failure reports, launch history and the trusted key-set version, and
writes exportable JSON reports into `launcher-data/logs/`.

## Distribution protocol versioning (A§6)

`checkProtocolCompatibility` rejects catalogs/manifests written for a newer
protocol version than the launcher understands, surfacing a
"launcher update required" flow instead of misparsing metadata.
