/**
 * The AI accounts page (`<base>/accounts`): the caller's agent accounts with what each has left, the chats waiting for
 * a limit with Resume now and Move to…, and signing in to another account (the same dialogs as Settings → Agents).
 * Usage comes from `/workspaces/{ws}/agent-usage`; it is read again when an account reports new limits
 * (`agent.limits`), is signed in or out (`agent.account`), and when the window comes back.
 */
import type { AgentUsageView } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";
import { AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { accountRows, highestPercent, tipOf, waitingRows, type WaitingAction, type WaitingRow } from "./accounts.ts";
import { usageBadge } from "./usage-badge.svelte.ts";

export interface AccountsOptions {
	workspaceId: string;
	/** `/:org/w/:workspace`, for the links to projects. */
	base: string;
	toast: (text: string, tone?: "error") => void;
}

export class AccountsState {
	readonly agents = new AgentAccountsState();
	usage = $state.raw<AgentUsageView | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** `<chatId>:<action id>` of the action running. */
	acting = $state<string | null>(null);
	/** The "Sign in to another account" menu is open. */
	addOpen = $state(false);
	/** Bumped every minute, so "in 2 h 14 min" moves. */
	now = $state(Date.now());

	readonly #options: AccountsOptions;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(options: AccountsOptions) {
		this.#options = options;
	}

	get rows() {
		return accountRows(this.agents.accounts, this.usage?.accounts ?? [], (p) => this.agents.agentName(p), this.now);
	}

	get waiting(): WaitingRow[] {
		return waitingRows(this.usage?.waiting ?? [], this.agents.accounts, (p) => this.agents.agentName(p), this.#options.base, this.now);
	}

	get tip() {
		return tipOf(this.rows, this.waiting, (p) => this.agents.agentName(p));
	}

	/** Agents that can be added: the catalog. */
	get catalog() {
		return this.agents.catalog;
	}

	async load(): Promise<void> {
		this.error = null;
		const [, usage] = await Promise.all([this.agents.load(), this.#readUsage()]);
		if (!this.agents.loaded || this.agents.error) this.error = this.agents.error;
		if (usage === false && !this.error) this.error = "Could not read how much your accounts have left.";
		this.loaded = true;
	}

	async #readUsage(): Promise<boolean> {
		try {
			const usage = await unwrap(api.GET("/v1/workspaces/{ws}/agent-usage", { params: { path: { ws: this.#options.workspaceId } } }));
			// The API types a mod's agent id as a plain string; the contract's is `mod:<mod>.<name>`.
			this.usage = usage as AgentUsageView;
			usageBadge.set(this.#options.workspaceId, highestPercent(usage.accounts));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}

	/** Starts following: events on the person's channel, the window's focus, and the minute clock. Returns the stop. */
	start(): () => void {
		void this.load();
		const userId = auth.user?.id;
		const reload = () => {
			if (this.#timer) return;
			this.#timer = setTimeout(() => {
				this.#timer = null;
				void this.#readUsage();
			}, 300);
		};
		hub.start();
		const off = userId ? hub.subscribe(`user:${userId}`, (event) => (event.name === "agent.limits" || event.name === "agent.account") && reload()) : () => {};
		const stopAccounts = this.agents.follow();
		const tick = setInterval(() => (this.now = Date.now()), 60_000);
		window.addEventListener("focus", reload);
		return () => {
			off();
			stopAccounts();
			clearInterval(tick);
			window.removeEventListener("focus", reload);
			if (this.#timer) clearTimeout(this.#timer);
			this.agents.dispose();
		};
	}

	/** Runs one action of a waiting chat: Resume now, or Move to another agent. */
	async act(row: WaitingRow, action: WaitingAction): Promise<void> {
		if (this.acting) return;
		this.acting = `${row.chatId}:${action.id}`;
		try {
			if (action.kind === "resume") {
				await unwrap(api.POST("/v1/chats/{id}/resume-usage", { params: { path: { id: row.chatId } } }));
				this.#options.toast(`${row.title} is back in the queue`);
			} else if (action.agentId) {
				await unwrap(api.POST("/v1/chats/{id}/held/choose", { params: { path: { id: row.chatId } }, body: { agentId: action.agentId } }));
				this.#options.toast(`${row.title}: ${action.label.replace(/^Move to /, "")} takes over`);
			}
			await this.#readUsage();
		} catch (err) {
			this.#options.toast(errorText(err), "error");
		} finally {
			this.acting = null;
		}
	}

	/** "Sign in to another account" picked an agent: its sign-in, or the key dialog. */
	add(provider: Parameters<AgentAccountsState["startAdd"]>[0]): void {
		this.addOpen = false;
		this.agents.startAdd(provider, this.#options.workspaceId);
	}

	signedIn = async (): Promise<void> => {
		const name = this.agents.loginAgentName;
		await this.agents.cancel();
		this.#options.toast(`Signed in to ${name}`);
		await this.#readUsage();
	};

	submitKey = async (): Promise<void> => {
		const account = await this.agents.submitKey();
		if (account) this.#options.toast(`${this.agents.agentName(account.provider)} now has an API key`);
		await this.#readUsage();
	};
}
