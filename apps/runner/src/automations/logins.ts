/**
 * Logins for a flow's run (plan D, DM39, `login.inject`). The runner opens a login's sealed session and hands the
 * run's script a cookie jar: a file only the run's user may read, under the run's own directory, named by an
 * environment variable. The password (kept only so a person's "Re-login" can fill the form) never reaches the run,
 * and nothing of a session is written into the `.flow` bundle, which names logins by `lgn_` id only.
 *
 * `looksSignedOut` is the expiry check: a 401, or a redirect to a sign-in page, on a request that sent a login's
 * cookies means the session is gone, and the API marks the login expired.
 */
import { LoginId } from "@yard/shared/contract";
import { safeList, safeRemove, safeWrite } from "../fs/safe.ts";

export const LOGINS_DIR = "logins";
export const LOGIN_ENV_PREFIX = "YARD_LOGIN_";

/** A cookie as a browser exports it (Playwright's `storageState` cookies). */
export interface LoginCookie {
	name: string;
	value: string;
	domain: string;
	path?: string;
	expires?: number;
	httpOnly?: boolean;
	secure?: boolean;
	sameSite?: "Strict" | "Lax" | "None";
}

/** A login's session as sealed: its cookies, and a password only when re-login needs one. */
export interface LoginSession {
	cookies: LoginCookie[];
	origins?: { origin: string; localStorage: { name: string; value: string }[] }[];
	password?: string;
	username?: string;
}

/** What a run's script gets: `storageState` JSON (cookies and origins), never the password or the username. */
export function jarOf(session: LoginSession): { cookies: LoginCookie[]; origins: NonNullable<LoginSession["origins"]> } {
	return { cookies: session.cookies.map((c) => ({ ...c })), origins: session.origins ?? [] };
}

export const loginEnvName = (id: string): string => `${LOGIN_ENV_PREFIX}${id.slice(4).toUpperCase()}`;

/**
 * Writes each login's cookie jar under `runDir/logins/` (mode 0600) and returns the environment that names them
 * (`YARD_LOGIN_<ID>=<path>`). `runDir` is the run's own directory, removed with the run.
 */
export function injectLogins(runDir: string, sessions: Map<string, LoginSession>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [id, session] of sessions) {
		if (!LoginId.safeParse(id).success) throw new Error(`not a login id: ${id}`);
		env[loginEnvName(id)] = safeWrite(runDir, `${LOGINS_DIR}/${id}.json`, JSON.stringify(jarOf(session)), 0o600);
	}
	return env;
}

/** Removes the run's cookie jars (the run is over). */
export function clearLogins(runDir: string): void {
	let names: string[];
	try {
		names = safeList(runDir, LOGINS_DIR);
	} catch {
		return;
	}
	for (const name of names) safeRemove(runDir, `${LOGINS_DIR}/${name}`);
}

const SIGN_IN_PATH = /\/(?:log-?in|sign-?in|signon|sso|auth(?:orize)?|oauth2?|session\/new|account\/login)(?:[/?#.]|$)/i;

/** A response to a request that carried a login's cookies says the session is gone. */
export function looksSignedOut(res: { status: number; location?: string | null; url?: string }, loginUrl?: string | null): boolean {
	if (res.status === 401 || res.status === 419 || res.status === 440) return true;
	if (res.status < 300 || res.status >= 400 || !res.location) return false;
	let target: URL;
	try {
		target = new URL(res.location, res.url ?? "https://invalid.local/");
	} catch {
		return false;
	}
	if (loginUrl) {
		try {
			const login = new URL(loginUrl);
			if (target.host === login.host && target.pathname === login.pathname) return true;
		} catch {}
	}
	return SIGN_IN_PATH.test(target.pathname);
}
