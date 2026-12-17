import { z } from "zod";
import { PLATFORMS, ARCHITECTURES } from "./platform.js";

/* ------------------------------------------------------------------ */
/* Launch descriptors (structured, validated — never shell strings)    */
/* ------------------------------------------------------------------ */

export const JavaLaunchDescriptorSchema = z.object({
  runtimeType: z.literal("java"),
  javaMajorVersion: z.number().int().min(8),
  mainClass: z.string().min(1),
  classpath: z.array(z.string()),
  nativeLibraryPaths: z.array(z.string()),
  jvmArguments: z.array(z.string()),
  applicationArguments: z.array(z.string()),
  workingDirectory: z.string().min(1),
  allowSystemJava: z.boolean().default(false),
});

export const NativeLaunchDescriptorSchema = z.object({
  runtimeType: z.literal("native"),
  executablePath: z.string().min(1),
  applicationArguments: z.array(z.string()),
  environment: z.record(z.string()),
  workingDirectory: z.string().min(1),
  requiredDependencies: z.array(z.string()).default([]),
});

export type JavaLaunchDescriptor = z.infer<typeof JavaLaunchDescriptorSchema>;
export type NativeLaunchDescriptor = z.infer<typeof NativeLaunchDescriptorSchema>;
export type LaunchDescriptor = JavaLaunchDescriptor | NativeLaunchDescriptor;

export const LaunchDescriptorSchema = z.discriminatedUnion("runtimeType", [
  JavaLaunchDescriptorSchema,
  NativeLaunchDescriptorSchema,
]);

/* ------------------------------------------------------------------ */
/* Release catalog (releases/stable/releases.json)                     */
/* ------------------------------------------------------------------ */

export const ReleaseEntrySchema = z.object({
  version: z.string().min(1),
  releaseDate: z.string().min(1),
  releaseNotes: z.string(),
  /** Relative URL pattern; `{platform}` and `{architecture}` placeholders. */
  manifestPathTemplate: z.string().min(1),
});

export const ReleaseCatalogSchema = z.object({
  gameId: z.string().min(1),
  channel: z.enum(["stable"]),
  latestVersion: z.string().min(1),
  version: z.number().int().min(1), // distribution protocol version
  releases: z.array(ReleaseEntrySchema),
});

export type ReleaseCatalog = z.infer<typeof ReleaseCatalogSchema>;
export type ReleaseEntry = z.infer<typeof ReleaseEntrySchema>;

/* ------------------------------------------------------------------ */
/* Release manifest (per platform + architecture)                      */
/* ------------------------------------------------------------------ */

export const InstallationLayoutSchema = z.object({
  /** Relative to the installation root; must be inside it. */
  root: z.string().default("."),
  /** Relative path of the game executable / entrypoint inside the package. */
  executablePath: z.string().min(1),
  /** Directories that must exist after extraction. */
  requiredPaths: z.array(z.string()).default([]),
});

export const ReleaseManifestSchema = z.object({
  schemaVersion: z.number().int().min(1),
  gameId: z.string().min(1),
  version: z.string().min(1),
  channel: z.enum(["stable"]),
  platform: z.string().refine((v) => (PLATFORMS as readonly string[]).includes(v), {
    message: "Unknown platform",
  }),
  architecture: z.string().refine((v) => (ARCHITECTURES as readonly string[]).includes(v), {
    message: "Unknown architecture",
  }),
  packageUrl: z.string().url(),
  packageSizeBytes: z.number().int().min(1),
  packageSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  signature: z.string().min(1), // Ed25519 signature over canonical manifest (without signature field)
  minimumLauncherVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  installationLayout: InstallationLayoutSchema,
  launchDescriptor: LaunchDescriptorSchema,
  releaseDate: z.string().min(1),
  releaseNotes: z.string().default(""),
});

export type ReleaseManifest = z.infer<typeof ReleaseManifestSchema>;

/* ------------------------------------------------------------------ */
/* Trusted key set (Addendum §5)                                       */
/* ------------------------------------------------------------------ */

export const TrustedKeySchema = z.object({
  keyId: z.string().min(1),
  algorithm: z.literal("Ed25519"),
  publicKey: z.string().min(1), // base64 DER SubjectPublicKeyInfo
  status: z.enum(["active", "revoked"]),
  validFrom: z.string().min(1),
});

export const KeySetSchema = z.object({
  schemaVersion: z.number().int().min(1),
  keySetVersion: z.number().int().min(1),
  keys: z.array(TrustedKeySchema),
  revokedKeys: z.array(z.string()).default([]),
  /** Optional but recommended: metadata expiration (TUF principle). */
  expiresAt: z.string().optional(),
  /** Ed25519 signature over the canonical key set (without signature). */
  signature: z.string().min(1),
});

export type TrustedKey = z.infer<typeof TrustedKeySchema>;
export type KeySet = z.infer<typeof KeySetSchema>;

/* ------------------------------------------------------------------ */
/* Runtime descriptors (Java runtime provisioning, Addendum §3)        */
/* ------------------------------------------------------------------ */

export const RuntimeDescriptorSchema = z.object({
  vendor: z.string().min(1),
  runtimeVersion: z.string().min(1),
  javaMajorVersion: z.number().int().min(8),
  platform: z.string().min(1),
  architecture: z.string().min(1),
  packageUrl: z.string().url(),
  packageSizeBytes: z.number().int().min(1),
  packageSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  publisherTrust: z.object({
    kind: z.enum(["sha256-pinned", "signature"]),
    /** Key id or pin used to establish publisher trust. */
    reference: z.string().min(1),
  }),
  installationLayout: z.object({
    /** Path (relative to runtime install dir) of the java executable. */
    javaExecutablePath: z.string().min(1),
  }),
});

export type RuntimeDescriptor = z.infer<typeof RuntimeDescriptorSchema>;

/* ------------------------------------------------------------------ */
/* Downloads                                                           */
/* ------------------------------------------------------------------ */

export const DownloadStateSchema = z.enum([
  "queued",
  "downloading",
  "paused",
  "verifying",
  "completed",
  "failed",
  "cancelled",
]);
export type DownloadState = z.infer<typeof DownloadStateSchema>;

export interface DownloadProgress {
  downloadId: string;
  label: string;
  state: DownloadState;
  bytesDownloaded: number;
  totalBytes: number;
  bytesPerSecond: number;
}

/** Serialized download state used to resume after an interruption. */
export interface DownloadStateRecord {
  artifactUrl: string;
  destinationPath: string;
  expectedSizeBytes: number | null;
  expectedSha256: string | null;
  downloadedBytes: number;
  etag: string | null;
  lastModified: string | null;
  partialFilePath: string;
  state: DownloadState;
  label: string;
  downloadId: string;
  updatedAt: string;
}

/* ------------------------------------------------------------------ */
/* Artifacts                                                           */
/* ------------------------------------------------------------------ */

export interface ArtifactDescriptor {
  url: string;
  expectedSizeBytes?: number;
  expectedSha256?: string;
}
