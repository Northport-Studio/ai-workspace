import { z } from "zod";
import { OrgRole } from "../roles.ts";
import { PASTE_AS_FILE_MAX, PASTE_AS_FILE_MIN } from "../paste-as-file.ts";

export const Email = z
	.string()
	.trim()
	.toLowerCase()
	.pipe(z.email().max(254));

export const Password = z.string().min(10, "Use at least 10 characters").max(200);

/** A second step that can be the one sign-in starts with. */
export const PrimaryFactor = z.enum(["totp", "passkey", "email"]);
export type PrimaryFactor = z.infer<typeof PrimaryFactor>;
export const SecondFactor = z.enum(["totp", "passkey", "email", "recovery"]);
export type SecondFactor = z.infer<typeof SecondFactor>;

export const User = z
	.object({
		id: z.string(),
		email: z.string(),
		name: z.string(),
		emailVerified: z.boolean(),
		isAdmin: z.boolean(),
		/** Waiting for early access: an instance admin has not let the account in yet, so it reaches only itself (`pending_approval`). */
		pendingApproval: z.boolean(),
		/** The two steps a new account is shown once (`/onboarding`) were finished or skipped. */
		onboarded: z.boolean(),
		/** What protects sign-in beyond the password. */
		twoFactor: z.object({ totp: z.boolean(), email: z.boolean(), passkeys: z.number().int(), recoveryCodesLeft: z.number().int(), preferred: PrimaryFactor.nullable() }),
		createdAt: z.string(),
	})
	.meta({ id: "User" });

/** The password was right; one more step is needed before there is a session. */
export const TwoFactorChallenge = z
	.object({ twoFactor: z.object({ challengeId: z.string(), methods: z.array(SecondFactor), preferred: PrimaryFactor }) })
	.meta({ id: "TwoFactorChallenge" });
export const TotpSetup = z.object({ secret: z.string(), otpauthUrl: z.string() }).meta({ id: "TotpSetup" });
export const TotpCodeBody = z.object({ code: z.string().trim().min(6).max(32) }).meta({ id: "TotpCodeBody" });
export const RecoveryCodes = z.object({ recoveryCodes: z.array(z.string()) }).meta({ id: "RecoveryCodes" });
export const TwoFactorVerifyBody = z.object({ challengeId: z.string(), code: z.string().trim().min(6).max(32) }).meta({ id: "TwoFactorVerifyBody" });
export const TwoFactorEmailSendBody = z.object({ challengeId: z.string() }).meta({ id: "TwoFactorEmailSendBody" });
export const EmailFactorDisableBody = z.object({ password: z.string().min(1).max(200) }).meta({ id: "EmailFactorDisableBody" });
export const TwoFactorPreferredBody = z.object({ method: PrimaryFactor }).meta({ id: "TwoFactorPreferredBody" });
export const Passkey = z.object({ id: z.string(), name: z.string(), createdAt: z.string(), lastUsedAt: z.string().nullable() }).meta({ id: "Passkey" });
export const PasskeyRegisterBody = z.object({ name: z.string().trim().min(1).max(60), response: z.record(z.string(), z.unknown()) }).meta({ id: "PasskeyRegisterBody" });
export const PasskeyLoginOptionsBody = z.object({ challengeId: z.string().optional() }).meta({ id: "PasskeyLoginOptionsBody" });
/** `ticket` comes with the options from `…/login/options` and goes back with the response. */
export const PasskeyLoginBody = z.object({ ticket: z.string(), challengeId: z.string().optional(), response: z.record(z.string(), z.unknown()) }).meta({ id: "PasskeyLoginBody" });
export type User = z.infer<typeof User>;

export const OrgSummary = z
	.object({
		id: z.string(),
		slug: z.string(),
		name: z.string(),
		role: OrgRole,
	})
	.meta({ id: "OrgSummary" });
export type OrgSummary = z.infer<typeof OrgSummary>;

export const SignUpBody = z.object({ email: Email, password: Password, name: z.string().trim().min(1).max(80) }).meta({ id: "SignUpBody" });
export const SignInBody = z.object({ email: Email, password: z.string().min(1).max(200) }).meta({ id: "SignInBody" });
export const VerifyBody = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") }).meta({ id: "VerifyBody" });
export const ChangePasswordBody = z.object({ current: z.string().min(1).max(200), next: Password }).meta({ id: "ChangePasswordBody" });
export const UpdateProfileBody = z.object({ name: z.string().trim().min(1).max(80) }).meta({ id: "UpdateProfileBody" });
export const AuthProviders = z
	.object({
		github: z.boolean(),
		/** New accounts wait for an admin (`signup.requiresApproval`), so sign-up asks for early access. */
		earlyAccess: z.boolean(),
	})
	.meta({ id: "AuthProviders" });
