import { createHmac, timingSafeEqual } from "node:crypto";
import type { EmailCategory, EmailPreferences } from "@yard/shared/contract";
import { user } from "../db/schema/index.ts";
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
