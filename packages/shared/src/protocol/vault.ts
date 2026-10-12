/**
 * The org vault on the runner link (decision 22). The API holds only vault public keys and per-runner wrapped
 * private keys; these methods ask a runner that holds a vault to do what needs the private key.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";

const VaultId = z.string().regex(/^vlt_[0-9a-z]{10,40}$/);
const PublicKey = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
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
	/** Wraps a vault this runner holds for another runner, after checking the target's device signature over its key. */
	"vault.grant": defineMethod(z.object({ vaultId: VaultId, target: VaultTarget }), z.object({ wrapped: WrappedVaultKey })),
} as const;
