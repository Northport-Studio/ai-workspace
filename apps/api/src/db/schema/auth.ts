import { boolean, index, integer, pgTable, text } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_columns.ts";

export const user = pgTable("user", {
	id: id("usr"),
	/** Always stored lowercased. */
	email: text("email").notNull().unique(),
	name: text("name").notNull(),
	passwordHash: text("password_hash").notNull(),
	emailVerifiedAt: ts("email_verified_at"),
	isAdmin: boolean("is_admin").notNull().default(false),
	/** The instance owner: the person who claimed the first admin. Only they make and remove admins. */
	isOwner: boolean("is_owner").notNull().default(false),
	/** An authenticator app is required at sign-in. Its secret and the recovery codes are sealed secrets. */
	totpEnabled: boolean("totp_enabled").notNull().default(false),
	/**
	 * A 6-digit code mailed to the verified address can finish the second step, as a backup for a passkey or an
	 * authenticator app; on its own it never makes the password a two-step sign-in. On unless the person turns it off.
	 */
	emailTwoFactor: boolean("email_two_factor").notNull().default(true),
	/** The second step sign-in offers first; ignored once that method is no longer set up. */
	twoFactorPreferred: text("two_factor_preferred", { enum: ["totp", "passkey", "email"] }),
	/** Set by an instance admin: sign-in is refused and the person's sessions are ended. */
	disabledAt: ts("disabled_at"),
	createdAt: createdAt(),
});

/** A WebAuthn credential: signs a person in without a password, and counts as their second factor. */
export const passkey = pgTable(
	"passkey",
	{
		id: id("pky"),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		/** base64url credential id, as the authenticator reports it. */
		credentialId: text("credential_id").notNull().unique(),
		/** COSE public key, base64url. */
		publicKey: text("public_key").notNull(),
		counter: integer("counter").notNull().default(0),
		transports: text("transports"),
		name: text("name").notNull(),
		createdAt: createdAt(),
		lastUsedAt: ts("last_used_at"),
	},
	(t) => [index("passkey_user_idx").on(t.userId)],
);

export const session = pgTable(
	"session",
	{
		/** sha256 of the cookie token; the token itself is never stored. */
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		createdAt: createdAt(),
		expiresAt: ts("expires_at").notNull(),
		lastSeenAt: ts("last_seen_at").notNull(),
		userAgent: text("user_agent"),
		ip: text("ip"),
	},
	(t) => [index("session_user_idx").on(t.userId)],
);

export const emailVerification = pgTable(
	"email_verification",
	{
		id: id("evc"),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		codeHash: text("code_hash").notNull(),
		attempts: integer("attempts").notNull().default(0),
		expiresAt: ts("expires_at").notNull(),
		consumedAt: ts("consumed_at"),
		createdAt: createdAt(),
	},
	(t) => [index("email_verification_user_idx").on(t.userId)],
);

/** Sliding-window rate limiting. `key` is e.g. `signin:email:a@b.c` or `signin:ip:1.2.3.4`. */
export const authAttempt = pgTable(
	"auth_attempt",
	{
		id: id("evc"),
		key: text("key").notNull(),
		at: ts("at").notNull().defaultNow(),
	},
	(t) => [index("auth_attempt_key_idx").on(t.key, t.at)],
);
