/**
 * The org vault on the runner link (decision 22). The API holds only vault public keys and per-runner wrapped
 * private keys; these methods ask a runner that holds a vault to do what needs the private key.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";
import { MAX_ENVELOPE_LENGTH } from "../vault/index.ts";

export const VaultId = z.string().regex(/^vlt_[0-9a-z]{10,40}$/);
const PublicKey = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
/** A sealed secret on its way to the runner that opens it: the envelope and the AAD of the row it belongs to. */
export const SealedValue = z.object({
	sealed: z.string().regex(/^yv1\./).max(MAX_ENVELOPE_LENGTH),
	aad: z.string().max(400),
});
export type SealedValue = z.infer<typeof SealedValue>;

/** A vault a runner seals to without holding it (a refreshed agent sign-in goes to every vault it has a copy in). */
export const SealTarget = z.object({ vaultId: VaultId, publicKey: PublicKey, scope: z.enum(["user", "org"]), ownerId: z.string() });
export type SealTarget = z.infer<typeof SealTarget>;

const SecId = z.string().regex(/^sec_[0-9a-z]{26}$/);
const Envelope = z.string().regex(/^yv1\./).max(MAX_ENVELOPE_LENGTH);

/** One copy of a person's secret, sealed for one vault, bound to its own id (AAD `secret:user:<owner>:sealed:<id>`). */
export const SealedCopy = z.object({ vaultId: VaultId, id: SecId, sealed: Envelope });
export type SealedCopy = z.infer<typeof SealedCopy>;

/**
 * An agent sign-in sealed on a runner for every vault it has a copy in (`SealTarget`s the API names), with the
 * SHA-256 (hex) of the plaintext: refreshed tokens are stored compare-and-swap on it, as the API cannot open them.
 */
export const SealedBundle = z.object({ digest: z.string().regex(/^[0-9a-f]{64}$/), copies: z.array(SealedCopy).min(1).max(50) });
export type SealedBundle = z.infer<typeof SealedBundle>;

/** A vault private key wrapped for one runner (`yk1.…`). */
export const WrappedVaultKey = z.string().regex(/^yk1\.[a-z]{2,5}_[0-9a-z]{10,40}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,400}$/);

/** A runner the vault key is wrapped for, with the device signature that vouches for its encryption key. */
export const VaultTarget = z.object({
	runnerId: z.string(),
	encryptionPublicKey: PublicKey,
	/** The runner's pinned Ed25519 device key (raw, base64) and its signature over `encryptionKeyMessage(encryptionPublicKey)`. */
	devicePublicKey: z.string().min(40).max(64),
	signature: z.string().min(40).max(200),
});
export type VaultTarget = z.infer<typeof VaultTarget>;