export const GithubSigninBody = z.object({ next: z.string().max(300).optional() }).meta({ id: "GithubSigninBody" });
/** What GitHub told us about someone signing up through it; the form starts from this. */
export const GithubSignupPending = z.object({ login: z.string(), name: z.string().nullable(), email: z.string().nullable() }).meta({ id: "GithubSignupPending" });
export const GithubSignupBody = z.object({ ticket: z.string(), email: Email, password: Password, name: z.string().trim().min(1).max(80) }).meta({ id: "GithubSignupBody" });

export const Me = z
	.object({
		user: User,
		orgs: z.array(OrgSummary),
	})
	.meta({ id: "Me" });
export type Me = z.infer<typeof Me>;

export const UserResponse = z.object({ user: User }).meta({ id: "UserResponse" });

const Width = z.number().int().min(0).max(4000);

/** In a workspace: every block of its docs and canvases and every repository, or only what is selected. */
export const DefaultWorkspaceContext = z.enum(["workspace", "selected"]).meta({ id: "DefaultWorkspaceContext" });
export type DefaultWorkspaceContext = z.infer<typeof DefaultWorkspaceContext>;
/** In a project: the spec and everything linked to it, or only the spec and what is selected. */
export const DefaultProjectContext = z.enum(["project", "selected"]).meta({ id: "DefaultProjectContext" });
export type DefaultProjectContext = z.infer<typeof DefaultProjectContext>;

/** A thing pinned to the sidebar's Pinned section: what a `WorkRef` of the web app stands for. */
export const NavPin = z
	.object({
		kind: z.enum(["doc", "prototype", "project", "research", "block", "file", "repo"]),
		id: z.string().min(1).max(200),
		label: z.string().max(300),
		sheetId: z.string().max(200).nullable().optional(),
		blockType: z.string().max(40).optional(),
		/** A workspace file's path. */
		path: z.string().max(1024).optional(),
		/** A repository's id. */
		repoId: z.string().max(200).optional(),
		/** A repository's branch or pull request: a moving reference (the sha is not kept). */
		ref: z
			.object({ type: z.enum(["branch", "pr", "commit", "issue"]), name: z.string().min(1).max(300), number: z.number().int().positive().optional() })
			.optional(),
	})
	.meta({ id: "NavPin" });
export type NavPin = z.infer<typeof NavPin>;

/**
 * Settings that follow the account to every browser: how the workspace
 * frame is laid out, how files are shown, how the canvas behaves and what
 * the agent reads when nothing is selected. Every field is optional; what
 * is not set keeps its default.
 */
/** One thing this person opened in a workspace: a doc, prototype, project, investigation or file. */
export const RecentItem = z
	.object({
		kind: z.enum(["doc", "prototype", "project", "research", "file"]),
		/** The doc's, block's, project's or tab's id; a file's path. */
		id: z.string().min(1).max(500),
		workspace: z.string().min(1).max(64),
		title: z.string().max(200),
		/** When it was last opened. */
		at: z.string().max(40),
		/** How often it was opened since `since`. */
		count: z.number().int().min(1).max(100000),
		/** Where the count starts: it begins again after 30 days. */
		since: z.string().max(40),
	})
	.meta({ id: "RecentItem" });
export type RecentItem = z.infer<typeof RecentItem>;

