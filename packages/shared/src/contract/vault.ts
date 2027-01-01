import { z } from "zod";
import { MAX_ENVELOPE_LENGTH } from "../vault/index.ts";

/** A secret sealed to the org vault (`yv1.<vaultId>.<ephemeralPub>.<nonce>.<ciphertext>`); only a runner opens it. */
export const SealedEnvelope = z
	.string()
	.max(MAX_ENVELOPE_LENGTH)
	.regex(/^yv1\.[a-z]{2,5}_[0-9a-z]{10,40}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$/, "a sealed envelope (yv1.…)")
	.meta({ id: "SealedEnvelope", description: "A secret sealed to the org vault public key. The API stores and forwards it but cannot open it." });
export type SealedEnvelope = z.infer<typeof SealedEnvelope>;

/**
 * A secret's value as browsers, the CLI and runners send it (decision 22): sealed to the org vault, bound to `id`
 * (`sec_…`, chosen by whoever sealed it) through the AAD `secret:<scope>:<owner>:sealed:<id>`.
 */
export const SealedSecret = z
	.object({ id: z.string().regex(/^sec_[0-9a-z]{26}$/, "a sec_… id"), sealed: SealedEnvelope })
	.meta({ id: "SealedSecret" });
export type SealedSecret = z.infer<typeof SealedSecret>;

const RunnerScope = z.enum(["official", "org", "personal"]);

/** An org's vault as people see it: the public key browsers seal to, and the fingerprint to compare. */
export const VaultKey = z
	.object({ id: z.string(), publicKey: z.string(), fingerprint: z.string(), createdAt: z.string() })
	.meta({ id: "VaultKey" });
export type VaultKey = z.infer<typeof VaultKey>;

export const VaultHolder = z
	.object({
		runnerId: z.string(),
		name: z.string(),
		scope: RunnerScope,
		online: z.boolean(),
		/**
		 * False while an approved grant waits for a runner that holds the vault to come online and wrap the key, or when it
		 * was wrapped for an earlier encryption key of the runner (it opens nothing then).
		 */
		ready: z.boolean(),
		/** The runner reported it opened the key the last time it was sent (on its last connect). */
		loaded: z.boolean(),
		/** Why sharing the key with this runner, or its loading it, last failed; null when nothing failed. */
		error: z.string().nullable(),
		/** The fingerprint of the runner's own encryption key. */
		fingerprint: z.string().nullable(),
		approvedBy: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "VaultHolder" });
export type VaultHolder = z.infer<typeof VaultHolder>;

export const VaultCandidate = z
	.object({
		runnerId: z.string(),
		name: z.string(),
		scope: RunnerScope,
		online: z.boolean(),
		hostname: z.string().nullable(),
		/** Null: the runner is too old to have an encryption key; update it first. */
		fingerprint: z.string().nullable(),
	})
	.meta({ id: "VaultCandidate" });
export type VaultCandidate = z.infer<typeof VaultCandidate>;

/** `GET /v1/orgs/{org}/vault`: the vault (null until a runner makes it), who holds it and who waits for an admin. */
export const OrgVault = z
	.object({
		orgId: z.string(),
		vault: VaultKey.nullable(),
		holders: z.array(VaultHolder),
		pending: z.array(VaultCandidate),
		/** The caller may approve, revoke and set up (an org admin). */
		canManage: z.boolean(),
		/**
		 * Customer secrets of the org still under Yard's master key (stored before the vault): they are sealed into the
		 * vault as soon as a runner holding it is online. Zero once they all moved.
		 */
		legacySecrets: z.number().int(),
		/** An online runner has the key loaded and can share it. False: approved runners wait in vain, and an admin may reset the vault. */
		reachable: z.boolean(),
		/** Secrets sealed to the vault now: what a reset deletes. */
		sealedSecrets: z.number().int(),
	})
	.meta({ id: "OrgVault" });
export type OrgVault = z.infer<typeof OrgVault>;

export const SetUpVaultBody = z.object({ runnerId: z.string().optional() }).meta({ id: "SetUpVaultBody" });

/** `POST /v1/orgs/{org}/vault/reset`: the runner to make the new vault on (else an online org runner). */
export const ResetVaultBody = z.object({ runnerId: z.string().optional() }).meta({ id: "ResetVaultBody" });

