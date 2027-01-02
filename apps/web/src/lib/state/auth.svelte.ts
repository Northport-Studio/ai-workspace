import type { components } from "@yard/shared/client";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { forget } from "./recall.ts";
import { passkeyErrorText, usePasskey } from "./webauthn.ts";

export type User = components["schemas"]["User"];
export type OrgSummary = components["schemas"]["OrgSummary"];
/** The password was right and one more step is needed: a code from the authenticator app or email, a recovery code or a passkey. */
export type TwoFactorChallenge = components["schemas"]["TwoFactorChallenge"]["twoFactor"];
export type SecondFactor = TwoFactorChallenge["methods"][number];
export type PrimaryFactor = TwoFactorChallenge["preferred"];
/** What GitHub said about someone signing up through it. */
export type GithubSignupPending = components["schemas"]["GithubSignupPending"];

const MIN_PASSWORD = 10;

/** Thrown when the person closed a passkey prompt: the action ends without an error to show. */
const CANCELLED = new Error("cancelled");

/**
 * Set while this browser has (or recently had) a session. The cookie itself
 * is HttpOnly on the API origin, so this is the only thing public pages can
 * look at before deciding whether asking the API is worth a request.
 */
const SESSION_HINT_KEY = "yard:session";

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
	error = $state<string | null>(null);
	busy = $state(false);
	/** Set after a sign-in whose password was right, while the second step is asked for. */
	challenge = $state.raw<TwoFactorChallenge | null>(null);
	/** The instance has a GitHub App, so "Continue with GitHub" can be offered. */
	githubSignIn = $state(false);
	/** New accounts wait for an admin, so sign-up asks for early access. */
	earlyAccess = $state(false);
	/** `/v1/auth/providers` has answered (or failed), so `earlyAccess` can be trusted. */
	providersLoaded = $state(false);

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

	/**
	 * Signs in with the password. False either because it failed (`error`) or because a second step is needed
	 * (`challenge` is set and `error` is null): then `verifyTwoFactor` or `signInWithPasskey` finishes it.
	 */
	async signIn(email: string, password: string): Promise<boolean> {
		if (!email.trim() || !password) return this.#invalid("Enter your email and password.");
		this.challenge = null;
		let pending = false;
		const ok = await this.#run(async () => {
			const answer = await unwrap(api.POST("/v1/auth/signin", { body: { email, password } }));
			if ("twoFactor" in answer) {
				this.challenge = answer.twoFactor;
				pending = true;
				return;
			}
			await this.#reload();
		});
		return ok && !pending;
	}

	/** The second step with a code from the authenticator app or email, or a recovery code. */
	verifyTwoFactor(code: string): Promise<boolean> {
		const challenge = this.challenge;
		if (!challenge) return this.#invalid("Sign in with your password first.");
		const value = code.replace(/\s+/g, "");
		if (value.length < 6) return this.#invalid("Enter the 6-digit code.");
		return this.#run(async () => {
			try {
				await unwrap(api.POST("/v1/auth/2fa/verify", { body: { challengeId: challenge.challengeId, code: value } }));
			} catch (err) {
				throw this.#challengeError(err);
			}
			this.challenge = null;
			await this.#reload();
		});
	}

	/** Mails a sign-in code for the current challenge: switching to email, or "send a new code". */
	sendEmailCode(): Promise<boolean> {
		const challenge = this.challenge;
		if (!challenge) return this.#invalid("Sign in with your password first.");
		return this.#run(async () => {
			try {
				await unwrap(api.POST("/v1/auth/2fa/email/send", { body: { challengeId: challenge.challengeId } }));
			} catch (err) {
				throw this.#challengeError(err);
			}
		});
	}

	/**
	 * Signs in with a passkey: as the second step after the password (with `challenge` set), or on its own instead of
	 * the password. False with `error` null when the person closed the browser's prompt.
	 */
	signInWithPasskey(): Promise<boolean> {
		const challengeId = this.challenge?.challengeId;
		return this.#run(async () => {
			const { ticket, ...options } = (await unwrap(api.POST("/v1/auth/passkeys/login/options", { body: challengeId ? { challengeId } : {} }))) as { ticket: string } & Record<string, unknown>;
			let response: Record<string, unknown>;
			try {
				response = await usePasskey(options);
			} catch (err) {
				const text = passkeyErrorText(err, "use");
				throw text ? new Error(text) : CANCELLED;
			}
			try {
				await unwrap(api.POST("/v1/auth/passkeys/login/verify", { body: { ticket, response, ...(challengeId ? { challengeId } : {}) } }));
			} catch (err) {
				if (err instanceof ApiRequestError && err.status === 401 && !challengeId) throw new ApiRequestError(401, err.code, "That passkey is not known here. Sign in with your password, then add it in Account settings, under Security.");
				throw this.#challengeError(err);
			}
			this.challenge = null;
			await this.#reload();
		});
	}

	/** Whether signing in with GitHub is offered, and whether sign-up is for early access. A failure just leaves the button out. */
	async loadProviders(): Promise<void> {
		try {
			const providers = await unwrap(api.GET("/v1/auth/providers"));
			this.githubSignIn = providers.github;
			this.earlyAccess = providers.earlyAccess;
		} catch {
			this.githubSignIn = false;
		} finally {
			this.providersLoaded = true;
		}
	}

	/** Sends the browser to GitHub. It comes back signed in, at the second step, or at the GitHub sign-up form. */
	signInWithGithub(next: string | null): Promise<boolean> {
		return this.#run(async () => {
			const { url } = await unwrap(api.POST("/v1/auth/github/url", { body: next ? { next } : {} }));
			location.assign(url);
		});
	}

	/** A GitHub sign-in that needs the second step comes back to the sign-in page with the challenge in the URL. */
	resumeChallenge(challengeId: string, methods: SecondFactor[], preferred: PrimaryFactor | null): void {
		const fallback = methods.find((m): m is PrimaryFactor => m !== "recovery") ?? "totp";
		this.challenge = { challengeId, methods, preferred: preferred && methods.includes(preferred) ? preferred : fallback };
		this.error = null;
	}

	/** The GitHub sign-up a ticket stands for; null with `error` set when it expired. */
	async githubSignup(ticket: string): Promise<GithubSignupPending | null> {
		let pending: GithubSignupPending | null = null;
		await this.#run(async () => {
			pending = await unwrap(api.GET("/v1/auth/github/signup", { params: { query: { ticket } } }));
		});
		return pending;
	}

	/** Creates the account from a GitHub sign-in, with a password so it works without GitHub too. */
	completeGithubSignup(ticket: string, name: string, email: string, password: string): Promise<boolean> {
		if (!name.trim() || !email.trim()) return this.#invalid("Enter your name and email.");
		if (password.length < MIN_PASSWORD) return this.#invalid(`Use at least ${MIN_PASSWORD} characters for the password.`);
		return this.#run(async () => {
			await unwrap(api.POST("/v1/auth/github/signup", { body: { ticket, name, email, password } }));
			await this.#reload();
		});
	}

	/** Back to the password: the second step is abandoned. */
	cancelChallenge(): void {
		this.challenge = null;
		this.error = null;
	}

	/** A refused second step in plain words; an expired challenge sends the person back to the password. */
	#challengeError(err: unknown): unknown {
		if (!(err instanceof ApiRequestError)) return err;
		if (err.code === "code_invalid") return new ApiRequestError(err.status, err.code, "That code is not right. Check it and try again, or use another way to sign in.");
		if (err.code === "challenge_expired") {
			this.challenge = null;
			return new ApiRequestError(err.status, err.code, "Too many tries, or the sign-in took too long. Enter your password again.");
		}
		return err;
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

	/** The first steps of a new account were finished or skipped: they are not shown again, in any browser. */
	finishOnboarding(): Promise<boolean> {
		return this.#run(async () => {
			const { user } = await unwrap(api.POST("/v1/auth/me/onboarding"));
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
		this.status = "authed";
		hint.set(true);
	}

	#signedOut(): void {
		forget();
		this.challenge = null;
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
			this.error = err === CANCELLED ? null : errorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}
}

export const auth = new AuthState();
