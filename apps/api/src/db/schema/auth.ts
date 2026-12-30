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
	/**
	 * Optional email, one switch per category (`EmailCategory`). Security notices are on unless turned off; activity
	 * mail is opt-in. Codes, invites and other required mail ignore these.
	 */
	emailSecurityNotices: boolean("email_security_notices").notNull().default(true),
	emailComments: boolean("email_comments").notNull().default(false),
	emailAgentInput: boolean("email_agent_input").notNull().default(false),
	emailAgentResult: boolean("email_agent_result").notNull().default(false),
	emailConflicts: boolean("email_conflicts").notNull().default(false),
	/** Monitor alerts (a flow failing, a cron job late, a runner offline): on unless turned off, an outage should reach people. */
	emailMonitors: boolean("email_monitors").notNull().default(true),
	/** Optional email gathered into one mail: `off` sends each as it happens. */
	emailDigest: text("email_digest", { enum: ["off", "daily", "weekly"] }).notNull().default("off"),
	/** When the last digest went out (`lib/digest.ts`); null: none yet, the first goes at the next sweep with something in it. */
	emailDigestSentAt: ts("email_digest_sent_at"),
	/** Set by an instance admin: sign-in is refused and the person's sessions are ended. */
	disabledAt: ts("disabled_at"),
	/**
	 * Let in by an instance admin, an accepted invite, or signing up while early access (`signup.requiresApproval`)
	 * was off. Until then the account reaches only itself: every other route answers `pending_approval`.
	 */
	approvedAt: ts("approved_at"),
	/**
	 * When the person finished or skipped the two steps a new account is shown once (`/onboarding`). Null: still to be
	 * shown. Only signing up writes null; a row made any other way, and every account from before the steps existed,
	 * gets the default and is never sent through them.
	 */
	onboardedAt: ts("onboarded_at").defaultNow(),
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
