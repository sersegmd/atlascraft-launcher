# AtlasCraft Distribution Protocol

Wire format consumed by AtlasCraft Launcher. Provider-independent: any HTTPS
service implementing this contract works. Endpoint URLs below are relative to
the configurable distribution root (e.g. `https://updates.example.com/`).

All JSON metadata is **Ed25519-signed over its canonical JSON form** (keys
sorted, no whitespace, `signature` and `signingKeyId` fields excluded from the
signed bytes). `tools/mock-distribution-server/build-fixtures.mjs` is the
reference implementation of the producer side.

## 1. Release catalog — `GET /releases/stable/releases.json`

```json
{
  "gameId": "atlascraft",
  "channel": "stable",
  "latestVersion": "1.0.0",
  "version": 1,
  "releases": [
    {
      "version": "1.0.0",
      "releaseDate": "2026-01-01T00:00:00Z",
      "releaseNotes": "…",
      "manifestPathTemplate": "releases/stable/{version}/{platform}/{architecture}.json"
    }
  ],
  "signingKeyId": "ed25519-…",
  "signature": "base64…"
}
```

`version` is the **distribution protocol version**. Launchers reject catalogs
written for a newer protocol than they understand.

## 2. Release manifests — `GET {manifestPathTemplate}`

Default template resolves to
`releases/stable/{version}/{platform}/{architecture}.json`
(A§1.2 directory tree — one manifest per OS × CPU architecture):

```text
releases/stable/1.0.0/
├── windows/{x64,arm64}.json
├── linux/{x64,arm64}.json
└── macos/{x64,arm64}.json
```

Manifest fields:

| Field | Notes |
|---|---|
| `schemaVersion` | manifest schema version |
| `gameId`, `version`, `channel`, `releaseDate`, `releaseNotes` | identity |
| `platform`, `architecture` | must equal the URL-resolved pair; mismatches are rejected |
| `packageUrl` | absolute HTTPS URL of the full package (no delta packages in v1) |
| `packageSizeBytes`, `packageSha256` | integrity gate before extraction |
| `minimumLauncherVersion` | semver gate; forces launcher self-update when unsatisfied (A§2.4) |
| `installationLayout` | `{ root, executablePath, requiredPaths[] }` relative to the installation |
| `launchDescriptor` | structured Java or Native descriptor (below) |
| `signingKeyId`, `signature` | release-key identity + Ed25519 signature |

### Launch descriptors

```json
{
  "runtimeType": "java",
  "javaMajorVersion": 17,
  "mainClass": "com.atlascraft.Main",
  "classpath": ["libs/game.jar"],
  "nativeLibraryPaths": ["libs/natives"],
  "jvmArguments": ["-Xmx2G"],
  "applicationArguments": [],
  "workingDirectory": "__INSTALL_DIR__",
  "allowSystemJava": false
}
```

```json
{
  "runtimeType": "native",
  "executablePath": "bin/atlascraft.sh",
  "applicationArguments": [],
  "environment": {},
  "workingDirectory": "__INSTALL_DIR__",
  "requiredDependencies": []
}
```

Descriptors are structured and zod-validated; the launcher never executes
shell strings from remote metadata. `__INSTALL_DIR__` placeholders are
substituted with the activated installation path at launch time.

## 3. Trusted key set — distributed out of band, cached locally

```json
{
  "schemaVersion": 1,
  "keySetVersion": 2,
  "keys": [
    {
      "keyId": "release-key-002",
      "algorithm": "Ed25519",
      "publicKey": "base64 DER SPKI",
      "status": "active",
      "validFrom": "2026-12-01T00:00:00Z"
    }
  ],
  "revokedKeys": ["release-key-001"],
  "expiresAt": "2030-01-01T00:00:00Z",
  "signature": "base64 — root-key signature over the canonical bytes above"
}
```

Rules (A§5): `keySetVersion` is monotonically increasing (launchers store the
highest accepted version and reject lower ones); only the root key may sign a
key set; revoked keys can never become trusted again through release metadata;
release keys cannot sign key sets.

## 4. Runtime catalog — `GET /runtimes/catalog.json`

```json
{
  "runtimes": [
    {
      "vendor": "Eclipse Temurin",
      "runtimeVersion": "17.0.9",
      "javaMajorVersion": 17,
      "platform": "linux",
      "architecture": "x64",
      "packageUrl": "https://…/temurin17-linux-x64.zip",
      "packageSizeBytes": 195000000,
      "packageSha256": "…",
      "publisherTrust": { "kind": "sha256-pinned", "reference": "…" },
      "installationLayout": { "javaExecutablePath": "bin/java" }
    }
  ]
}
```

## 5. Launcher self-update metadata — `GET /launcher-releases/releases.json`

Identical shape to the game catalog (`launcherId` instead of `gameId`) with
manifests at `launcher-releases/{version}/{platform}/{architecture}.json`
describing the launcher package (`packageUrl`, `packageSha256`,
`packageSizeBytes`, minimum supported OS, update compatibility). Game and
launcher update systems are fully independent (A§2.1).

## 6. HTTP transport requirements (A§4.2)

Producers advertising resumable downloads MUST support:

- `Accept-Ranges: bytes` on artifact responses
- `206 Partial Content` with correct `Content-Range`
- Stable `ETag` (or `Last-Modified`) validators
- `If-Range` semantics on range requests

If Range is unsupported, the launcher restarts the download from zero instead
of resuming incorrectly. Partial files are never treated as valid packages.

## 7. Versioning

Three independent identities: **game version**, **launcher version**,
**distribution protocol version**. Any breaking change to the metadata shapes
above increments the protocol version; backward-compatible additions do not.
