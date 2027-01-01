import { sql } from "drizzle-orm";
import { index, pgTable, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";
import { runner } from "./machine.ts";

/**
 * An org's vault (decision 22): the public half of its X25519 keypair. Browsers, the CLI and runners seal customer
 * secrets to it; the private half exists only on runners, wrapped per runner in `vault_grant`.
 */
export const orgVault = pgTable(
	"org_vault",
	{
		id: id("vlt"),
		orgId: text("org_id")
			.notNull()
			.references(() => org.id, { onDelete: "cascade" }),
		publicKey: text("public_key").notNull(),
		/** What people compare on the Runners page and in org settings (`fingerprint()` of the public key). */
		fingerprint: text("fingerprint").notNull(),
		createdByRunner: text("created_by_runner").references(() => runner.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		/** Set only inside a rotation's transaction, while the new vault takes over and this one is deleted. */
		retiredAt: ts("retired_at"),
	},
	// One live vault per org; a rotation briefly has the retiring one next to it.
	(t) => [uniqueIndex("org_vault_org").on(t.orgId).where(sql`${t.retiredAt} is null`)],
);

/**
 * A runner's access to a vault: the vault private key wrapped for that runner's encryption key, which the API cannot
 * open. `wrappedPrivateKey` is null while an approved grant waits for a holder runner to come online and wrap it.
 */
export const vaultGrant = pgTable(
	"vault_grant",
	{
		id: id("vgr"),
		vaultId: text("vault_id")
			.notNull()
			.references(() => orgVault.id, { onDelete: "cascade" }),
		runnerId: text("runner_id")
			.notNull()
			.references(() => runner.id, { onDelete: "cascade" }),
		/** The runner encryption key it was wrapped for: a runner that changes key needs a new grant. */
		encryptionPublicKey: text("encryption_public_key").notNull(),
		wrappedPrivateKey: text("wrapped_private_key"),
		grantedByRunner: text("granted_by_runner").references(() => runner.id, { onDelete: "set null" }),
		/** The admin who approved it; null for the runner that made the vault and for official runners. */
		approvedByUser: text("approved_by_user").references(() => user.id, { onDelete: "set null" }),
		wrappedAt: ts("wrapped_at"),
		/** When the runner last reported it opened this key (`vault.load`); null until it did, or after it failed to. */
		loadedAt: ts("loaded_at"),
		/** Why the last try to wrap (`vault.grant` on a holder) or load this key failed; null once one worked. */
		error: text("error"),
		createdAt: createdAt(),
	},
	(t) => [unique("vault_grant_vault_runner").on(t.vaultId, t.runnerId), index("vault_grant_runner_idx").on(t.runnerId)],
);

/**
 * Customer secrets sealed to an org vault (decision 22). The API stores and forwards `envelope` and cannot open it.
 * `id` is chosen by whoever sealed it (`sec_…`) and is bound into the envelope's AAD (`secret:<scope>:<owner>:sealed:<id>`).
 * `name` is what the secret is to its owner (`monitor-env:<varId>`, `agent:<accountId>`, …); a person's own secret
 * (an agent sign-in) has one copy per vault of the orgs it is used in.
 */
export const sealedSecret = pgTable(
	"sealed_secret",
	{
		id: text("id").primaryKey(),
		scope: text("scope", { enum: ["user", "org"] }).notNull(),
		ownerId: text("owner_id").notNull(),
		name: text("name").notNull(),
		vaultId: text("vault_id")
			.notNull()
			.references(() => orgVault.id, { onDelete: "cascade" }),
		envelope: text("envelope").notNull(),
		/**
		 * SHA-256 of the plaintext, kept only for agent credential bundles (high-entropy tokens): compare-and-store of
		 * refreshed sign-ins needs it, and the API cannot open the envelope to compare.
		 */
		digest: text("digest"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [unique("sealed_secret_owner_name_vault").on(t.scope, t.ownerId, t.name, t.vaultId), index("sealed_secret_vault_idx").on(t.vaultId)],
);
