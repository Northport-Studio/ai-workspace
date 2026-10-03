import type { SelectOption } from "@yard/shared/ui";
import { WorkspaceStorageState } from "#lib/state/buckets.svelte.ts";
import { AgentAccountsState, type CatalogAgent } from "#lib/state/agent-accounts.svelte.ts";
import { effortOptions, loadAgentCatalog, modelOptions, modelValue, pickModel, type AgentDefaults } from "#lib/state/agent-defaults.ts";
import { errorText } from "#lib/state/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { WorkspaceDto, WorkspacePatch, WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/**
 * What the General and Runner tabs edit before "Save": the name, the default model, and the two switches.
 * One draft for the dialog, so a change made on one tab is still there after looking at another.
 */
export class SettingsForm {
	name = $state("");
	deleteWorktrees = $state(false);
	useGpu = $state(false);
	/** Where every commit of this workspace's history is pushed: an https git remote, or empty for none. */
	historyRemote = $state("");
	/** The field was left (or Save pressed): from then on what is wrong with it is said under it. */
	historyRemoteTouched = $state(false);
	/** The agent that project agents and chats start with when a person has not picked one. */
	agentDefaults = $state.raw<AgentDefaults>({ defaultAgent: null, defaultModel: null, defaultEffort: null });
	catalog = $state.raw<CatalogAgent[]>([]);
	saving = $state(false);
	error = $state<string | null>(null);
	/** "Archive" was pressed: the confirm is open. */
	confirmingArchive = $state(false);
	archiving = $state(false);
	/** Which bucket the files are in, and moving them (org admins). */
	readonly storage: WorkspaceStorageState;
	/** The person's own agent accounts, for "Your account here". Pinning applies at once: it is not part of Save. */
	readonly accounts = new AgentAccountsState();
	pinning = $state(false);

	constructor(private readonly session: WorkspaceSession) {
		this.storage = new WorkspaceStorageState(() => session.workspace?.id ?? null);
		void this.storage.load();
		const workspace = session.workspace!;
		this.name = workspace.name;
		this.deleteWorktrees = workspace.deleteWorktreesWhenDone;
		this.useGpu = workspace.useGpu;
		this.historyRemote = workspace.historyRemote ?? "";
		this.agentDefaults = { defaultAgent: workspace.defaultAgent, defaultModel: workspace.defaultModel, defaultEffort: workspace.defaultEffort };
		void this.accounts.load();
		void loadAgentCatalog().then(
			(agents) => (this.catalog = agents),
			() => {},
		);
	}

	get modelChoices() {
		return modelOptions(this.catalog, "No default · each person picks", this.agentDefaults);
	}

	get effortChoices() {
		return effortOptions(this.catalog, this.agentDefaults.defaultAgent);
	}

	get modelValue(): string {
		return modelValue(this.agentDefaults);
	}

	pickModel(value: string): void {
		this.agentDefaults = pickModel(this.catalog, value, this.agentDefaults.defaultEffort);
	}

	pickEffort(value: string): void {
		this.agentDefaults = { ...this.agentDefaults, defaultEffort: value || null };
	}

	/** Agents the person has an account of, so there is something to pin. */
	get pinnableAgents(): CatalogAgent[] {
		return this.accounts.catalog.filter((agent) => this.accounts.accounts.some((a) => a.provider === agent.provider && a.status !== "pending"));
	}

	/** "Default · <the account in use elsewhere>", then each of the person's accounts of that agent. */
	accountChoices(provider: string): SelectOption[] {
		const wsId = this.session.workspace!.id;
		const fallback = this.accounts.activeFor(provider);
		const options: SelectOption[] = [{ value: "", label: fallback ? `Default · ${fallback.label}` : "Default · none signed in" }];
		for (const a of this.accounts.accounts) {
			if (a.provider !== provider || a.status === "pending") continue;
			const note = a.status === "expired" ? " (signed out)" : a.workspaces.some((w) => w.id !== wsId) ? " (pinned elsewhere too)" : "";
			options.push({ value: a.id, label: `${a.label}${note}` });
		}
		return options;
	}

