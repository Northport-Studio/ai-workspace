import { createHmac, timingSafeEqual } from "node:crypto";
import type { EmailCategory, EmailDigest, EmailPreferences, NotificationEvent, NotificationPrefs } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import { notificationPref, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { EmailLink } from "./email-layout.ts";

/** Each category's switch on `user`, and how the settings page and the footer name it. */
export const EMAIL_CATEGORIES = {
	security: { column: "emailSecurityNotices", label: "Security notices" },
	comments: { column: "emailComments", label: "Mentions and replies" },
	agent_input: { column: "emailAgentInput", label: "Agent needs my input" },
	agent_result: { column: "emailAgentResult", label: "Agent finished or failed" },
	conflicts: { column: "emailConflicts", label: "File conflicts" },
	monitors: { column: "emailMonitors", label: "Monitor alerts" },
} as const satisfies Record<EmailCategory, { column: keyof typeof user.$inferSelect; label: string }>;

export const CATEGORY_IDS = Object.keys(EMAIL_CATEGORIES) as EmailCategory[];

export type PreferenceColumns = { [K in EmailCategory as (typeof EMAIL_CATEGORIES)[K]["column"]]: boolean };

export const toEmailPreferences = (row: PreferenceColumns): EmailPreferences =>
	Object.fromEntries(CATEGORY_IDS.map((c) => [c, row[EMAIL_CATEGORIES[c].column]])) as EmailPreferences;

/** The columns to set for a (partial) preferences change. */
export const preferenceColumns = (prefs: Partial<EmailPreferences>): Partial<PreferenceColumns> =>
	Object.fromEntries(CATEGORY_IDS.filter((c) => prefs[c] !== undefined).map((c) => [EMAIL_CATEGORIES[c].column, prefs[c]]));

/** The key unsubscribe links are signed with, derived from the master key so it never leaves the instance. */
export const unsubscribeKey = (masterKey: Buffer): Buffer => createHmac("sha256", masterKey).update("yard:email-unsubscribe:v1").digest();

export function unsubscribeToken(deps: Pick<AppDeps, "emailKey">, userId: string, category: EmailCategory): string {
	return createHmac("sha256", deps.emailKey).update(`${userId}:${category}`).digest("base64url");
}

export function verifyUnsubscribeToken(deps: Pick<AppDeps, "emailKey">, userId: string, category: EmailCategory, token: string): boolean {
	const want = Buffer.from(unsubscribeToken(deps, userId, category));
	const got = Buffer.from(token);
	return want.length === got.length && timingSafeEqual(want, got);
}

const query = (userId: string, category: EmailCategory, token: string) => `u=${encodeURIComponent(userId)}&c=${category}&t=${token}`;

/** "Manage email preferences": in every email to someone with an account. */
export const preferencesLink = (deps: Pick<AppDeps, "env">): EmailLink => ({ label: "Manage email preferences", url: `${deps.env.PUBLIC_WEB_URL}/account/email` });

/**
 * What an optional email adds: the footer's reason and links, and the RFC 8058 headers that let a mail client
 * unsubscribe in one click (a POST straight to the API, no sign-in).
 */
export function optionalMail(deps: Pick<AppDeps, "env" | "emailKey">, userId: string, category: EmailCategory) {
	const q = query(userId, category, unsubscribeToken(deps, userId, category));
	return {
		footer: {
			reason: `You get this because ${EMAIL_CATEGORIES[category].label} is on in your Yard email settings.`,
			links: [preferencesLink(deps), { label: "Unsubscribe from these emails", url: `${deps.env.PUBLIC_WEB_URL}/email/unsubscribe?${q}` }],
		},
		headers: {
			"List-Unsubscribe": `<${deps.env.PUBLIC_API_URL}/v1/email/unsubscribe?${q}>`,
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
		},
	};
}

/** The footer of required mail to someone with an account: why they got it, and where to manage email. */
export const accountFooter = (deps: Pick<AppDeps, "env">, reason: string) => ({ reason, links: [preferencesLink(deps)] });

/**
 * You → Notifications (O11): each event, its label, the old email switch it falls back to, and its defaults. An
 * event's email row in `notification_pref` wins; without one, the category's `user.email_*` switch decides.
 */
export const NOTIFICATION_EVENTS = {
	mentioned: { label: "Mentioned or replied to", category: "comments", inbox: true },
	assigned: { label: "Assigned to me", category: null, inbox: true, email: false },
	review_requested: { label: "Review requested", category: null, inbox: true, email: false },
	agent_input: { label: "Agent needs my input", category: "agent_input", inbox: true },
	run_finished: { label: "Run finished", category: "agent_result", inbox: true },
	run_failed: { label: "Run failed", category: "agent_result", inbox: true },
	conflicts: { label: "File conflicts", category: "conflicts", inbox: true },
	invite: { label: "Invited to a project", category: null, inbox: true, email: true },
	machine_offline: { label: "Machine offline", category: "monitors", inbox: true },
	low_space: { label: "Low space on a machine", category: "monitors", inbox: true },
	monitors: { label: "Monitor alerts", category: "monitors", inbox: true },
	billing: { label: "Billing", category: null, inbox: true, email: true },
	security: { label: "Security notices", category: "security", inbox: null },
} as const satisfies Record<NotificationEvent, { label: string; category: EmailCategory | null; inbox: boolean | null; email?: boolean }>;

export const NOTIFICATION_EVENT_IDS = Object.keys(NOTIFICATION_EVENTS) as NotificationEvent[];

type PrefRow = { event: string; channel: "inbox" | "email"; enabled: boolean };

/** One person's notification table: stored rows over the old email switches over the defaults. */
export function toNotificationPrefs(columns: PreferenceColumns & { emailDigest: EmailDigest }, rows: PrefRow[]): NotificationPrefs {
	const stored = new Map(rows.map((r) => [`${r.event}:${r.channel}`, r.enabled]));
	return {
		digest: columns.emailDigest,
		events: NOTIFICATION_EVENT_IDS.map((event) => {
			const def: { label: string; category: EmailCategory | null; inbox: boolean | null; email?: boolean } = NOTIFICATION_EVENTS[event];
			const fallback = def.category ? columns[EMAIL_CATEGORIES[def.category].column] : (def.email ?? false);
			return { event, label: def.label, inbox: def.inbox === null ? null : (stored.get(`${event}:inbox`) ?? def.inbox), email: stored.get(`${event}:email`) ?? fallback };
		}),
	};
}

/** The events an old email category covers. */
export const eventsOfCategory = (category: EmailCategory): NotificationEvent[] => NOTIFICATION_EVENT_IDS.filter((e) => NOTIFICATION_EVENTS[e].category === category);

/**
 * The old switches as the new table has them: a category is on while any of its events still mails. Kept in step so
 * mail sent by category (and the old `/auth/email-preferences`) agrees with the Notifications page.
 */
export function categoryColumns(prefs: NotificationPrefs): Partial<PreferenceColumns> {
	const on = new Map(prefs.events.map((e) => [e.event, e.email === true]));
	return preferenceColumns(Object.fromEntries(CATEGORY_IDS.map((c) => [c, eventsOfCategory(c).some((e) => on.get(e))])) as EmailPreferences);
}

/** Whether `event` may reach this person's Inbox (no stored row: the event's default). */
export async function inboxAllowed(deps: Pick<AppDeps, "db">, userId: string, event: NotificationEvent): Promise<boolean> {
	const def: { inbox: boolean | null } = NOTIFICATION_EVENTS[event];
	if (def.inbox === null) return true;
	const [row] = await deps.db
		.select({ enabled: notificationPref.enabled })
		.from(notificationPref)
		.where(and(eq(notificationPref.userId, userId), eq(notificationPref.event, event), eq(notificationPref.channel, "inbox")));
	return row?.enabled ?? def.inbox;
}

/** Whether `event` is mailed to this person: its email row, else its category's switch (the fallback), else its default. */
export async function emailAllowed(deps: Pick<AppDeps, "db">, userId: string, event: NotificationEvent): Promise<boolean> {
	const [row] = await deps.db
		.select({ enabled: notificationPref.enabled })
		.from(notificationPref)
		.where(and(eq(notificationPref.userId, userId), eq(notificationPref.event, event), eq(notificationPref.channel, "email")));
	if (row) return row.enabled;
	const def: { category: EmailCategory | null; email?: boolean } = NOTIFICATION_EVENTS[event];
	if (!def.category) return def.email ?? false;
	const [u] = await deps.db.select({ on: user[EMAIL_CATEGORIES[def.category].column] }).from(user).where(eq(user.id, userId));
	return u?.on ?? false;
}
