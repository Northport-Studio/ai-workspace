import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { sealForMe } from "#lib/vault.ts";
import { BASE_URL_PROVIDERS, baseUrlProblem } from "@yard/shared/agent-endpoint";
import type { components } from "@yard/shared/client";
import { auth } from "./auth.svelte.ts";
import { errorText } from "./nav.ts";

export type AgentAccount = components["schemas"]["AgentAccount"];
export type AgentLoginState = components["schemas"]["AgentLoginState"];
export type AgentProvider = AgentAccount["provider"];

/** One entry of `GET /v1/agent/catalog`. */
export interface CatalogAgent {
	provider: AgentProvider;
	name: string;
	/**
	 * `code`: open a URL, paste the code back. `device`: type a shown code on the provider's page. `key`: there is no
	 * sign-in; the agent runs on an API key only.
	 */
	login: "code" | "device" | "key";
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

export const API_KEY_HINT: Partial<Record<AgentProvider, string>> = {
	claude: "An Anthropic API key (sk-ant-…). Usage is billed to that key's account.",
	codex: "An OpenAI API key.",
	cursor: "A Cursor API key.",
	qwen: "A DashScope (Alibaba Cloud Model Studio) API key, or the key of any OpenAI-compatible provider.",
	opencode: "An OpenAI API key, or the key of any OpenAI-compatible provider.",
};

export { baseUrlProblem };

/**
 * What kind of endpoint an account of this agent can point at. Claude Code speaks Anthropic's API, so its endpoint
 * must be Anthropic-compatible; the others speak OpenAI's.
 */
export const BASE_URL_HINT: Partial<Record<AgentProvider, string>> = {
	claude: "An Anthropic-compatible endpoint only, such as https://api.deepseek.com/anthropic.",
	codex: "An OpenAI-compatible endpoint, such as https://api.deepseek.com/v1 or http://ollama:11434/v1.",
	qwen: "An OpenAI-compatible endpoint, such as https://api.deepseek.com/v1 or http://ollama:11434/v1.",
	opencode: "An OpenAI-compatible endpoint, such as https://api.deepseek.com/v1 or http://ollama:11434/v1.",
};

/** An API-key account of this agent may name its own endpoint and model (not Cursor, whose CLI talks only to Cursor). */
export function takesEndpoint(provider: string): boolean {
	return BASE_URL_PROVIDERS.includes(provider);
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
	/** The endpoint and model typed into the add dialog (or the edit dialog); empty: the provider's own. */
	baseUrl = $state("");
	model = $state("");
	/** Why the endpoint was not taken. Shown under its field. */
	baseUrlError = $state<string | null>(null);
	/** The account whose label, endpoint and model are being edited, with the label typed so far. Null while closed. */
	editing = $state<{ account: AgentAccount; label: string; error: string | null } | null>(null);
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

	/** Display name of the agent being signed in. */
	get loginAgentName(): string {
		const account = this.loginAccount;
		return (account && this.agentName(account.provider)) || "the agent";
	}

	/** The agent runs on an API key only: adding it asks for the key, with no sign-in beside it. */
	keyOnly(provider: string): boolean {
		return this.catalog.find((a) => a.provider === provider)?.login === "key";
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

	/**
	 * Creates an account for `provider` (or reuses one that was never signed in) and starts its sign-in; an agent that
	 * runs on a key only opens the add dialog instead. With
	 * `reuseSignedOut`, an account of that agent that is signed out (the one in use first) is signed in again instead.
	 */
	async add(provider: AgentProvider, options: { reuseSignedOut?: boolean; workspaceId?: string } = {}): Promise<boolean> {
		if (this.busy) return false;
		// Nothing to sign in to: ask for the key.
		if (this.keyOnly(provider)) {
			this.startAdd(provider, options.workspaceId);
			return true;
		}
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

	/** "Replace key" on an account that runs on a key: asks for the new one. Its endpoint and model carry over. */
	startReplace(account: AgentAccount): void {
		if (this.busy || account.auth !== "api_key") return;
		this.#resetKey();
		this.baseUrl = account.baseUrl ?? "";
		this.model = account.model ?? "";
		this.adding = { provider: account.provider, replace: account };
	}

	setBaseUrl(value: string): void {
		this.baseUrl = value;
		this.baseUrlError = null;
	}

	setModel(value: string): void {
		this.model = value;
	}

	/** "Edit" on an account: its label, and for an API-key account its endpoint and model, prefilled. */
	startEdit(account: AgentAccount): void {
		if (this.busy) return;
		this.baseUrl = account.baseUrl ?? "";
		this.model = account.model ?? "";
		this.baseUrlError = null;
		this.editing = { account, label: account.label, error: null };
	}

	setLabel(value: string): void {
		if (this.editing) this.editing = { ...this.editing, label: value, error: null };
	}

	cancelEdit(): void {
		this.editing = null;
		this.baseUrl = "";
		this.model = "";
		this.baseUrlError = null;
	}

	/** Saves the edit through `PATCH`; the key is never part of it. Resolves to the account, or null with the reason shown. */
	async saveEdit(): Promise<AgentAccount | null> {
		const editing = this.editing;
		if (!editing || this.busy) return null;
		const { account } = editing;
		const label = editing.label.trim();
		if (!label) {
			this.editing = { ...editing, error: "Give the account a name." };
			return null;
		}
		const endpoint = account.auth === "api_key" && takesEndpoint(account.provider);
		const baseUrl = this.baseUrl.trim();
		const model = this.model.trim();
		if (endpoint) {
			this.baseUrlError = baseUrlProblem(baseUrl);
			if (this.baseUrlError) return null;
		}
		this.busy = true;
		try {
			const body = { label, ...(endpoint ? { baseUrl: baseUrl || null, model: model || null } : {}) };
			const saved = await unwrap(api.PATCH("/v1/agent-accounts/{id}", { params: { path: { id: account.id } }, body }));
			this.accounts = this.accounts.map((a) => (a.id === saved.id ? saved : a));
			this.cancelEdit();
			return saved;
		} catch (err) {
			if (this.editing) this.editing = { ...this.editing, error: errorText(err) };
			return null;
		} finally {
			this.busy = false;
		}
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
		if (!provider || this.busy || this.keyOnly(provider)) return false;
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
		const baseUrl = takesEndpoint(adding.provider) ? this.baseUrl.trim() : "";
		const model = takesEndpoint(adding.provider) ? this.model.trim() : "";
		this.baseUrlError = baseUrlProblem(baseUrl);
		if (this.baseUrlError) return null;
		this.busy = true;
		this.error = null;
		const { provider, replace } = adding;
		let account: AgentAccount;
		try {
			// The new key first: a key the API refuses must not cost the one that works. It leaves this browser sealed
			// for the vaults of the person's organizations (decision 22): only their runners can open it.
			const sealedApiKey = await sealForMe(key);
			account = await unwrap(api.POST("/v1/agent-accounts", { body: { provider, sealedApiKey, ...(replace ? { label: replace.label } : {}), ...(baseUrl ? { baseUrl } : {}), ...(model ? { model } : {}) } }));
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
		this.baseUrl = "";
		this.model = "";
		this.baseUrlError = null;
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
