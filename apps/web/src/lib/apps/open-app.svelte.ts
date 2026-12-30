/**
 * `/open-app?url=…` (A70): an app address opened through Yard. First it asks what the address needs (`gate`):
 * - `org`: a session. A signed-out visitor is sent to sign in and back; then the API issues a short-lived ticket
 *   for the app's host and the browser goes on to it, which sets a cookie on that host only.
 * - `password`: a signed-in member of the org goes in with a ticket like `org`; anyone else types the app's
 *   password and gets a guest ticket for that one app.
 * - `link`: nothing; the browser goes straight on.
 * The page lives in the public `(auth)` group so a visitor without an account can reach the password form.
 */
import type { AppGate } from "@yard/shared/contract";
import { withNext } from "#lib/format/nav.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { appsApi } from "./client.ts";
import { gateApi, type AppGateClient } from "./hosted-client.ts";

export type OpenAppPhase = "checking" | "password" | "opening" | "error";

export interface OpenAppDeps {
	gate?: AppGateClient;
	ticket?: (url: string) => Promise<{ redirect: string }>;
	/** Whether this browser has a session (reads it once). */
	signedIn?: () => Promise<boolean>;
	/** Leaves the page: to the app, or to sign in. */
	go?: (href: string) => void;
}

const sessionNow = async () => {
	await auth.ensureIfSeen();
	return auth.status === "authed";
};

export class OpenAppState {
	phase = $state<OpenAppPhase>("checking");
	error = $state<string | null>(null);
	title = $state<string | null>(null);
	access = $state<AppGate["access"] | null>(null);
	password = $state("");
	busy = $state(false);

	readonly #gate: AppGateClient;
	readonly #ticket: (url: string) => Promise<{ redirect: string }>;
	readonly #signedIn: () => Promise<boolean>;
	readonly #go: (href: string) => void;

	constructor(
		readonly url: string,
		deps: OpenAppDeps = {},
	) {
		this.#gate = deps.gate ?? gateApi;
		this.#ticket = deps.ticket ?? appsApi.ticket;
		this.#signedIn = deps.signedIn ?? sessionNow;
		this.#go = deps.go ?? ((href) => (location.href = href));
	}

	/** The address without its scheme, for the heading. */
	get host(): string {
		return this.url.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
	}

	async open(): Promise<void> {
		if (!/^https?:\/\//.test(this.url)) return this.#fail("This link has no app address.");
		let gate: AppGate;
		try {
			gate = await this.#gate.gate(this.url);
		} catch (err) {
			return this.#fail(this.#words(err));
		}
		this.title = gate.title || null;
		this.access = gate.access;
		if (gate.access === "link") return this.#leave(this.url);
		const signedIn = await this.#signedIn().catch(() => false);
		if (gate.access === "password") {
			// A member goes in on their session; a 403/404 (not of this org) asks for the password instead.
			if (signedIn && (await this.#tryTicket())) return;
			this.error = null;
			this.phase = "password";
			return;
		}
		if (!signedIn) return this.#leave(withNext("/signin", `/open-app?url=${encodeURIComponent(this.url)}`));
		if (!(await this.#tryTicket())) this.phase = "error";
	}

	setPassword(value: string): void {
		this.password = value;
		if (this.error) this.error = null;
	}

	async unlock(): Promise<void> {
		if (this.busy || !this.password) return;
		this.busy = true;
		this.error = null;
		try {
			const { redirect } = await this.#gate.unlock(this.url, this.password);
			this.#leave(redirect);
		} catch (err) {
			const e = err as { status?: number; code?: string };
			this.error = e.status === 403 ? "That password is not right." : e.status === 429 ? "Too many tries. Wait a few minutes and try again." : this.#words(err);
		} finally {
			this.busy = false;
		}
	}

	async #tryTicket(): Promise<boolean> {
		this.phase = "opening";
		try {
			const { redirect } = await this.#ticket(this.url);
			this.#leave(redirect);
			return true;
		} catch (err) {
			this.error = this.#words(err);
			return false;
		}
	}

	#leave(href: string): void {
		this.phase = "opening";
		this.#go(href);
	}

	#fail(text: string): void {
		this.error = text;
		this.phase = "error";
	}

	#words(err: unknown): string {
		const e = err as { status?: number; message?: string };
		if (e.status === 404 || e.status === 403) return "You do not have access to this app, or it does not exist.";
		if (e.status === 0) return "Cannot reach Yard. Check your connection and try again.";
		return e.message ?? "The app could not be opened.";
	}
}
