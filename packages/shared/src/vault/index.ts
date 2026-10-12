/**
 * The org vault: public-key envelope encryption for customer secrets (decision 22).
 *
 * Each org has one X25519 vault keypair. The API keeps only the public half; the private half lives in the memory
 * of the org's runners, wrapped at rest for each runner's own X25519 encryption key. Anyone with the public key
 * (the browser, the `yard` CLI, a runner) can seal; only a runner holding the vault can open.
 *
 * Construction, WebCrypto only so the same code runs in browsers, Bun and Node: a fresh ephemeral X25519 key, ECDH
 * with the recipient, HKDF-SHA256 (salt = ephemeral public ‖ recipient public, info `yard-vault-v1`) to an
 * AES-256-GCM key, and GCM over the plaintext with `<kind>.<keyId>|<aad>` as additional data. The AAD a caller
 * passes is the row's name (`secret:<scope>:<owner>:<name>`), so a blob copied to another row does not open.
 *
 * A sealed secret is the compact string `yv1.<vaultId>.<ephemeralPub>.<nonce>.<ciphertext>`; a vault private key
 * wrapped for one runner is the same shape with the prefix `yk1` and the runner's id.
 */
import { base32, newId } from "../ids.ts";

export const VAULT_INFO = "yard-vault-v1";
export const SEALED_PREFIX = "yv1";
export const WRAPPED_PREFIX = "yk1";
/** Largest plaintext we seal (agent credential bundles are the big ones). */
export const MAX_PLAINTEXT_BYTES = 8 * 1024 * 1024;
/** Largest envelope string: the plaintext in base64url plus the header and tag. */
export const MAX_ENVELOPE_LENGTH = Math.ceil((MAX_PLAINTEXT_BYTES + 16) / 3) * 4 + 256;

const X25519 = { name: "X25519" } as const;
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

/** Thrown for anything that does not open: a wrong key, a wrong AAD, a changed byte or a malformed envelope. */
export class VaultError extends Error {
	constructor(
		readonly code: "malformed" | "wrong_vault" | "open_failed" | "too_large",
		message: string,
	) {
		super(message);
		this.name = "VaultError";
	}
}

// --- base64url ---------------------------------------------------------------------------------------------------

export function toBase64Url(bytes: Uint8Array): string {
	let bin = "";
	for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
	if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new VaultError("malformed", "not base64url");
	const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

// --- keys --------------------------------------------------------------------------------------------------------

export interface VaultKeyPair {
	/** Raw 32-byte X25519 public key, base64url. */
	publicKey: string;
	/** Extractable, so a holder can wrap it for another runner or re-seal on rotation. */
	privateKey: CryptoKey;
}

/** A fresh X25519 keypair (a vault, or a runner's encryption key). */
export async function generateKeyPair(): Promise<VaultKeyPair> {
	const pair = (await crypto.subtle.generateKey(X25519, true, ["deriveBits"])) as CryptoKeyPair;
	return { publicKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), privateKey: pair.privateKey };
}

/** PKCS#8 of a private key, base64url: how a runner keeps its own key on disk (0600) and how a vault key is wrapped. */
export async function exportPrivateKey(key: CryptoKey): Promise<string> {
	return toBase64Url(new Uint8Array(await crypto.subtle.exportKey("pkcs8", key)));
}

export async function importPrivateKey(pkcs8: string, extractable = true): Promise<CryptoKey> {
	try {
		return await crypto.subtle.importKey("pkcs8", fromBase64Url(pkcs8), X25519, extractable, ["deriveBits"]);
	} catch {
		throw new VaultError("malformed", "not an X25519 private key");
	}
}

async function importPublicKey(publicKey: string): Promise<CryptoKey> {
	const raw = fromBase64Url(publicKey);
	if (raw.length !== 32) throw new VaultError("malformed", "an X25519 public key is 32 bytes");
	return crypto.subtle.importKey("raw", raw, X25519, true, []);
}

/** The public half of a private key, base64url (JWK `x`). */
export async function publicKeyOf(privateKey: CryptoKey): Promise<string> {
	const jwk = await crypto.subtle.exportKey("jwk", privateKey);
	if (!jwk.x) throw new VaultError("malformed", "no public half");
	return jwk.x;
}

export function isPublicKey(value: string): boolean {
	return /^[A-Za-z0-9_-]{43}$/.test(value);
}

/**
 * A short, readable fingerprint of a public key for people to compare (on the Runners page and in org settings):
 * the first 100 bits of SHA-256 in base32, in groups of four, e.g. `k3f9-2mdx-q8vt-0hra-p5nc`.
 */
export async function fingerprint(publicKey: string): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", fromBase64Url(publicKey)));
	const text = base32(digest).slice(0, 20);
	return text.match(/.{4}/g)!.join("-");
}

