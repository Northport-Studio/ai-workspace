/**
 * Signed runner releases. A build's checksum comes from the same API that serves the build, so it only proves the
 * download was not cut off. A signature made with a key that never leaves the release pipeline proves the build is
 * Yard's: an API (or anything in front of it) that served another file could not sign it.
 *
 * `bun run release build runner --sign` (scripts/release/runner.ts) signs the SHA-256 of each archive with Ed25519 when YARD_RELEASE_SIGNING_KEY (a PKCS#8
 * private key, base64 DER) is set; the public half goes in RELEASE_PUBLIC_KEYS. A runner that updates itself without
 * asking (the desktop app's runners) installs only builds signed by one of these keys.
 */
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";

/**
 * The release keys a runner trusts, as base64 SPKI DER. The private half of each is the release pipeline's secret
 * YARD_RELEASE_SIGNING_KEY. To rotate, add the new key here first, ship it, then switch the secret.
 */
export const RELEASE_PUBLIC_KEYS: readonly string[] = ["MCowBQYDK2VwAyEAHHLUFFrD+KUkuSYEYlwYAuBhALdsZ6QSeMUm4SjAUQ0="];

/** What is signed for one archive: its name and checksum, so a signature cannot be moved to another file. */
export const releaseSigningMessage = (name: string, sha256: string) => `yard-release:v1:${name}:${sha256}`;

export function signRelease(privateKeyB64: string, name: string, sha256: string): string {
	const key = createPrivateKey({ key: Buffer.from(privateKeyB64, "base64"), format: "der", type: "pkcs8" });
	return sign(null, Buffer.from(releaseSigningMessage(name, sha256)), key).toString("base64");
}

/** True when `signature` is one of `keys`' over this archive's name and checksum. */
export function verifyRelease(file: { name: string; sha256: string; signature?: string | null }, keys: readonly string[] = RELEASE_PUBLIC_KEYS): boolean {
	if (!file.signature) return false;
	const message = Buffer.from(releaseSigningMessage(file.name, file.sha256));
	const signature = Buffer.from(file.signature, "base64");
	for (const k of keys) {
		try {
			if (verify(null, message, createPublicKey({ key: Buffer.from(k, "base64"), format: "der", type: "spki" }), signature)) return true;
		} catch {
			// A malformed key or signature is simply not a match.
		}
	}
	return false;
}