export const Preferences = z
	.object({
		layout: z
			.object({
				leftOpen: z.boolean(),
				rightOpen: z.boolean(),
				/** Docked next to the canvas (true) or floating over it and hiding when not in use (false). */
				leftPinned: z.boolean(),
				rightPinned: z.boolean(),
				leftWidth: Width,
				rightWidth: Width,
				panel: z.enum(["terminal", "git"]).nullable(),
				panelHeight: Width,
			})
			.partial(),
		files: z
			.object({
				/** Show dotfiles and ignored folders in the explorer. */
				hidden: z.boolean(),
				wordWrap: z.boolean(),
				minimap: z.boolean(),
			})
			.partial(),
		canvas: z
			.object({
				grid: z.boolean(),
				snap: z.boolean(),
				/** Snap to the grid as well as to other blocks. */
				gridSnap: z.boolean(),
				/** How close (screen px) a dragged note must come to another before they offer to merge. */
				mergeReach: z.number().int().min(1).max(24),
			})
			.partial(),
		/**
		 * What the agent reads when a message is sent with nothing selected. Not set: nothing but the message on a
		 * workspace board, and everything linked in a project.
		 */
		context: z
			.object({
				workspace: DefaultWorkspaceContext,
				project: DefaultProjectContext,
			})
			.partial(),
		/**
		 * The sidebar's Pinned section, per workspace (its id is the key), in the order shown. This is the person's own
		 * list; it changes nothing the agent reads.
		 */
		pins: z.record(z.string().max(100), z.array(NavPin).max(200)),
		/** What this person opened last, newest first, across workspaces. Replaced whole by a change. */
		recent: z.array(RecentItem).max(60),
		/**
		 * The sidebar's sections as this person arranged them, the same in every workspace: `order` lists section ids
		 * (`recent`, `active` (Projects), `messages`, `unread`, `view:<mod>/<view>`) first to last, a section not listed keeps its
		 * place after those; `hidden` lists the ones the person took out (Customize sidebar brings them back).
		 */
		sidebar: z
			.object({
				order: z.array(z.string().max(200)).max(60),
				hidden: z.array(z.string().max(200)).max(60),
			})
			.partial(),
		/** How composers treat pasted text. */
		composer: z
			.object({
				/** Pasted text this long or longer is attached as a file. Null: never by length. Not set: `PASTE_AS_FILE_DEFAULT`. */
				pasteAsFileAt: z.number().int().min(PASTE_AS_FILE_MIN).max(PASTE_AS_FILE_MAX).nullable(),
			})
			.partial(),
		/**
		 * "This could be a mod" cards this person turned down, by topic (lowercase): `never` for good, `later` (Not now)
		 * until the ISO time given. The chat's agent is told not to suggest them.
		 */
		modSuggest: z
			.object({
				never: z.array(z.string().max(40)).max(200),
				later: z.record(z.string().max(40), z.string().max(40)),
			})
			.partial(),
		/** Ports of a box (docs/previews.md). */
		previews: z
			.object({
				/** Projects where the chat does not ask to publish a port that starts listening ("Don't ask in this project"). */
				quiet: z.array(z.string().max(100)).max(200),
			})
			.partial(),
	})
	.partial()
	.meta({ id: "Preferences" });
export type Preferences = z.infer<typeof Preferences>;

/** A change to the preferences: each section given is merged into the stored one, field by field. */
export const UpdatePreferencesBody = Preferences.meta({ id: "UpdatePreferencesBody" });
export const PreferencesResponse = z.object({ preferences: Preferences }).meta({ id: "PreferencesResponse" });

/** Optional email a person can turn off. Codes, invites and other required mail are always sent. */
export const EmailCategory = z.enum(["security", "comments", "agent_input", "agent_result", "conflicts", "monitors"]).meta({ id: "EmailCategory" });
export type EmailCategory = z.infer<typeof EmailCategory>;
/** One switch per category: true means the person gets that email. */
export const EmailPreferences = z
	.object({ security: z.boolean(), comments: z.boolean(), agent_input: z.boolean(), agent_result: z.boolean(), conflicts: z.boolean(), monitors: z.boolean() })
	.meta({ id: "EmailPreferences" });
export type EmailPreferences = z.infer<typeof EmailPreferences>;
export const UpdateEmailPreferencesBody = EmailPreferences.partial().meta({ id: "UpdateEmailPreferencesBody" });
/** The link in an optional email: who, which category, and the HMAC that proves the instance made it. */
export const EmailUnsubscribeQuery = z.object({ u: z.string().min(1).max(64), c: EmailCategory, t: z.string().min(1).max(128) });
export const EmailUnsubscribed = z.object({ category: EmailCategory }).meta({ id: "EmailUnsubscribed" });

/** Yard for desktop's window starts signing in through the system browser (decision 029). */
export const HandoffStart = z
	.object({
		/** Shown in the window and on the browser's page: `XXXX-XXXX`. */
		code: z.string(),
		/** Kept by the window to redeem with. Never shown, never in a URL. */
		secret: z.string(),
		/** The page to open in the system browser. */
		verifyUrl: z.string(),
		/** Seconds between redeem attempts. */
		interval: z.number().int(),
		expiresAt: z.string(),
	})
	.meta({ id: "HandoffStart" });

export const HandoffRedeemBody = z.object({ secret: z.string().min(10) }).meta({ id: "HandoffRedeemBody" });

/** `approved` comes once, with the session cookie and the user; later attempts say `expired`. */
export const HandoffRedeem = z
	.object({ status: z.enum(["pending", "approved", "denied", "expired"]), user: User.optional() })
	.meta({ id: "HandoffRedeem" });

export const HandoffRequest = z
	.object({ code: z.string(), status: z.enum(["pending", "approved", "denied", "expired"]), expiresAt: z.string() })
	.meta({ id: "HandoffRequest" });