/** `GET /v1/workspaces/{ws}/vault`: the key secrets of this workspace are sealed to (its org's vault), null until there is one. */
export const WorkspaceVault = z.object({ orgId: z.string(), vault: VaultKey.nullable() }).meta({ id: "WorkspaceVault" });
export type WorkspaceVault = z.infer<typeof WorkspaceVault>;

/** One copy of a person's own secret (an API key), sealed in the browser for one of their org vaults. */
export const SealedSecretCopy = z
	.object({ vaultId: z.string().regex(/^vlt_[0-9a-z]{10,40}$/), id: z.string().regex(/^sec_[0-9a-z]{26}$/), sealed: SealedEnvelope })
	.meta({ id: "SealedSecretCopy" });
export type SealedSecretCopy = z.infer<typeof SealedSecretCopy>;

/** `GET /v1/me/vaults`: the vaults of the caller's orgs; a secret of their own is sealed for each (AAD owner: `userId`). */
export const MyVaults = z
	.object({ userId: z.string(), vaults: z.array(z.object({ id: z.string(), orgId: z.string(), publicKey: z.string() })) })
	.meta({ id: "MyVaults" });
export type MyVaults = z.infer<typeof MyVaults>;

/** A secret's name as people and agents use it (`STRIPE_KEY`); upper case, digits and `_`. */
export const SecretNameText = z
	.string()
	.min(1)
	.max(128)
	.regex(/^[A-Z_][A-Z0-9_]*$/, "upper case letters, digits and _")
	.meta({ id: "SecretNameText" });

/**
 * DM38: a named secret, a view over a stored value (its sealed row is never changed by a rename). `set`: a value is
 * stored; `requested`: an agent asked for it and no one has entered it yet; `missing`: neither.
 */
/**
 * A project secret's value, sealed in the browser or the CLI to the org vault (plan O, O23, O30). There is no plaintext
 * field: the API refuses anything but an envelope. `owners`: seen by whoever set it first and org admins.
 */
export const PutProjectSecretBody = z
	.object({ sealed: SealedSecret, visibility: z.enum(["owners", "members"]).optional() })
	.strict()
	.meta({ id: "PutProjectSecretBody" });
export type PutProjectSecretBody = z.infer<typeof PutProjectSecretBody>;

export const SecretNameView = z
	.object({
		id: z.string(),
		name: z.string(),
		/** Null: the whole org. */
		projectId: z.string().nullable(),
		/** `owners`: whoever named it and org admins see it; `members`: every member does. */
		visibility: z.enum(["owners", "members"]),
		state: z.enum(["set", "requested", "missing"]),
		requestedByAgentId: z.string().nullable(),
		requestedAt: z.string().nullable(),
		useCount: z.number().int(),
		lastUsedAt: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "SecretNameView" });
export type SecretNameView = z.infer<typeof SecretNameView>;

export const SecretNameList = z.object({ names: z.array(SecretNameView) }).meta({ id: "SecretNameList" });
export type SecretNameList = z.infer<typeof SecretNameList>;

/** A secret's value as a request carries it: sealed to the org vault, or plain from a client older than the vault. */
export const SecretNameValue = z
	.object({ sealed: SealedSecret.optional(), value: z.string().max(10_000).optional() })
	.meta({ id: "SecretNameValue" });
export type SecretNameValue = z.infer<typeof SecretNameValue>;

export const CreateSecretNameBody = z
	.object({ name: SecretNameText, projectId: z.string().nullable().default(null), visibility: z.enum(["owners", "members"]).default("owners"), sealed: SealedSecret.optional(), value: z.string().max(10_000).optional() })
	.meta({ id: "CreateSecretNameBody" });
export type CreateSecretNameBody = z.infer<typeof CreateSecretNameBody>;

/** Renames, or changes who sees it; the value and its sealed row stay as they are. */
export const UpdateSecretNameBody = z
	.object({ name: SecretNameText.optional(), visibility: z.enum(["owners", "members"]).optional() })
	.meta({ id: "UpdateSecretNameBody" });
export type UpdateSecretNameBody = z.infer<typeof UpdateSecretNameBody>;

/** An agent (or a member for one) asks for a secret by name; an admin enters its value later. */
export const RequestSecretNameBody = z
	.object({ name: SecretNameText, projectId: z.string().nullable().default(null), agentId: z.string().nullable().default(null) })
	.meta({ id: "RequestSecretNameBody" });
export type RequestSecretNameBody = z.infer<typeof RequestSecretNameBody>;
