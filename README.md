<div align="center">

# AtlasCraft Launcher

**The desktop companion for the AtlasCraft game — discover, download, verify, install, manage and launch, all from one place.**

[![Release](https://img.shields.io/badge/version-1.0.0-blue)]()
[![License](https://img.shields.io/badge/license-MIT-green)]()
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-lightgrey)]()
[![UI](https://img.shields.io/badge/interface-English-orange)]()

*A modern, security-first game launcher — built as an independent product that never touches the game's source code.*

</div>

---

## About

AtlasCraft Launcher is a standalone desktop application for playing and managing **AtlasCraft**. It treats the game as an external, distributable product: the game's source code and repository are never read, modified, or bundled. Everything the launcher knows about a release comes exclusively from **signed release metadata**, and every byte it downloads is **verified** before it ever reaches your disk.

The entire interface is in **English**, designed dark-first with a gaming aesthetic, and organized around a clear page-per-task navigation model.

---

## Feature Highlights

### Version discovery and releases
- Browses a live release catalog published by the distribution backend.
- Resolves per-release manifests for your exact **platform** (Windows / Linux / macOS) and **architecture** (x64 / arm64).
- Enforces a `minimumLauncherVersion` gate: if a game release requires a newer launcher, the launcher self-updates first — the gate can never be bypassed.

### Resumable, verified downloads
- Downloads resume automatically using HTTP **Range / 206 / ETag / If-Range** — interrupted transfers continue where they left off.
- Every artifact is verified by **size** and **SHA-256** before extraction; a partial or tampered download is never accepted.
- Live progress reporting for every transfer, visible in the Downloads page.

### Hardened installation
- Archive extraction rejects absolute paths, `..` traversal, entries escaping the destination, and enforces entry-count and uncompressed-size budgets.
- Installations go through a staging workflow with automatic **recovery**: a failed install never leaves a half-broken game behind.

### Java runtime management
- A built-in Java Runtime Manager provisions the right **Java 17 / Java 21** runtime per game version, from pluggable provider definitions (Temurin, Microsoft OpenJDK, Corretto).
- Runtimes live in an isolated directory — the launcher manages them so the game always runs on a compatible JVM.

### Installations, worlds and backups
- Multiple named game installations can coexist side by side.
- Worlds are browsable, backed up and restorable from the Worlds page.
- Full **launch history** is recorded locally, per installation.

### Self-updating launcher
- The launcher updates itself through a channel that is fully **independent** from game updates.
- Trust key sets, catalogs and manifests are all signed and version-monotonic — see the security model below.

### Diagnostics
- A dedicated Diagnostics page surfaces local logs, environment facts and troubleshooting information.

---

## The Interface

Seven pages, one task each:

| Page | What it does |
|---|---|
| **Home** | Launcher overview, current installation and quick launch |
| **Versions** | Browse the release catalog and pick a game version |
| **Worlds** | Manage world saves, backups and restores |
| **Downloads** | Live progress for all active and past transfers |
| **Settings** | Launcher preferences, persisted across restarts |
| **Diagnostics** | Logs and environment information |
| **About** | Product, version and license information |

---

## Architecture

Six independent cores, implemented as workspace packages with strict boundaries:

| Package | Core | Responsibility |
|---|---|---|
| `packages/shared` | — | Types, schemas, version / protocol / platform utilities |
| `packages/security` | **Security Core** | Ed25519 signing, canonical serialization, trust store, key rotation, rollback protection |
| `packages/distribution` | **Distribution Core** | `DistributionProvider` abstraction, HTTP catalog/manifest client, platform + architecture manifest resolution |
| `packages/installer` | **Installation Core** | Resumable downloader, verification, hardened extraction, staging install workflow, recovery |
| `packages/database` | *(shared)* | SQLite persistence with versioned migrations and typed repositories |
| `packages/runtime` | **Game Runtime Core** | Launch descriptor resolver, Java Runtime Manager, process manager |
| `apps/desktop` | **Application Core + UI** | Electron main / preload / renderer, restricted IPC gateway, self-update manager, diagnostics, Vue 3 dark-first interface |

Three-process isolation: a hardened **main** process, a sandboxed **preload** bridge, and a **renderer** that never touches the filesystem directly. All communication crosses a restricted, schema-validated IPC gateway.

---

## Security Model

- **HTTPS-only** distribution roots for all production metadata and artifacts.
- **Ed25519** signatures over canonical JSON for catalogs, manifests and key sets.
- **Two-tier trust** (TUF principles): an embedded *root key* authorizes key sets; rotatable, revocable *release signing keys* sign release metadata.
- Key-set versions increase monotonically and are persisted — **rollback attacks are rejected**.
- Packages are verified by size + **SHA-256** before extraction; partial downloads are never treated as valid.
- Archive extraction enforces path-safety budgets and rejects anything escaping the destination.
- Launch descriptors are structured and validated; executables must resolve inside approved installation / runtime directories, and processes are spawned without a shell.
- Electron hardening: `contextIsolation` enabled, `nodeIntegration` disabled, sandbox on, strict CSP, and a restricted zod-validated IPC allowlist with no remote content.

---

## Independent Version Identities

Game releases and launcher releases version independently:

| Identity | Example | Source |
|---|---|---|
| Game version | `1.0.0` | release catalog / manifests |
| Launcher version | `1.0.0` | launcher build metadata |
| Distribution protocol version | `1` | shared protocol definitions |

---

## On-Disk Layout

At runtime the launcher keeps everything under a single `AtlasCraft/` root on the user's machine:

```text
AtlasCraft/
├── launcher-data/      # database, settings, trust store, logs
├── installations/      # installed game versions
├── runtimes/           # managed Java runtimes (17 / 21)
└── user-data/          # worlds, backups, user content
```

---

## Repository Layout

```text
atlascraft-launcher/
├── apps/desktop/            # the desktop application (main, preload, renderer)
├── packages/                # shared, security, distribution, installer,
│                            # database, runtime, ui
├── tools/                   # development support utilities
├── tests/                   # unit, integration and end-to-end suites
├── docs/                    # architecture & distribution protocol documentation
└── scripts/                 # workspace helper scripts
```

A comprehensive automated test suite covers the manifest system, self-update primitives, runtime provisioning, resumable downloads and the full security model — including tampered signatures, unauthorized and revoked keys, key-set rollback, path-traversal archives and budget enforcement.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — the full system design, core boundaries and data flow.
- [Distribution Protocol](docs/DISTRIBUTION-PROTOCOL.md) — the signed wire format: catalogs, manifests, key sets and trust rules.

---

## License

Released under the [MIT License](LICENSE). AtlasCraft the game, its assets and its trademarks are separate products governed by their own terms.
