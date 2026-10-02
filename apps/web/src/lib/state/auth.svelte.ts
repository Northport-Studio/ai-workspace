import type { components } from "@horus/shared/client";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type User = components["schemas"]["User"];
export type OrgSummary = components["schemas"]["OrgSummary"];

const MIN_PASSWORD = 10;

/**
 * Set while this browser has (or recently had) a session. The cookie itself
 * is HttpOnly on the API origin, so this is the only thing public pages can
 * look at before deciding whether asking the API is worth a request.
 */
const SESSION_HINT_KEY = "horus:session";

const hint = {
	get: () => typeof localStorage !== "undefined" && localStorage.getItem(SESSION_HINT_KEY) === "1",
	set: (on: boolean) => {
		if (typeof localStorage === "undefined") return;
		if (on) localStorage.setItem(SESSION_HINT_KEY, "1");
		else localStorage.removeItem(SESSION_HINT_KEY);
	},
};

/**
 * The signed-in person and their organizations. Methods report success as a
 * boolean and leave the reason in `error`; navigation is the caller's job.
 */
class AuthState {
	status = $state<"unknown" | "anon" | "authed">("unknown");
	user = $state<User | null>(null);
	orgs = $state<OrgSummary[]>([]);
	verificationRequired = $state(false);
	error = $state<string | null>(null);
	busy = $state(false);

	#pending: Promise<void> | null = null;

	/** Resolves once the session is known. Safe to await from every layout: it fetches once. */
	ensure(): Promise<void> {
		if (this.status !== "unknown") return Promise.resolve();
		this.#pending ??= this.load().finally(() => (this.#pending = null));
		return this.#pending;
	}

	/**
	 * `ensure()` for public pages (home, sign in, invite): asks the API only
	 * when this browser has signed in before. A first-time visitor makes no
	 * request, so there is no 401 in their console; the status then stays
	 * "unknown" and guarded pages still check for real.
	 */
	ensureIfSeen(): Promise<void> {
		return hint.get() ? this.ensure() : Promise.resolve();
	}

	/** Reads the session. 401 means signed out; a network failure leaves the status unknown so the next call retries. */
	async load(): Promise<void> {
		try {
			await this.#reload();
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 401) {
				this.#signedOut();
			} else {
				this.error = errorText(err);
			}
		}
	}

	/** Re-reads the user and org list after something changed them. */
	refresh(): Promise<void> {
		return this.load();
	}

	clearError(): void {
		this.error = null;
	}

	signIn(email: string, password: string): Promise<boolean> {
		if (!email.trim() || !password) return this.#invalid("Enter your email and password.");
		return this.#run(async () => {
			await unwrap(api.POST("/v1/auth/signin", { body: { email, password } }));
			await this.#reload();
		});
	}

	signUp(name: string, email: string, password: string): Promise<boolean> {
		if (!name.trim() || !email.trim()) return this.#invalid("Enter your name and email.");
		if (password.length < MIN_PASSWORD) return this.#invalid(`Use at least ${MIN_PASSWORD} characters for the password.`);
		return this.#run(async () => {
			await unwrap(api.POST("/v1/auth/signup", { body: { name, email, password } }));
			await this.#reload();
		});
	}

	verify(code: string): Promise<boolean> {
		return this.#run(async () => {
			const { user } = await unwrap(api.POST("/v1/auth/verify", { body: { code } }));
			this.user = user;
		});
	}

	resendCode(): Promise<boolean> {
		return this.#run(async () => {
			await unwrap(api.POST("/v1/auth/verify/resend"));
		});
	}

	signOut(): Promise<boolean> {
		return this.#run(async () => {
			await unwrap(api.POST("/v1/auth/signout"));
			this.#signedOut();
		});
	}

	updateProfile(name: string): Promise<boolean> {
		return this.#run(async () => {
			const { user } = await unwrap(api.PATCH("/v1/auth/me", { body: { name } }));
			this.user = user;
		});
	}

	changePassword(current: string, next: string): Promise<boolean> {
		if (next.length < MIN_PASSWORD) return this.#invalid(`Use at least ${MIN_PASSWORD} characters for the new password.`);
		return this.#run(async () => {
			await unwrap(api.PUT("/v1/auth/password", { body: { current, next } }));
		});
	}

	/** Reads the session and throws when it cannot. Callers decide what a failure means. */
	async #reload(): Promise<void> {
		const me = await unwrap(api.GET("/v1/auth/me"));
		this.user = me.user;
		this.orgs = me.orgs;
		this.verificationRequired = me.verificationRequired;
		this.status = "authed";
		hint.set(true);
	}

	#signedOut(): void {
		this.user = null;
		this.orgs = [];
		this.status = "anon";
		hint.set(false);
	}

	/** Rejected before any request was made. */
	#invalid(message: string): Promise<boolean> {
		this.error = message;
		return Promise.resolve(false);
	}

	async #run(action: () => Promise<void>): Promise<boolean> {
		this.busy = true;
		this.error = null;
		try {
			await action();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}
}

export const auth = new AuthState();
