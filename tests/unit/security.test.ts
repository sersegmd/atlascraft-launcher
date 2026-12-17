import { describe, it, expect } from "vitest";
import {
  canonicalJsonString,
  generateEd25519KeyPair,
  signMetadata,
  verifyMetadataSignature,
  deriveKeyId,
} from "@atlascraft/security";
import { TrustStore } from "@atlascraft/security";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* ------------------------- canonical serialization ------------------------ */

describe("canonical JSON", () => {
  it("sorts keys lexicographically and removes undefined", () => {
    expect(canonicalJsonString({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalJsonString({ a: 1, skip: undefined })).toBe('{"a":1}');
    expect(canonicalJsonString({ nested: { z: [3, 1], y: "s" } })).toBe(
      '{"nested":{"y":"s","z":[3,1]}}'
    );
  });
});

/* ------------------------------ signatures -------------------------------- */

describe("Ed25519 metadata signatures", () => {
  const { publicKey, privateKey } = generateEd25519KeyPair();
  const metadata = { version: "1.0.0", platform: "linux", items: [1, 2, 3] };
  const signature = signMetadata(privateKey, metadata);

  it("verifies a valid signature", () => {
    expect(verifyMetadataSignature(publicKey, metadata, signature).valid).toBe(true);
  });

  it("rejects a tampered payload", () => {
    const tampered = { ...metadata, platform: "macos" };
    expect(verifyMetadataSignature(publicKey, tampered, signature).valid).toBe(false);
  });

  it("rejects a wrong key", () => {
    const other = generateEd25519KeyPair();
    expect(verifyMetadataSignature(other.publicKey, metadata, signature).valid).toBe(false);
  });

  it("derives stable key ids", () => {
    expect(deriveKeyId(publicKey)).toBe(deriveKeyId(publicKey));
    expect(deriveKeyId(publicKey)).toMatch(/^ed25519-/);
  });
});

/* ------------------------------ trust store -------------------------------- */

async function makeStore() {
  const root = generateEd25519KeyPair();
  const release = generateEd25519KeyPair();
  const dir = await mkdtemp(path.join(tmpdir(), "trust-"));
  const store = new TrustStore({ rootPublicKey: root.publicKey, persistenceDirectory: dir });
  await store.load();
  return { root, release, store, dir };
}

function makeKeySet(root: { privateKey: string }, release: { publicKey: string }, overrides: Record<string, unknown> = {}) {
  const keySet: Record<string, unknown> = {
    schemaVersion: 1,
    keySetVersion: 1,
    keys: [
      {
        keyId: "release-key-001",
        algorithm: "Ed25519",
        publicKey: release.publicKey,
        status: "active",
        validFrom: "2026-01-01T00:00:00Z",
      },
    ],
    revokedKeys: [],
    expiresAt: "2030-01-01T00:00:00Z",
    ...overrides,
  };
  return { ...keySet, signature: signMetadata(root.privateKey, keySet) };
}

describe("TrustStore", () => {
  it("accepts a root-signed key set", async () => {
    const { root, release, store } = await makeStore();
    const result = await store.acceptKeySet(makeKeySet(root, release));
    expect(result.accepted).toBe(true);
    expect(store.getActiveReleaseKeys()).toHaveLength(1);
    expect(store.hasTrustedKeySet()).toBe(true);
  });

  it("rejects a key set signed by a release key (self-authorization)", async () => {
    const { root, release, store } = await makeStore();
    const keySet = makeKeySet(root, release);
    // Re-sign with the release private key instead of the root key.
    const { signature, ...unsigned } = keySet;
    const forged = { ...unsigned, signature: signMetadata(release.privateKey, unsigned) };
    const result = await store.acceptKeySet(forged);
    expect(result.accepted).toBe(false);
  });

  it("rejects key-set rollback", async () => {
    const { root, release, store } = await makeStore();
    await store.acceptKeySet(makeKeySet(root, release, { keySetVersion: 2 }));
    const rollback = await store.acceptKeySet(makeKeySet(root, release, { keySetVersion: 1 }));
    expect(rollback.accepted).toBe(false);
    expect(rollback.reason).toContain("rollback");
  });

  it("rejects a revoked key signing metadata", async () => {
    const { root, release, store } = await makeStore();
    await store.acceptKeySet(makeKeySet(root, release));
    // The launcher strips signingKeyId before verifying, so the signature is
    // computed over the metadata without it.
    const signature = signMetadata(release.privateKey, { hello: "world" });
    const metadata = { hello: "world", signingKeyId: "release-key-001", signature };
    expect(store.verifyReleaseMetadata(metadata).accepted).toBe(true);

    const rotated = makeKeySet(root, release, {
      keySetVersion: 2,
      revokedKeys: ["release-key-001"],
      keys: [
        {
          keyId: "release-key-001",
          algorithm: "Ed25519",
          publicKey: release.publicKey,
          status: "revoked",
          validFrom: "2026-01-01T00:00:00Z",
        },
      ],
    });
    const accept = await store.acceptKeySet(rotated);
    expect(accept.accepted).toBe(true);
    const after = store.verifyReleaseMetadata(metadata);
    expect(after.accepted).toBe(false);
    expect(after.reason).toContain("revoked");
  });

  it("rejects unauthorized signing keys", async () => {
    const { root, release, store } = await makeStore();
    await store.acceptKeySet(makeKeySet(root, release));
    const rogue = generateEd25519KeyPair();
    const signature = signMetadata(rogue.privateKey, { hello: "world" });
    const metadata = { hello: "world", signingKeyId: "ed25519-rogue", signature };
    expect(store.verifyReleaseMetadata(metadata).accepted).toBe(false);
  });

  it("rejects expired key sets", async () => {
    const { root, release, store } = await makeStore();
    const result = await store.acceptKeySet(
      makeKeySet(root, release, { expiresAt: "2000-01-01T00:00:00Z" })
    );
    expect(result.accepted).toBe(false);
    expect(result.reason).toContain("expired");
  });

  it("rejects malformed key sets", async () => {
    const { store } = await makeStore();
    const result = await store.acceptKeySet({ nonsense: true });
    expect(result.accepted).toBe(false);
    expect(result.reason).toContain("Malformed");
  });
});