export const vaultMethods = {
	/**
	 * The vaults this runner holds, sent after every welcome and after a grant changes. Replaces what the runner
	 * kept: a vault not listed is forgotten. Keys are unwrapped into memory only.
	 */
	"vault.load": defineMethod(
		z.object({ vaults: z.array(z.object({ id: VaultId, orgId: z.string(), publicKey: PublicKey, wrapped: WrappedVaultKey })).max(500) }),
		z.object({ loaded: z.array(z.string()), failed: z.array(z.object({ id: z.string(), error: z.string() })) }),
	),
	/** Makes an org's vault keypair here and wraps the private key for this runner. The private key never leaves wrapped otherwise. */
	"vault.create": defineMethod(z.object({ vaultId: VaultId, orgId: z.string() }), z.object({ publicKey: PublicKey, wrapped: WrappedVaultKey })),
	/**
	 * Masks known secret values (sealed, so only this runner can read them) wherever they appear in `evidence`, as
	 * written and URL-encoded, with the same rules as `redactEvidence`. Incident evidence goes through here before the
	 * API stores it, so a value a step leaked unmasked never lands in its database.
	 */
	"vault.redact": defineMethod(z.object({ values: z.array(SealedValue).max(1000), evidence: z.unknown() }), z.object({ evidence: z.unknown() })),
	/**
	 * Makes a hosted database's credentials here (a random password) and returns them sealed to the org vault for the
	 * row `id` (AAD `secret:org:<orgId>:sealed:<id>`), so the API stores what it never saw.
	 */
	"vault.generateDbCredentials": defineMethod(
		z.object({ vaultId: VaultId, orgId: z.string(), id: z.string().regex(/^sec_[0-9a-z]{26}$/), user: z.string().max(63), database: z.string().max(63) }),
		z.object({ sealed: z.string().regex(/^yv1\./).max(MAX_ENVELOPE_LENGTH) }),
	),
	/**
	 * Seals a copy of a person's secret (an agent sign-in) for another vault of theirs: a turn runs in an organization
	 * whose vault has no copy yet. Only `user` secrets, opened with a vault this runner holds.
	 */
	"vault.reseal": defineMethod(z.object({ from: SealedValue, to: SealTarget, id: SecId }), z.object({ sealed: Envelope })),
	/**
	 * Signs S3 requests with an org bucket's secret key, which comes sealed (decision 22): the API gets URLs that live
	 * minutes, never the key. Up to 500 at once (a runner's sync asks for many).
	 */
	"storage.presign": defineMethod(
		z.object({
			bucket: z.object({ endpoint: z.string().url().max(500), region: z.string().max(64), bucket: z.string().max(255), accessKeyId: z.string().max(256), virtualHost: z.boolean().optional() }),
			secret: SealedValue,
			requests: z
				.array(z.object({ method: z.enum(["GET", "PUT", "DELETE", "HEAD"]), key: z.string().max(2048), expiresIn: z.number().int().min(1).max(7 * 24 * 3600), query: z.record(z.string(), z.string().max(2048)).optional(), headers: z.record(z.string().max(64), z.string().max(2048)).optional() }))
				.min(1)
				.max(500),
		}),
		z.object({ urls: z.array(z.string()) }),
	),
	/**
	 * Posts an alert to a channel's webhook, whose URL comes sealed: the runner opens it and posts `payload` as JSON.
	 * Answers the status, never the URL.
	 */
	"alert.post": defineMethod(
		z.object({
			url: SealedValue,
			/** The host the channel shows (what people see in the app): a sealed URL that points elsewhere is refused. */
			host: z.string().max(300),
			payload: z.unknown(),
			timeoutMs: z.number().int().min(100).max(30_000).default(10_000),
		}),
		z.object({ ok: z.boolean(), status: z.number().int().nullable(), error: z.string().max(500).nullable() }),
	),
	/**
	 * Calls Mistral with a key that comes sealed (decision 22): `verify` checks it, `transcribe` turns a recording into
	 * text. The runner sends the key only to Mistral's own address (or the one its own config names), never to one the
	 * API gives.
	 */
	"integration.mistral": defineMethod(
		z.object({ key: SealedValue, op: z.enum(["verify", "transcribe"]), audio: z.string().max(40 * 1024 * 1024).optional(), mimeType: z.string().max(100).optional() }),
		z.object({ status: z.number().int().nullable(), text: z.string().optional(), error: z.string().max(300).nullable() }),
	),
	/**
	 * Rotates a vault this runner holds: makes a new keypair (`vaultId`), opens every envelope with the old key and
	 * seals it again with the new one under the same AAD, and wraps the new private key for this runner. The API swaps
	 * the rows and has the other holders' grants wrapped again; the old key opens nothing sealed after.
	 */
	"vault.rotate": defineMethod(
		z.object({ from: VaultId, vaultId: VaultId, orgId: z.string(), envelopes: z.array(z.object({ id: SecId, sealed: Envelope, aad: z.string().max(400) })).max(20_000) }),
		z.object({ publicKey: PublicKey, wrapped: WrappedVaultKey, envelopes: z.array(z.object({ id: SecId, sealed: Envelope })) }),
	),
	/** Wraps a vault this runner holds for another runner, after checking the target's device signature over its key. */
	"vault.grant": defineMethod(z.object({ vaultId: VaultId, target: VaultTarget }), z.object({ wrapped: WrappedVaultKey })),
} as const;
