import { capabilitiesOf, isModProvider } from "@yard/shared/contract";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { sealForMe } from "#lib/vault.ts";
import type { components } from "@yard/shared/client";
import { auth } from "./auth.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { API_KEY_HINT } from "#lib/format/agent-accounts.ts";
import { loadAgentCatalog } from "./agent-defaults.ts";
;

export type AgentAccount = components["schemas"]["AgentAccount"];
export type AgentLoginState = components["schemas"]["AgentLoginState"];
export type AgentProvider = AgentAccount["provider"];

/** One entry of `GET /v1/agent/catalog`. */
export interface CatalogAgent {
	provider: AgentProvider | `mod:${string}.${string}`;
	name: string;
	/** `code`: open a URL, paste the code back. `device`: type a shown code on the provider's page. `none`: no sign-in. */
	login: "code" | "device" | "none";
	/** The mod that adds it: it needs no account, its key is the mod's secret. */
	mod?: string;
	models: { id: string; name: string }[];
	/** What a turn runs with when no model is picked. */
	defaultModel: string;
	efforts: string[];
}

/**
 * What kind of key each agent takes, in one line. An agent without an entry
 * (the scripted test agent) cannot run on a key and is only ever signed in.
 */
/**
 * An agent's models as the model picker lists them. With no default model of its own (Codex), "Default" comes first:
 * no model is passed, and the CLI runs the default of the account's plan.
 */
export function pickerModels(agent: Pick<CatalogAgent, "models" | "defaultModel">): { id: string; label: string; hint?: string }[] {
	const models = agent.models.map((m) => ({ id: m.id, label: m.name, hint: m.id === agent.defaultModel ? "Default" : undefined }));
	return agent.defaultModel ? models : [{ id: "", label: "Default", hint: "Your plan's default" }, ...models];
}