// --- the construction --------------------------------------------------------------------------------------------

interface Parts {
	prefix: string;
	keyId: string;
	ephemeralPublic: Uint8Array<ArrayBuffer>;
	nonce: Uint8Array<ArrayBuffer>;
	ciphertext: Uint8Array<ArrayBuffer>;
}

const KEY_ID = /^[a-z]{2,5}_[0-9a-z]{10,40}$/;

export function parseEnvelope(envelope: string, prefix = SEALED_PREFIX): Parts {
	if (envelope.length > MAX_ENVELOPE_LENGTH) throw new VaultError("too_large", "envelope too large");
	const parts = envelope.split(".");
	if (parts.length !== 5 || parts[0] !== prefix) throw new VaultError("malformed", `not a ${prefix} envelope`);
	const [, keyId, eph, nonce, ct] = parts as [string, string, string, string, string];
	if (!KEY_ID.test(keyId)) throw new VaultError("malformed", "bad key id");
	const out = { prefix, keyId, ephemeralPublic: fromBase64Url(eph), nonce: fromBase64Url(nonce), ciphertext: fromBase64Url(ct) };
	if (out.ephemeralPublic.length !== 32 || out.nonce.length !== 12 || out.ciphertext.length < 16) throw new VaultError("malformed", "bad envelope part");
	return out;
}

/** The vault a sealed envelope was made for, without opening it (null when it is not an envelope). */
export function envelopeVaultId(envelope: string): string | null {
	try {
		return parseEnvelope(envelope).keyId;
	} catch {
		return null;
	}
}

export function isSealed(value: unknown): value is string {
	return typeof value === "string" && envelopeVaultId(value) !== null;
}

async function aesKey(shared: ArrayBuffer, ephemeralPublic: Uint8Array, recipientPublic: Uint8Array): Promise<CryptoKey> {
	const ikm = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
	const salt = new Uint8Array(64);
	salt.set(ephemeralPublic, 0);
	salt.set(recipientPublic, 32);
	return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode(VAULT_INFO) }, ikm, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const additionalData = (prefix: string, keyId: string, aad: string) => enc.encode(`${prefix}.${keyId}|${aad}`);

async function sealBytes(prefix: string, keyId: string, recipientPublicKey: string, plaintext: Uint8Array<ArrayBuffer>, aad: string, fixed?: { ephemeralPkcs8: string; nonce: Uint8Array<ArrayBuffer> }): Promise<string> {
	if (!KEY_ID.test(keyId)) throw new VaultError("malformed", "bad key id");
	if (plaintext.length > MAX_PLAINTEXT_BYTES) throw new VaultError("too_large", "secret too large");
	const recipient = await importPublicKey(recipientPublicKey);
	let ephemeralPrivate: CryptoKey;
	let ephemeralPublic: Uint8Array<ArrayBuffer>;
	if (fixed) {
		ephemeralPrivate = await importPrivateKey(fixed.ephemeralPkcs8);
		ephemeralPublic = fromBase64Url(await publicKeyOf(ephemeralPrivate));
	} else {
		const pair = await generateKeyPair();
		ephemeralPrivate = pair.privateKey;
		ephemeralPublic = fromBase64Url(pair.publicKey);
	}
	const shared = await crypto.subtle.deriveBits({ name: "X25519", public: recipient }, ephemeralPrivate, 256);
	const key = await aesKey(shared, ephemeralPublic, fromBase64Url(recipientPublicKey));
	const nonce = fixed?.nonce ?? crypto.getRandomValues(new Uint8Array(12));
	const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: additionalData(prefix, keyId, aad) }, key, plaintext));
	return [prefix, keyId, toBase64Url(ephemeralPublic), toBase64Url(nonce), toBase64Url(ciphertext)].join(".");
}

async function openBytes(prefix: string, keyId: string, privateKey: CryptoKey, envelope: string, aad: string): Promise<Uint8Array> {
	const parts = parseEnvelope(envelope, prefix);
	if (parts.keyId !== keyId) throw new VaultError("wrong_vault", `sealed for ${parts.keyId}, not ${keyId}`);
	try {
		const ephemeral = await crypto.subtle.importKey("raw", parts.ephemeralPublic, X25519, true, []);
		const shared = await crypto.subtle.deriveBits({ name: "X25519", public: ephemeral }, privateKey, 256);
		const key = await aesKey(shared, parts.ephemeralPublic, fromBase64Url(await publicKeyOf(privateKey)));
		return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: parts.nonce, additionalData: additionalData(prefix, keyId, aad) }, key, parts.ciphertext));
	} catch {
		throw new VaultError("open_failed", "the envelope does not open with this key and AAD");
	}
}

// --- secrets -----------------------------------------------------------------------------------------------------

