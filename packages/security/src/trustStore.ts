import { promises as fs } from "node:fs";
import path from "node:path";
import { KeySetSchema, type KeySet } from "@atlascraft/shared";
import { verifyMetadataSignature } from "./ed25519.js";

export interface TrustStoreConfig {
  /** Root public key (base64 DER SPKI) embedded in the launcher. */
  rootPublicKey: string;
  /** Local persistence directory for the trust store. */
  persistenceDirectory: string;
  /** Reject expired key sets (TUF metadata expiration). Default true. */
  enforceExpiration?: boolean;
}

export interface PersistedTrustState {
  highestAcceptedKeySetVersion: number;
  lastValidatedKeySet: {
    keySetVersion: number;
    validatedAt: string;
    keyIds: string[];
    revokedKeyIds: string[];
  } | null;
}

export interface TrustStoreResult {
  accepted: boolean;
  reason?: string;
  keySet?: KeySet;
}

const TRUST_STATE_FILE = "trust-store.json";

/**
 * Manages root-trusted signing keys for release metadata.
 *
 * Trust model (Addendum §5):
 *  - Root public key is embedded; it authorizes key-set updates only.
 *  - Release signing keys sign catalogs/manifests and are rotatable/revocable.
 *  - Key sets carry a monotonically increasing version; older versions are
 *    rejected to prevent rollback attacks.
 *  - Release signing keys can never authorize their own replacement: only
 *    the root key signature legitimizes a key set.
 */
export class TrustStore {
  private readonly rootPublicKey: string;
  private readonly dir: string;
  private readonly enforceExpiration: boolean;
  private state: PersistedTrustState;
  private currentKeySet: KeySet | null = null;

  constructor(config: TrustStoreConfig) {
    this.rootPublicKey = config.rootPublicKey;
    this.dir = config.persistenceDirectory;
    this.enforceExpiration = config.enforceExpiration ?? true;
    this.state = {
      highestAcceptedKeySetVersion: 0,
      lastValidatedKeySet: null,
    };
  }

  async load(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    try {
      const raw = await fs.readFile(path.join(this.dir, TRUST_STATE_FILE), "utf8");
      const parsed = JSON.parse(raw) as PersistedTrustState;
      if (typeof parsed.highestAcceptedKeySetVersion === "number") {
        this.state = parsed;
      }
    } catch {
      // first run: keep defaults
    }
  }

  getHighestAcceptedKeySetVersion(): number {
    return this.state.highestAcceptedKeySetVersion;
  }

  /** True once a valid key set has been accepted (bootstrap completed). */
  hasTrustedKeySet(): boolean {
    return this.currentKeySet !== null;
  }

  /** Returns the currently trusted, non-revoked release signing keys. */
  getActiveReleaseKeys(): KeySet["keys"] {
    if (!this.currentKeySet) return [];
    const revoked = new Set(this.currentKeySet.revokedKeys);
    return this.currentKeySet.keys.filter((k) => k.status === "active" && !revoked.has(k.keyId));
  }

  /**
   * Validates a published key set: schema, root signature, monotonic version,
   * expiration, and revocation consistency.
   */
  async acceptKeySet(keySetJson: unknown): Promise<TrustStoreResult> {
    const parsed = KeySetSchema.safeParse(keySetJson);
    if (!parsed.success) {
      return { accepted: false, reason: `Malformed key set: ${parsed.error.issues[0]?.message}` };
    }
    const keySet = parsed.data;

    // 1. Root authorization — the key set must be signed by the root key.
    const { signature, ...signedPart } = keySet;
    const rootCheck = verifyMetadataSignature(this.rootPublicKey, signedPart, signature);
    if (!rootCheck.valid) {
      return { accepted: false, reason: `Key set not authorized by root key: ${rootCheck.reason}` };
    }

    // 2. Rollback protection.
    if (keySet.keySetVersion <= this.state.highestAcceptedKeySetVersion) {
      return {
        accepted: false,
        reason: `Key set rollback rejected (version ${keySet.keySetVersion} <= accepted ${this.state.highestAcceptedKeySetVersion})`,
      };
    }

    // 3. Metadata expiration (TUF principle).
    if (this.enforceExpiration && keySet.expiresAt) {
      const expires = Date.parse(keySet.expiresAt);
      if (Number.isFinite(expires) && expires < Date.now()) {
        return { accepted: false, reason: "Key set metadata expired" };
      }
    }

    // 4. Revocation consistency: a key listed active must not also be revoked.
    const revoked = new Set(keySet.revokedKeys);
    const inconsistent = keySet.keys.some((k) => k.status === "active" && revoked.has(k.keyId));
    if (inconsistent) {
      return { accepted: false, reason: "Key set inconsistent: an active key is also revoked" };
    }

    // 5. Every revoked key id that referenced keys previously must stay revoked.
    const activeIds = new Set(keySet.keys.filter((k) => k.status === "active").map((k) => k.keyId));
    for (const id of keySet.revokedKeys) {
      if (activeIds.has(id)) {
        return { accepted: false, reason: `Revoked key ${id} cannot become trusted again` };
      }
    }

    this.currentKeySet = keySet;
    this.state = {
      highestAcceptedKeySetVersion: keySet.keySetVersion,
      lastValidatedKeySet: {
        keySetVersion: keySet.keySetVersion,
        validatedAt: new Date().toISOString(),
        keyIds: keySet.keys.map((k) => k.keyId),
        revokedKeyIds: [...keySet.revokedKeys],
      },
    };
    await this.persist();
    return { accepted: true, keySet };
  }

  /**
   * Verifies release metadata (catalog/manifest) against the trusted key set.
   * The metadata must carry `signature` and `signingKeyId` fields.
   */
  verifyReleaseMetadata(metadata: Record<string, unknown>): TrustStoreResult {
    if (!this.currentKeySet) {
      return { accepted: false, reason: "No trusted key set loaded" };
    }
    const signingKeyId = metadata["signingKeyId"];
    const signature = metadata["signature"];
    if (typeof signingKeyId !== "string" || typeof signature !== "string") {
      return { accepted: false, reason: "Metadata missing signingKeyId or signature" };
    }
    const revoked = new Set(this.currentKeySet.revokedKeys);
    if (revoked.has(signingKeyId)) {
      return { accepted: false, reason: `Signing key ${signingKeyId} is revoked` };
    }
    const key = this.getActiveReleaseKeys().find((k) => k.keyId === signingKeyId);
    if (!key) {
      return { accepted: false, reason: `Signing key ${signingKeyId} is not trusted` };
    }
    const { signature: _sig, signingKeyId: _id, ...signedPart } = metadata;
    const result = verifyMetadataSignature(key.publicKey, signedPart, signature);
    if (!result.valid) {
      return { accepted: false, reason: `Invalid release signature: ${result.reason}` };
    }
    return { accepted: true };
  }

  private async persist(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, TRUST_STATE_FILE);
    await fs.writeFile(file, JSON.stringify(this.state, null, 2), "utf8");
  }
}
