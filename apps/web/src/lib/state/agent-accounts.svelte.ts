import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import type { components } from "@horus/shared/client";
import { auth } from "./auth.svelte.ts";
import { errorText } from "./nav.ts";

export type AgentAccount = components["schemas"]["AgentAccount"];
export type AgentLoginState = components["schemas"]["AgentLoginState"];
export type AgentProvider = AgentAccount["provider"];

/** One entry of `GET /v1/agent/catalog`. */
export interface CatalogAgent {
	provider: AgentProvider;
	name: string;
	/** `code`: open a URL, paste the code back. `device`: type a shown code on the provider's page. */
	login: "code" | "device";
	models: { id: string; name: string }[];
	efforts: string[];
}

const POLL_MS = 2000;
/** A code that is still "verifying" after this long was probably wrong. */
const STALE_MS = 20_000;
const FINAL: AgentLoginState["phase"][] = ["authorized", "error", "expired"];

/**
 * The caller's agent accounts and the sign-in in progress, if any. A sign-in
 * runs the agent's own login on a runner: its states arrive as `agent.login`
 * events on the user's channel, with a 2 s poll as the fallback. Methods
 * report success as a boolean and leave the reason in `error`.
 */
export class AgentAccountsState {
	catalog = $state<CatalogAgent[]>([]);
	accounts = $state<AgentAccount[]>([]);
	/** The sign-in in progress (its `accountId` says which account), or null. */
	login = $state<AgentLoginState | null>(null);
	/** The code typed into the sign-in panel. */
	code = $state("");
	/** The code was submitted a while ago and nothing changed: offer to paste it again. */
	stale = $state(false);
	/** The sign-in could not start because no runner is online. */
	needsRunner = $state(false);
	loading = $state(false);
	/** True once the first `load()` has finished. */
	loaded = $state(false);
	busy = $state(false);
	error = $state<string | null>(null);

	#off: (() => void) | null = null;
	#poll: ReturnType<typeof setInterval> | null = null;
	#staleTimer: ReturnType<typeof setTimeout> | null = null;
	/** Bumped whenever `login` changes, so a slow poll cannot overwrite newer state. */
	#seq = 0;

	/** The account being signed in. */
	get loginAccount(): AgentAccount | null {
		const id = this.login?.accountId;
		return (id && this.accounts.find((a) => a.id === id)) || null;
	}

	/** Display name of the agent being signed in. */
	get loginAgentName(): string {
		const account = this.loginAccount;
		return (account && this.agentName(account.provider)) || "the agent";
	}

	agentName(provider: string): string {
		return this.catalog.find((a) => a.provider === provider)?.name ?? provider;
	}

	/** The account turns run with for this agent, if one is signed in. */
	activeFor(provider: string): AgentAccount | null {
		const signedIn = this.accounts.filter((a) => a.provider === provider && a.status === "active");
		return signedIn.find((a) => a.isActive) ?? signedIn[0] ?? null;
	}

	async load(): Promise<boolean> {
		this.loading = true;
		this.error = null;
		try {
			const [catalog, accounts] = await Promise.all([unwrap(api.GET("/v1/agent/catalog")), unwrap(api.GET("/v1/agent-accounts"))]);
			// The API types `provider` as a plain string here; the values are the same enum accounts use.
			this.catalog = catalog.agents as CatalogAgent[];
			this.accounts = accounts.accounts;
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.loading = false;
			this.loaded = true;
		}
	}

	/** Creates an account for `provider` (or reuses one that was never signed in) and starts its sign-in. */
	async add(provider: AgentProvider): Promise<boolean> {
		if (this.busy) return false;
		let account = this.accounts.find((a) => a.provider === provider && a.status === "pending");
		if (!account) {
			this.busy = true;
			this.error = null;
			try {
				account = await unwrap(api.POST("/v1/agent-accounts", { body: { provider } }));
				this.accounts = [...this.accounts, account];
			} catch (err) {
				this.error = errorText(err);
				return false;
			} finally {
				this.busy = false;
			}
		}
		return this.signIn(account.id);
	}

	/** Starts (or restarts) the sign-in of an account. A failure to start shows in `login` as an error state. */
	async signIn(id: string): Promise<boolean> {
		if (this.busy) return false;
		this.busy = true;
		this.error = null;
		this.needsRunner = false;
		this.code = "";
		this.#setLogin({ accountId: id, phase: "starting", url: null, userCode: null, error: null });
		// Listen before asking, so no event is missed. The poll stays quiet while `busy`.
		this.#watch();
		try {
			this.#apply(await unwrap(api.POST("/v1/agent-accounts/{id}/login", { params: { path: { id } }, body: {} })));
			return true;
		} catch (err) {
			this.#unwatch();
			this.needsRunner = err instanceof ApiRequestError && err.code === "no_runner_online";
			this.error = errorText(err);
			this.#setLogin({ accountId: id, phase: "error", url: null, userCode: null, error: this.error });
			return false;
		} finally {
			this.busy = false;
		}
	}

