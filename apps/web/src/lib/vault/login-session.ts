/**
 * Re-login (DM39) without state: what the form holds, the session it seals (the runner's `LoginSession`: a cookie
 * jar, and the user name and password a later re-login fills in), and how a login's expiry reads in its row.
 */
import type { LoginVaultEntry } from "@yard/shared/contract";

/** The Re-login form for one login: a user name and password, and optionally the browser's cookies as JSON. */
export interface ReloginForm {
	id: string;
	username: string;
	password: string;
	/** A Playwright `storageState` or a bare cookie array, pasted from a signed-in browser. */
	cookies: string;
}

/** The session to seal, as JSON, and when its cookies run out; or why the form cannot be sent. */
export function sessionOf(form: ReloginForm): { json: string; expiresAt: string | null } | { error: string } {
	let cookies: { expires?: number }[] = [];
	let origins: unknown[] | undefined;
	const pasted = form.cookies.trim();
	if (pasted) {
		let parsed: unknown;
		try {
			parsed = JSON.parse(pasted);
		} catch {
			return { error: "The cookies are not JSON: paste the browser's storage state or its cookie list." };
		}
		const state = Array.isArray(parsed) ? { cookies: parsed } : (parsed as { cookies?: unknown; origins?: unknown });
		if (!state || !Array.isArray(state.cookies)) return { error: "The cookies need a `cookies` list." };
		cookies = state.cookies as { expires?: number }[];
		if (Array.isArray(state.origins)) origins = state.origins;
	}
	if (!cookies.length && !form.password) return { error: "Enter the password, or paste the cookies of a signed-in browser." };
	const ends = cookies.map((c) => c.expires).filter((e): e is number => typeof e === "number" && e > 0);
	const expiresAt = ends.length ? new Date(Math.min(...ends) * 1000).toISOString() : null;
	const session = { cookies, ...(origins ? { origins } : {}), ...(form.username.trim() ? { username: form.username.trim() } : {}), ...(form.password ? { password: form.password } : {}) };
	return { json: JSON.stringify(session), expiresAt };
}

const DAY = 86_400_000;

/** A login row's meta: "29 days left", "2 days left" (soon), "expired 12 min ago", or why it needs a sign-in. */
export function loginExpiry(l: Pick<LoginVaultEntry, "state" | "expiresAt" | "hasSession">, now = Date.now()): { text: string; tone: "default" | "warning" | "danger" } {
	if (!l.hasSession || l.state === "needs_login") return { text: "needs a sign-in", tone: "danger" };
	const at = l.expiresAt ? Date.parse(l.expiresAt) : NaN;
	if (l.state === "expired" || at <= now) return { text: Number.isNaN(at) ? "expired" : `expired ${ago(now - at)} ago`, tone: "danger" };
	if (Number.isNaN(at)) return { text: "signed in", tone: "default" };
	const days = Math.floor((at - now) / DAY);
	if (days < 1) return { text: `${Math.max(1, Math.round((at - now) / 3_600_000))} h left`, tone: "warning" };
	return { text: `${days} ${days === 1 ? "day" : "days"} left`, tone: days <= 3 ? "warning" : "default" };
}

function ago(ms: number): string {
	const min = Math.round(ms / 60_000);
	if (min < 60) return `${Math.max(1, min)} min`;
	const h = Math.round(min / 60);
	if (h < 48) return `${h} h`;
	return `${Math.round(h / 24)} days`;
}