/** Why a typed key cannot be one, or null. The API checks the same; the key itself is never part of the message. */
export function apiKeyProblem(key: string): string | null {
	if (!key) return "Paste the key first.";
	if (/\s/.test(key)) return "A key has no spaces or line breaks. Paste it again.";
	if (key.length < 16) return "That is too short to be a key.";
	if (key.length > 400) return "That is too long to be a key.";
	return null;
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
	/** In a workspace, the catalog also has the agents its mods add. */
	constructor(private readonly workspaceId?: string) {}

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
	/** The sign-in's CLI is shown as a terminal, for the person to drive by hand. Closes with the sign-in. */
	terminalOpen = $state(false);
	/**
	 * The "add an agent" dialog: which agent, and (when a key is being replaced) the account whose key goes.
	 * Null while it is closed.
	 */
	adding = $state<{ provider: AgentProvider; replace: AgentAccount | null; workspaceId?: string } | null>(null);
	/**
	 * The key typed into that dialog. It lives here only until it is sent: it is never stored, logged or shown
	 * again, and the API never returns it.
	 */
	apiKey = $state("");
	/** Why the key was not taken. Shown under the field. */
	keyError = $state<string | null>(null);
	loading = $state(false);
	/** True once the first `load()` has finished. */
	loaded = $state(false);
	busy = $state(false);
	error = $state<string | null>(null);

	#off: (() => void) | null = null;
	#poll: ReturnType<typeof setInterval> | null = null;
	#staleTimer: ReturnType<typeof setTimeout> | null = null;
	/** The workspace the sign-in in progress was started from, if any: a restart prefers its runner too. */
	#loginWorkspace: string | undefined;
	/** Bumped whenever `login` changes, so a slow poll cannot overwrite newer state. */
	#seq = 0;

	/** The account being signed in. */
	get loginAccount(): AgentAccount | null {
		const id = this.login?.accountId;
		return (id && this.accounts.find((a) => a.id === id)) || null;
	}

	/**
	 * Whether the sign-in in progress can be opened as a terminal: the CLIs that sign in on one (Claude Code, Codex, and
	 * the scripted test agent, which stands in for Claude Code), while the attempt runs.
	 */
	get canOpenTerminal(): boolean {
		const provider = this.loginAccount?.provider;
		const phase = this.login?.phase;
		return !!phase && phase !== "none" && !FINAL.includes(phase) && capabilitiesOf(provider).terminal;
	}

	setTerminalOpen(open: boolean): void {
		this.terminalOpen = open && this.canOpenTerminal;
	}

	/**
	 * The running sign-in's terminal id, for `Terminal` (asked again on every reconnect). Typing in it hands the CLI to
	 * the person: the runner stops answering it for them.
	 */
	loginTerminal = async (): Promise<string> => {
		const id = this.login?.accountId;
		if (!id) throw new Error("No sign-in is running.");
		return (await unwrap(api.POST("/v1/agent-accounts/{id}/login/terminal", { params: { path: { id } } }))).terminalId;
	};

	/** Display name of the agent being signed in. */
	get loginAgentName(): string {
		const account = this.loginAccount;
		return (account && this.agentName(account.provider)) || "the agent";
	}

	/** The agents of the catalog one signs in to: Yard's own (a mod's agent has no account). */
	get accountAgents(): (CatalogAgent & { provider: AgentProvider })[] {
		return this.catalog.filter((agent): agent is CatalogAgent & { provider: AgentProvider } => !agent.mod && !isModProvider(agent.provider));
	}

	agentName(provider: string): string {
		return this.catalog.find((a) => a.provider === provider)?.name ?? provider;
	}

	/**
	 * The account turns run with for this agent, if one is signed in. In `workspaceId`: the account pinned there (only
	 * while it is signed in: turns never fall back from it), else the one in use among the unpinned ones.
	 */
	activeFor(provider: string, workspaceId?: string): AgentAccount | null {
		const pinned = workspaceId ? this.pinnedIn(provider, workspaceId) : null;
		if (pinned) return pinned.status === "active" ? pinned : null;
		const signedIn = this.accounts.filter((a) => a.provider === provider && a.status === "active" && a.workspaces.length === 0);
		return signedIn.find((a) => a.isActive) ?? signedIn[0] ?? null;
	}

	/** This person's account of `provider` pinned to the workspace, if any. */
	pinnedIn(provider: string, workspaceId: string): AgentAccount | null {
		return this.accounts.find((a) => a.provider === provider && a.workspaces.some((w) => w.id === workspaceId)) ?? null;
	}

	async load(): Promise<boolean> {
		this.loading = true;
		this.error = null;
		try {
			const [catalog, accounts] = await Promise.all([loadAgentCatalog(this.workspaceId), unwrap(api.GET("/v1/agent-accounts"))]);
			// The API types `provider` as a plain string here; the values are the same enum accounts use.
			this.catalog = catalog;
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

	/**
	 * Creates an account for `provider` (or reuses one that was never signed in) and starts its sign-in. With
	 * `reuseSignedOut`, an account of that agent that is signed out (the one in use first) is signed in again instead.
	 */
	async add(provider: AgentProvider, options: { reuseSignedOut?: boolean; workspaceId?: string } = {}): Promise<boolean> {
		if (this.busy) return false;
		const signedOut = options.reuseSignedOut ? this.accounts.filter((a) => a.provider === provider && a.status === "expired" && a.auth === "login").sort((a, b) => Number(b.isActive) - Number(a.isActive))[0] : undefined;
		let account = signedOut ?? this.accounts.find((a) => a.provider === provider && a.status === "pending");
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
		return this.signIn(account.id, undefined, options.workspaceId);
	}

	/**
	 * "Add agent" picked this agent: asks how (sign in, or a key). An agent that takes no key goes straight to its
	 * sign-in. From a workspace (`workspaceId`), a sign-in prefers that workspace's runner.
	 */
	startAdd(provider: AgentProvider, workspaceId?: string): void {
		if (this.busy) return;
		if (!API_KEY_HINT[provider]) return void this.add(provider, { workspaceId });
		this.#resetKey();
		this.adding = { provider, replace: null, workspaceId };
	}

	/** "Replace key" on an account that runs on a key: asks for the new one. */
	startReplace(account: AgentAccount): void {
		if (this.busy || account.auth !== "api_key") return;
		this.#resetKey();
		this.adding = { provider: account.provider, replace: account };
	}

	/** Closes the dialog and forgets whatever was typed. */
	cancelAdd(): void {
		this.adding = null;
		this.#resetKey();
	}

	/** "Sign in with …" in the dialog: the ordinary sign-in. */
	async signInInstead(): Promise<boolean> {
		const provider = this.adding?.provider;
		const workspaceId = this.adding?.workspaceId;
		if (!provider || this.busy) return false;
		this.cancelAdd();
		return this.add(provider, { workspaceId });
	}

	setApiKey(value: string): void {
		this.apiKey = value;
		this.keyError = null;
	}

	/**
	 * Sends the typed key: a new account that is active at once (there is no sign-in), or, when replacing, a new
	 * account in place of the old one. The field is emptied as soon as the key has left, whatever the answer.
	 * Resolves to the account, or null with the reason in `keyError`.
	 */
	async submitKey(): Promise<AgentAccount | null> {
		const adding = this.adding;
		if (!adding || this.busy) return null;
		const key = this.apiKey.trim();
		this.keyError = apiKeyProblem(key);
		if (this.keyError) return null;
		this.busy = true;
		this.error = null;
		const { provider, replace } = adding;
		let account: AgentAccount;
		try {
			// The new key first: a key the API refuses must not cost the one that works. It leaves this browser sealed
			// for the vaults of the person's organizations (decision 22): only their runners can open it.
			const sealedApiKey = await sealForMe(key);
			account = await unwrap(api.POST("/v1/agent-accounts", { body: { provider, sealedApiKey, ...(replace ? { label: replace.label } : {}) } }));
			this.accounts = [...this.accounts, account];
		} catch (err) {
			this.keyError = errorText(err);
			return null;
		} finally {
			this.apiKey = "";
			this.busy = false;
		}
		if (replace) {
			this.busy = true;
			try {
				await unwrap(api.DELETE("/v1/agent-accounts/{id}", { params: { path: { id: replace.id } } }));
				await this.#reloadAccounts();
				// The old key was the one in use: the new one takes its place, not whichever account came next.
				const current = this.accounts.find((a) => a.id === account.id);
				if (replace.isActive && current && !current.isActive) await this.setActive(account.id);
			} catch (err) {
				this.keyError = `The new key was added, but the old one could not be removed. ${errorText(err)}`;
				await this.#reloadAccounts().catch(() => {});
				return null;
			} finally {
				this.busy = false;
			}
		}
		this.adding = null;
		return this.accounts.find((a) => a.id === account.id) ?? account;
	}

	#resetKey(): void {
		this.apiKey = "";
		this.keyError = null;
	}

	/**
	 * Starts (or restarts) the sign-in of an account, on `runnerId` or the one the API picks: the runner of
	 * `workspaceId` (the workspace it was started from) when that one is online. A restart of the same account keeps
	 * the workspace of the first attempt. A failure to start shows in `login` as an error state.
	 */
	async signIn(id: string, runnerId?: string, workspaceId?: string): Promise<boolean> {
		if (this.busy) return false;
		if (workspaceId !== undefined || this.login?.accountId !== id) this.#loginWorkspace = workspaceId;
		const from = this.#loginWorkspace;
		this.busy = true;
		this.error = null;
		this.needsRunner = false;
		this.code = "";
		// A new attempt is a new CLI: its terminal is opened again when wanted.
		this.terminalOpen = false;
		// The runners of an earlier attempt stay, so a failed start can still be tried on another one.
		const runners = this.login?.accountId === id ? this.login.runners : undefined;
		this.#setLogin({ accountId: id, phase: "starting", url: null, userCode: null, error: null, runners });
		// Listen before asking, so no event is missed. The poll stays quiet while `busy`.
		this.#watch();
		try {
			this.#apply(await unwrap(api.POST("/v1/agent-accounts/{id}/login", { params: { path: { id } }, body: { ...(runnerId ? { runnerId } : {}), ...(from ? { workspaceId: from } : {}) } })));
			return true;
		} catch (err) {
			this.#unwatch();
			this.needsRunner = err instanceof ApiRequestError && err.code === "no_runner_online";
			this.error = errorText(err);
			this.#setLogin({ accountId: id, phase: "error", url: null, userCode: null, error: this.error, runners });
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
		this.terminalOpen = false;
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

	/** Gives an account another name. */
	async rename(id: string, label: string): Promise<boolean> {
		this.error = null;
		this.busy = true;
		try {
			const account = await unwrap(api.PATCH("/v1/agent-accounts/{id}", { params: { path: { id } }, body: { label } }));
			this.accounts = this.accounts.map((a) => (a.id === id ? account : a));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Pins an account to a workspace: it runs only there (and any others it is pinned to), in place of the default. */
	async pin(id: string, workspaceId: string): Promise<boolean> {
		this.error = null;
		try {
			await unwrap(api.PUT("/v1/agent-accounts/{id}/workspaces/{ws}", { params: { path: { id, ws: workspaceId } } }));
			// Pinning the account in use hands "active" to another one: read the list again.
			await this.#reloadAccounts();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	/** Unpins it: with no pins left it runs everywhere again. */
	async unpin(id: string, workspaceId: string): Promise<boolean> {
		this.error = null;
		try {
			await unwrap(api.DELETE("/v1/agent-accounts/{id}/workspaces/{ws}", { params: { path: { id, ws: workspaceId } } }));
			await this.#reloadAccounts();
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

	/**
	 * Keeps `accounts` current while a view shows what they say (a chat's "needs signing in again" notice): read again
	 * when an account is signed out or in (`agent.account`, also from settings in another tab) and when the window
	 * comes back. Returns the function that stops it.
	 */
	follow(): () => void {
		const userId = auth.user?.id;
		let timer: ReturnType<typeof setTimeout> | null = null;
		const reload = () => {
			if (timer) return;
			timer = setTimeout(() => {
				timer = null;
				void this.#reloadAccounts().catch(() => {});
			}, 150);
		};
		hub.start();
		const off = userId ? hub.subscribe(`user:${userId}`, (event) => event.name === "agent.account" && reload()) : () => {};
		window.addEventListener("focus", reload);
		return () => {
			off();
			window.removeEventListener("focus", reload);
			if (timer) clearTimeout(timer);
		};
	}

	/** Stops listening and polling. Call when the view goes away; an unfinished sign-in is abandoned. */
	dispose(): void {
		this.cancelAdd();
		void this.cancel();
	}

	async #reloadAccounts(): Promise<void> {
		this.accounts = (await unwrap(api.GET("/v1/agent-accounts"))).accounts;
	}

	#setLogin(state: AgentLoginState): void {
		this.#seq++;
		const changed = this.login?.phase !== state.phase;
		// The terminal belongs to one attempt: it goes when that attempt ends or another account's starts.
		if (FINAL.includes(state.phase) || this.login?.accountId !== state.accountId) this.terminalOpen = false;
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