export interface VaultPublic {
	id: string;
	publicKey: string;
}

export interface VaultPrivate {
	id: string;
	privateKey: CryptoKey;
}

/** Seals `plaintext` to the vault. `aad` names the row it belongs to (`secretAad(...)`). */
export function seal(vault: VaultPublic, plaintext: string, aad: string): Promise<string> {
	return sealBytes(SEALED_PREFIX, vault.id, vault.publicKey, enc.encode(plaintext), aad);
}

/**
 * Seal with a fixed ephemeral key and nonce. Only for the published test vector: reusing either leaks the
 * plaintext, so nothing else may call it.
 */
export function sealForTestVector(vault: VaultPublic, plaintext: string, aad: string, fixed: { ephemeralPkcs8: string; nonce: Uint8Array<ArrayBuffer> }): Promise<string> {
	return sealBytes(SEALED_PREFIX, vault.id, vault.publicKey, enc.encode(plaintext), aad, fixed);
}

/** Opens a sealed secret. Throws `VaultError` for a wrong vault, a wrong AAD, a changed byte or a malformed string. */
export async function open(vault: VaultPrivate, envelope: string, aad: string): Promise<string> {
	const bytes = await openBytes(SEALED_PREFIX, vault.id, vault.privateKey, envelope, aad);
	try {
		return dec.decode(bytes);
	} catch {
		throw new VaultError("open_failed", "not UTF-8");
	}
}

/** The AAD of a secret row, the same string the API's master-key `SecretStore` used. */
export const secretAad = (scope: "user" | "org" | "instance", ownerId: string, name: string) => `secret:${scope}:${ownerId}:${name}`;

/**
 * The AAD of a sealed secret: bound to its own id, which whoever seals it picks (`newId("sec")`) and the API stores it
 * under. An envelope copied into another row (another id, owner or scope) does not open.
 */
export const sealedAad = (scope: "user" | "org", ownerId: string, id: string) => secretAad(scope, ownerId, `sealed:${id}`);

export const SEALED_ID = /^sec_[0-9a-z]{26}$/;

/** What a browser, the CLI or a runner sends instead of a secret's value. */
export interface SealedSecretInput {
	id: string;
	sealed: string;
}

/** Seals a value for one row: a fresh id, and the envelope bound to it. */
export async function sealSecret(vault: VaultPublic, scope: "user" | "org", ownerId: string, plaintext: string): Promise<SealedSecretInput> {
	const id = newId("sec");
	return { id, sealed: await seal(vault, plaintext, sealedAad(scope, ownerId, id)) };
}

// --- wrapping a vault key for one runner -------------------------------------------------------------------------

export const grantAad = (vaultId: string, runnerId: string) => `vault-grant:${vaultId}:${runnerId}`;

/** Wraps the vault's private key for one runner's encryption key. */
export async function wrapKey(runner: { id: string; publicKey: string }, vault: VaultPrivate): Promise<string> {
	const pkcs8 = fromBase64Url(await exportPrivateKey(vault.privateKey));
	return sealBytes(WRAPPED_PREFIX, runner.id, runner.publicKey, pkcs8, grantAad(vault.id, runner.id));
}

/** Unwraps a vault private key this runner was granted. The result is extractable, so this runner can grant it on. */
export async function unwrapKey(runner: { id: string; privateKey: CryptoKey }, vaultId: string, wrapped: string): Promise<VaultPrivate> {
	const pkcs8 = await openBytes(WRAPPED_PREFIX, runner.id, runner.privateKey, wrapped, grantAad(vaultId, runner.id));
	return { id: vaultId, privateKey: await importPrivateKey(toBase64Url(new Uint8Array(pkcs8))) };
}

// --- signatures over a runner's encryption key -------------------------------------------------------------------

/**
 * What a runner signs with its Ed25519 device key to vouch for its X25519 encryption key. The API keeps the key
 * only when this verifies against the pinned device key, and a holder runner checks it again before wrapping.
 */
export const encryptionKeyMessage = (publicKey: string) => `yard-runner-encryption-key-v1:${publicKey}`;

/** Verifies a base64 Ed25519 signature by `devicePublicKey` (base64 raw) over `encryptionKeyMessage(publicKey)`. */
export async function verifyEncryptionKey(devicePublicKey: string, publicKey: string, signature: string): Promise<boolean> {
	try {
		const fromB64 = (s: string) => fromBase64Url(s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
		const key = await crypto.subtle.importKey("raw", fromB64(devicePublicKey), { name: "Ed25519" }, false, ["verify"]);
		return await crypto.subtle.verify({ name: "Ed25519" }, key, fromB64(signature), enc.encode(encryptionKeyMessage(publicKey)));
	} catch {
		return false;
	}
}
