import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

type HandoffStart = components["schemas"]["HandoffStart"];
type HandoffRedeem = components["schemas"]["HandoffRedeem"];
type HandoffRequest = components["schemas"]["HandoffRequest"];

export interface HandoffApi {
	start(): Promise<HandoffStart>;
	redeem(secret: string): Promise<HandoffRedeem>;
}

const liveApi: HandoffApi = {
	start: () => unwrap(api.POST("/v1/auth/handoff/start")),
	redeem: (secret) => unwrap(api.POST("/v1/auth/handoff", { body: { secret } })),
};

/**
 * Yard for desktop's window signs in through the system browser (decision 029, phase 5): for passkeys, which not every
 * window engine offers, and for a GitHub sign-in that needs the browser's own session. The window starts a hand-off and
 * opens its page in the browser (`window.open` from the window always lands there); it then asks every few seconds
 * whether the browser confirmed. The secret it asks with stays in this object: it is never in a URL or on screen.
 */
export class BrowserSignIn {
	code = $state<string | null>(null);
	status = $state<"idle" | "starting" | "waiting" | "done" | "denied" | "expired">("idle");
	error = $state<string | null>(null);
	#secret: string | null = null;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly onSignedIn: () => Promise<void> | void,
		private readonly calls: HandoffApi = liveApi,
		private readonly open: (url: string) => void = (url) => void window.open(url, "_blank"),
	) {}

	async start(): Promise<void> {
		if (this.status === "starting" || this.status === "waiting") return;
		this.stop();
		this.status = "starting";
		this.error = null;
		try {
			const h = await this.calls.start();
			this.#secret = h.secret;
			this.code = h.code;
			this.status = "waiting";
			this.open(h.verifyUrl);
			this.#schedule(h.interval * 1000);
		} catch (err) {
			this.status = "idle";
			this.error = errorText(err);
		}
	}

	/** One check; exported for tests, otherwise driven by the timer. */
	async check(): Promise<void> {
		const secret = this.#secret;
		if (!secret || this.status !== "waiting") return;
		let next = 2000;
		try {
			const r = await this.calls.redeem(secret);
			if (this.#secret !== secret) return;
			if (r.status === "approved") {
				this.#finish("done");
				await this.onSignedIn();
				return;
			}
			if (r.status !== "pending") return this.#finish(r.status);
		} catch {
			// The network dropped for a moment: ask again a little later.
			next = 5000;
		}
		this.#schedule(next);
	}

	/** The person cancelled, or the page went away. */
	stop(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#secret = null;
		if (this.status === "waiting" || this.status === "starting") this.status = "idle";
		this.code = null;
	}

	#schedule(ms: number) {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.check(), ms);
	}

	#finish(status: "done" | "denied" | "expired") {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#secret = null;
		this.status = status;
	}
}

/** `/desktop/signin?code=…` in the browser: the person, signed in here, confirms (or refuses) the window's sign-in. */
export class HandoffConfirmState {
	request = $state.raw<HandoffRequest | null>(null);
	loaded = $state(false);
	busy = $state<"approve" | "deny" | null>(null);
	error = $state<string | null>(null);

	constructor(private readonly code: string) {}

	async load(): Promise<void> {
		if (!this.code.trim()) {
			this.loaded = true;
			this.error = "This link has no code. Start again from Yard for desktop.";
			return;
		}
		try {
			this.request = await unwrap(api.GET("/v1/auth/handoff/{code}", { params: { path: { code: this.code } } }));
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	async answer(action: "approve" | "deny"): Promise<void> {
		if (this.busy || !this.request) return;
		this.busy = action;
		this.error = null;
		try {
			if (action === "approve") await unwrap(api.POST("/v1/auth/handoff/{code}/approve", { params: { path: { code: this.code } } }));
			else await unwrap(api.POST("/v1/auth/handoff/{code}/deny", { params: { path: { code: this.code } } }));
			this.request = { ...this.request, status: action === "approve" ? "approved" : "denied" };
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}
}