	pinnedValue(provider: string): string {
		return this.accounts.pinnedIn(provider, this.session.workspace!.id)?.id ?? "";
	}

	/** Pins `accountId` here for its agent, or (empty) goes back to the default. Says how it went in a toast. */
	async pinAccount(provider: string, accountId: string): Promise<void> {
		const wsId = this.session.workspace!.id;
		const current = this.accounts.pinnedIn(provider, wsId);
		if (this.pinning || (current?.id ?? "") === accountId) return;
		this.pinning = true;
		const ok = accountId ? await this.accounts.pin(accountId, wsId) : await this.accounts.unpin(current!.id, wsId);
		this.pinning = false;
		const name = this.accounts.agentName(provider);
		if (!ok) {
			toasts.show(this.accounts.error ?? "Could not change the account", "error");
			return;
		}
		const account = accountId ? this.accounts.accounts.find((a) => a.id === accountId) : null;
		toasts.show(account ? `${name} runs as ${account.label} here` : `${name} uses your default account here`);
	}

	/** The history remote as it is sent: `github.com/acme/history` means https, as people paste it. Null for none. */
	get historyRemoteValue(): string | null {
		const value = this.historyRemote.trim();
		if (!value) return null;
		return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
	}

	/** Why the history remote cannot be saved as typed; null when it can. The API checks the same and has the last word. */
	get historyRemoteError(): string | null {
		const value = this.historyRemoteValue;
		if (!value) return null;
		let url: URL;
		try {
			url = new URL(value);
		} catch {
			return "That is not a web address. Use one like https://github.com/northport/yard-history.git";
		}
		if (url.protocol !== "https:") return "Use an https:// address; other ways to reach a git remote are not supported.";
		if (url.username || url.password) return "Leave the credentials out of the address: everyone who can open these settings would see them.";
		if (!url.hostname.includes(".") || url.pathname.length < 2) return "Use the address of a git repository, like https://github.com/northport/yard-history.git";
		if (value.length > 300) return "That address is too long.";
		return null;
	}

	/** What differs from the workspace as it is. */
	get patch(): WorkspacePatch {
		const workspace = this.session.workspace;
		const patch: WorkspacePatch = {};
		if (!workspace) return patch;
		const trimmed = this.name.trim();
		if (trimmed && trimmed !== workspace.name) patch.name = trimmed;
		if (this.deleteWorktrees !== workspace.deleteWorktreesWhenDone) patch.deleteWorktreesWhenDone = this.deleteWorktrees;
		if (this.useGpu !== workspace.useGpu) patch.useGpu = this.useGpu;
		const remote = this.historyRemoteValue;
		if (remote !== (workspace.historyRemote ?? null)) patch.historyRemote = remote;
		const defaults = this.agentDefaults;
		if (defaults.defaultAgent !== workspace.defaultAgent || defaults.defaultModel !== workspace.defaultModel || defaults.defaultEffort !== workspace.defaultEffort) Object.assign(patch, defaults);
		return patch;
	}

	get dirty(): boolean {
		return this.session.isOwner && Object.keys(this.patch).length > 0;
	}

	/** Saves what changed. Resolves to the workspace as it is afterwards, or null with `error` set. */
	async save(): Promise<WorkspaceDto | null> {
		const patch = this.patch;
		if (patch.historyRemote !== undefined && this.historyRemoteError) {
			this.historyRemoteTouched = true;
			this.error = `The history remote cannot be saved: ${this.historyRemoteError}`;
			return null;
		}
		this.saving = true;
		this.error = null;
		try {
			return await this.session.update(patch);
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.saving = false;
		}
	}

	/** Archives the workspace. True when it went through; otherwise `error` says why. */
	async archive(): Promise<boolean> {
		this.archiving = true;
		try {
			await this.session.archive();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.archiving = false;
			this.confirmingArchive = false;
		}
	}
}