	setCode(value: string): void {
		this.code = value;
	}

	/** Sends the code the provider showed. A wrong code leaves the sign-in "verifying"; another one can be sent. */
	async submitCode(code: string = this.code): Promise<boolean> {
		const id = this.login?.accountId;
		const value = code.trim();
		if (!id || !value || this.busy) return false;
		this.busy = true;
		this.error = null;
		try {
			this.#apply(await unwrap(api.POST("/v1/agent-accounts/{id}/login/code", { params: { path: { id } }, body: { code: value } })));
			// A second code restarts the wait even though the phase did not change.
			this.#armStale();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Abandons the sign-in (the dialog closed). Safe to call when none is in progress. */
	async cancel(): Promise<boolean> {
		const login = this.login;
		this.#unwatch();
		this.#seq++;
		this.login = null;
		this.code = "";
		this.needsRunner = false;
		if (!login || FINAL.includes(login.phase)) return true;
		try {
			await unwrap(api.POST("/v1/agent-accounts/{id}/login/cancel", { params: { path: { id: login.accountId } } }));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	/** Uses this account for its agent's turns. */
	async setActive(id: string): Promise<boolean> {
		this.error = null;
		try {
			const account = await unwrap(api.PUT("/v1/agent-accounts/{id}/active", { params: { path: { id } } }));
			// One active account per agent.
			this.accounts = this.accounts.map((a) => (a.id === id ? account : a.provider === account.provider ? { ...a, isActive: false } : a));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	async remove(id: string): Promise<boolean> {
		this.error = null;
		try {
			if (this.login?.accountId === id) await this.cancel();
			await unwrap(api.DELETE("/v1/agent-accounts/{id}", { params: { path: { id } } }));
			// Removing the active account may hand "active" to another one: read the list again.
			await this.#reloadAccounts();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	/** Stops listening and polling. Call when the view goes away; an unfinished sign-in is abandoned. */
	dispose(): void {
		void this.cancel();
	}

	async #reloadAccounts(): Promise<void> {
		this.accounts = (await unwrap(api.GET("/v1/agent-accounts"))).accounts;
	}

	#setLogin(state: AgentLoginState): void {
		this.#seq++;
		const changed = this.login?.phase !== state.phase;
		this.login = state;
		if (!changed) return;
		if (state.phase === "verifying") this.#armStale();
		else this.#clearStale();
	}

	/** Takes a state from the API, an event or a poll. */
	#apply(state: AgentLoginState): void {
		const current = this.login;
		if (!current || state.accountId !== current.accountId || FINAL.includes(current.phase)) return;
		if (state.phase === "none") {
			// The session is gone on the server (cancelled elsewhere, or the API restarted).
			this.#unwatch();
			this.#setLogin({ ...current, phase: "expired", error: "The sign-in ended before it finished. Start again." });
			return;
		}
		this.#setLogin(state);
		if (!FINAL.includes(state.phase)) return;
		this.#unwatch();
		if (state.phase === "authorized") {
			this.code = "";
			void this.#reloadAccounts().catch((err) => (this.error = errorText(err)));
		}
	}

	#armStale(): void {
		this.#clearStale();
		this.#staleTimer = setTimeout(() => (this.stale = true), STALE_MS);
	}

	#clearStale(): void {
		if (this.#staleTimer) clearTimeout(this.#staleTimer);
		this.#staleTimer = null;
		this.stale = false;
	}

	/** Events are the primary signal; the poll covers a dropped socket. */
	#watch(): void {
		if (!this.#off) {
			const userId = auth.user?.id;
			if (userId) {
				hub.start();
				this.#off = hub.subscribe(`user:${userId}`, (event) => {
					if (event.name === "agent.login") this.#apply(event.payload as AgentLoginState);
				});
			}
		}
		this.#poll ??= setInterval(() => void this.#pollOnce(), POLL_MS);
	}

	#unwatch(): void {
		this.#off?.();
		this.#off = null;
		if (this.#poll) clearInterval(this.#poll);
		this.#poll = null;
		this.#clearStale();
	}

	async #pollOnce(): Promise<void> {
		const id = this.login?.accountId;
		if (!id || this.busy) return;
		const seq = this.#seq;
		try {
			const state = await unwrap(api.GET("/v1/agent-accounts/{id}/login", { params: { path: { id } } }));
			// Something newer arrived while this request was out.
			if (seq === this.#seq && !this.busy) this.#apply(state);
		} catch {
			// The next tick tries again; events may still arrive.
		}
	}
}
