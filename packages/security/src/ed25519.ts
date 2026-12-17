import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  KeyObject,
} from "node:crypto";
import { canonicalJsonString } from "./canonical.js";

export interface Ed25519KeyPair {
  /** base64 DER SubjectPublicKeyInfo */
  publicKey: string;
  /** base64 DER PKCS#8 — must never be shipped or embedded in the app */
  privateKey: string;
}

export function generateEd25519KeyPair(): Ed25519KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
  };
}

function toPrivateKeyObject(base64Der: string): KeyObject {
  return createPrivateKey({
    key: Buffer.from(base64Der, "base64"),
    format: "der",
    type: "pkcs8",
  });
}

function toPublicKeyObject(base64Der: string): KeyObject {
  return createPublicKey({
    key: Buffer.from(base64Der, "base64"),
    format: "der",
    type: "spki",
  });
}

/** Signs the canonical serialization of a metadata object (signature field excluded upstream). */
export function signMetadata(
  privateKeyBase64: string,
  metadata: Record<string, unknown>
): string {
  const data = Buffer.from(canonicalJsonString(metadata), "utf8");
  const signature = cryptoSign(null, data, toPrivateKeyObject(privateKeyBase64));
  return signature.toString("base64");
}

export interface VerifyResult {
  valid: boolean;
  reason?: string;
}

/** Verifies an Ed25519 signature over the canonical serialization of metadata. */
export function verifyMetadataSignature(
  publicKeyBase64: string,
  metadata: Record<string, unknown>,
  signatureBase64: string
): VerifyResult {
  try {
    const data = Buffer.from(canonicalJsonString(metadata), "utf8");
    const signature = Buffer.from(signatureBase64, "base64");
    const ok = cryptoVerify(null, data, toPublicKeyObject(publicKeyBase64), signature);
    return ok ? { valid: true } : { valid: false, reason: "Signature mismatch" };
  } catch (error) {
    return { valid: false, reason: `Verification error: ${(error as Error).message}` };
  }
}

/** Stable key identifier: SHA-256 of the base64 public key material. */
export function deriveKeyId(publicKeyBase64: string): string {
  const digest = createHash("sha256").update(publicKeyBase64, "utf8").digest("hex");
  return `ed25519-${digest.slice(0, 16)}`;
}
