import { index, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";
import { user } from "./auth.ts";
import { org } from "./org.ts";

/**
 * A key a person or an organization uses to call the API without a browser
 * session: scripts, CI and the `yard` CLI. Only the sha256 of the secret is
 * stored (it is 32 random bytes, so a fast hash is enough, as for sessions);
 * the secret is shown once. See docs/security.md → API keys.
 */
export const apiKey = pgTable(
	"api_key",
	{
		id: id("key"),
		ownerKind: text("owner_kind", { enum: ["user", "org"] }).notNull(),
		/** The person the key acts as: the owner of a personal key, the creator of an org key. */
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** Org keys only: the one organization the key can reach. */
		orgId: text("org_id").references(() => org.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		/** The first characters of the secret, shown in lists so a key can be recognised. */
		prefix: text("prefix").notNull(),
		tokenHash: text("token_hash").notNull().unique(),
		/** After a rotation the replaced secret keeps working until `previousExpiresAt`. */
		previousTokenHash: text("previous_token_hash").unique(),
		previousExpiresAt: ts("previous_expires_at"),
		scopes: text("scopes").array().notNull(),
		/** Org keys: the highest org role the key acts with (never above its creator's current role). */
		role: text("role", { enum: ["admin", "member"] }),
		expiresAt: ts("expires_at"),
		lastUsedAt: ts("last_used_at"),
		lastUsedIp: text("last_used_ip"),
		revokedAt: ts("revoked_at"),
		createdAt: createdAt(),
	},
	(t) => [index("api_key_user_idx").on(t.userId), index("api_key_org_idx").on(t.orgId)],
);

/**
 * `yard login`: a device-code sign-in. The CLI holds the device token and
 * polls; the person confirms the short code in the browser; the API mints a
 * personal key and keeps it sealed (in `secret`, under this row's id) until
 * the CLI picks it up, once.
 * In the database rather than in memory, so any API process can answer.
 */
export const cliLogin = pgTable("cli_login", {
	id: id("cli"),
	codeHash: text("code_hash").notNull().unique(),
	deviceTokenHash: text("device_token_hash").notNull().unique(),
	hostname: text("hostname").notNull(),
	scopes: text("scopes").array().notNull(),
	userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
	keyId: text("key_id").references(() => apiKey.id, { onDelete: "cascade" }),
	deniedAt: ts("denied_at"),
	approvedAt: ts("approved_at"),
	pickedUpAt: ts("picked_up_at"),
	expiresAt: ts("expires_at").notNull(),
	createdAt: createdAt(),
});

/**
 * Signing Yard for desktop's window in through the system browser (decision 029, phase 5): passkeys and GitHub work
 * there when the window's engine cannot use them. The window holds the secret; the browser, signed in, confirms the
 * code; then the window may redeem the secret once, within 60 seconds of the confirmation, for a session of its own.
 * Only hashes are stored.
 */
export const signInHandoff = pgTable("sign_in_handoff", {
	id: id("hnd"),
	codeHash: text("code_hash").notNull().unique(),
	secretHash: text("secret_hash").notNull().unique(),
	userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
	approvedAt: ts("approved_at"),
	deniedAt: ts("denied_at"),
	redeemedAt: ts("redeemed_at"),
	expiresAt: ts("expires_at").notNull(),
	createdAt: createdAt(),
});
