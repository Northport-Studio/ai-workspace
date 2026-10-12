/**
 * The runner's encryption key for the org vault (decision 22): an X25519 key made once next to the device key, in
 * `<dataDir>/vault.key` (0600, the runner's own file, never in a workspace). Org vault private keys are wrapped for
 * it; the API keeps its public half only when the device key's signature over it verifies.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { encryptionKeyMessage, exportPrivateKey, fingerprint, generateKeyPair, importPrivateKey, publicKeyOf } from "@yard/shared/vault";
import { writeFileAtomic } from "../persist.ts";

export const vaultKeyPath = (dataDir: string) => join(dataDir, "vault.key");

export interface EncryptionKey {
	publicKey: string;
	privateKey: CryptoKey;
}

/** Loads `<dataDir>/vault.key`, or makes it (0600, written atomically) the first time. */
export async function loadOrCreateEncryptionKey(dataDir: string): Promise<EncryptionKey> {
	const file = vaultKeyPath(dataDir);
	if (existsSync(file)) {
		const saved = JSON.parse(readFileSync(file, "utf8")) as { privateKey: string };
		// Not extractable once loaded: nothing in this process needs it in another form.
		const privateKey = await importPrivateKey(saved.privateKey, false);
		return { privateKey, publicKey: await publicKeyOf(await importPrivateKey(saved.privateKey, true)) };
	}
	const pair = await generateKeyPair();
	writeFileAtomic(file, `${JSON.stringify({ publicKey: pair.publicKey, privateKey: await exportPrivateKey(pair.privateKey), createdAt: new Date().toISOString() })}\n`, 0o600);
	return pair;
}

/** The hello's `encryptionKey`: the public key and the device key's signature over it. */
export async function signedEncryptionKey(key: EncryptionKey, signMessage: (message: string) => Promise<string>): Promise<{ publicKey: string; signature: string }> {
	return { publicKey: key.publicKey, signature: await signMessage(encryptionKeyMessage(key.publicKey)) };
}

/** The fingerprint of this data directory's encryption key (`yard runner status`), or null before the runner made one. */
export async function encryptionKeyFingerprint(dataDir: string): Promise<string | null> {
	try {
		const saved = JSON.parse(readFileSync(vaultKeyPath(dataDir), "utf8")) as { publicKey: string };
		return await fingerprint(saved.publicKey);
	} catch {
		return null;
	}
}
