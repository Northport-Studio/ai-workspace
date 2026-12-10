import type { RepoOptionRow, SelectOption } from "@yard/shared/ui";
import { WorkspaceStorageState } from "#lib/state/buckets.svelte.ts";
import { AgentAccountsState, type CatalogAgent } from "#lib/state/agent-accounts.svelte.ts";
import { effortOptions, loadAgentCatalog, modelOptions, modelValue, pickModel, type AgentDefaults } from "#lib/state/agent-defaults.ts";
import { errorText } from "#lib/format/nav.ts";
import { ReposState } from "#lib/state/repos.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { WorkspaceDto, WorkspacePatch, WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/**
 * What the General and Runner tabs edit before "Save": the name, the default model, and the two switches.
 * One draft for the dialog, so a change made on one tab is still there after looking at another.
 */
export class SettingsForm {
	name = $state("");
	deleteWorktrees = $state(false);
	/** Automation: what Yard does by itself when a project's agent finishes. */
	autoApproveSpec = $state(false);
	autoPush = $state(false);
	autoOpenPr = $state(false);
	/** Pull requests say where they come from: the project's link, the agent's summary from the chat, the spec. Off by default. */
	prProjectContext = $state(false);
	/** A turn the runner going offline cut off carries on by itself when the runner is back. */
	autoResume = $state(true);
	/** The merge queue waits for every CI check of a pull request to pass before it merges it. */
	mergeQueueWaitForChecks = $state(false);
	/** How far agents go to verify their work; a project may set its own. */
	verificationDepth = $state<"quick" | "standard" | "thorough">("standard");
	useGpu = $state(false);
	/** Docker inside containers, through the workspace's sandboxed sidecar. */
	useDocker = $state(false);
	/** The containers get the runner's /dev/kvm (an Android emulator). */
	useKvm = $state(false);
	/** Where every commit of this workspace's history is pushed: the https address of a picked repository (or an older address typed in by hand), or null for none. */
	historyRemote = $state<string | null>(null);
	/** What the caller's GitHub connection lists for the organization: the history remote is picked from it. */
	readonly repos: ReposState;
	/** The repository list is open. */
	remotePicking = $state(false);
	remoteQuery = $state("");
	#remoteActive = $state<string | null>(null);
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
	readonly accounts: AgentAccountsState;
	pinning = $state(false);

	constructor(private readonly session: WorkspaceSession) {
		this.storage = new WorkspaceStorageState(() => session.workspace?.id ?? null);
		void this.storage.load();
		const workspace = session.workspace!;
		this.name = workspace.name;
		this.deleteWorktrees = workspace.deleteWorktreesWhenDone;
		this.autoApproveSpec = workspace.autoApproveSpec;
		this.autoPush = workspace.autoPush;
		this.autoOpenPr = workspace.autoOpenPr;
		this.prProjectContext = workspace.prProjectContext;
		this.autoResume = workspace.autoResume;
		this.mergeQueueWaitForChecks = workspace.mergeQueueWaitForChecks;
		this.verificationDepth = workspace.verificationDepth;
		this.useGpu = workspace.useGpu;
		this.useDocker = workspace.useDocker;
		this.useKvm = workspace.useKvm;
		this.historyRemote = workspace.historyRemote ?? null;
		this.repos = new ReposState(() => session.workspace?.orgId);
		// Only someone who may change the remote needs the list; it also tells the host GitHub is on.
		if (session.isOwner) void this.repos.loadAvailable();
		this.agentDefaults = { defaultAgent: workspace.defaultAgent, defaultModel: workspace.defaultModel, defaultEffort: workspace.defaultEffort };
		this.accounts = new AgentAccountsState(workspace.id);
		void this.accounts.load();
		void loadAgentCatalog(workspace.id).then(
			(agents) => (this.catalog = agents),
			() => {},
		);
	}

	/** Pull requests are opened for pushed branches: turning pushing off turns them off too. */
	setAutoPush(on: boolean): void {
		this.autoPush = on;
		if (!on) this.autoOpenPr = false;
	}

	setAutoOpenPr(on: boolean): void {
		this.autoOpenPr = on;
		if (on) this.autoPush = true;
	}

	get modelChoices() {
		return modelOptions(this.catalog, "No default, each person picks", this.agentDefaults);
	}

	get effortChoices() {
		return effortOptions(this.catalog, this.agentDefaults.defaultAgent);
	}

	get modelValue(): string {
		return modelValue(this.catalog, this.agentDefaults);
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

	/** "Default (<the account in use elsewhere>)", then each of the person's accounts of that agent. */
	accountChoices(provider: string): SelectOption[] {
		const wsId = this.session.workspace!.id;
		const fallback = this.accounts.activeFor(provider);
		const options: SelectOption[] = [{ value: "", label: fallback ? `Default (${fallback.label})` : "Default (none signed in)" }];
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

	/** Repositories the history can be pushed to: the ones a GitHub App installation of the organization covers, since that is whose token pushes. */
	get remoteChoices() {
		return this.repos.available.filter((repo) => repo.installation);
	}

	/** The choices that match the search: every word of it somewhere in the name or the description. */
	readonly remoteItems = $derived.by((): RepoOptionRow[] => {
		const words = this.remoteQuery.toLowerCase().split(/\s+/).filter(Boolean);
		return this.remoteChoices
			.filter((repo) => {
				const text = `${repo.fullName} ${repo.description ?? ""}`.toLowerCase();
				return words.every((word) => text.includes(word));
			})
			.map((repo) => ({ id: repo.fullName, name: repo.fullName, private: repo.private, description: repo.description ?? undefined, branch: repo.defaultBranch }));
	});

	/** The highlighted row of the list: the one chosen with the keys or the pointer while it is still listed, else the first. */
	get remoteActiveId(): string | null {
		const items = this.remoteItems;
		return this.#remoteActive && items.some((item) => item.id === this.#remoteActive) ? this.#remoteActive : (items[0]?.id ?? null);
	}

	setRemoteActive(id: string): void {
		this.#remoteActive = id;
	}

	setRemoteQuery(value: string): void {
		this.remoteQuery = value;
		this.#remoteActive = null;
	}

	openRemotePicker(): void {
		this.remoteQuery = "";
		this.#remoteActive = null;
		this.remotePicking = true;
	}

	/** The history goes to this repository from the next Save on. */
	pickRemote(fullName: string): void {
		const repo = this.remoteChoices.find((r) => r.fullName === fullName);
		if (!repo) return;
		this.historyRemote = repo.url;
		this.remotePicking = false;
	}

	removeRemote(): void {
		this.historyRemote = null;
	}

	/**
	 * The remote as the row shows it: `owner/name` for a repository on GitHub, or the address itself for a remote
	 * somewhere else, which workspaces from before the picker may still have. Null for none.
	 */
	get remoteShown(): { kind: "github"; name: string } | { kind: "custom"; url: string } | null {
		const remote = this.historyRemote;
		if (!remote) return null;
		const listed = this.repos.available.find((repo) => repo.url === remote);
		if (listed) return { kind: "github", name: listed.fullName };
		try {
			const url = new URL(remote);
			// The host GitHub is on comes with the list; without one (GitHub not connected) it is github.com.
			const github = this.repos.available[0] ? new URL(this.repos.available[0].url).host : "github.com";
			const parts = url.pathname.replace(/\.git$/, "").split("/").filter(Boolean);
			if (url.host === github && parts.length === 2) return { kind: "github", name: parts.join("/") };
		} catch {
			// Not an address at all: shown as it is.
		}
		return { kind: "custom", url: remote };
	}

	/** What differs from the workspace as it is. */
	get patch(): WorkspacePatch {
		const workspace = this.session.workspace;
		const patch: WorkspacePatch = {};
		if (!workspace) return patch;
		const trimmed = this.name.trim();
		if (trimmed && trimmed !== workspace.name) patch.name = trimmed;
		if (this.deleteWorktrees !== workspace.deleteWorktreesWhenDone) patch.deleteWorktreesWhenDone = this.deleteWorktrees;
		if (this.autoApproveSpec !== workspace.autoApproveSpec) patch.autoApproveSpec = this.autoApproveSpec;
		if (this.autoPush !== workspace.autoPush) patch.autoPush = this.autoPush;
		if (this.autoOpenPr !== workspace.autoOpenPr) patch.autoOpenPr = this.autoOpenPr;
		if (this.prProjectContext !== workspace.prProjectContext) patch.prProjectContext = this.prProjectContext;
		if (this.autoResume !== workspace.autoResume) patch.autoResume = this.autoResume;
		if (this.mergeQueueWaitForChecks !== workspace.mergeQueueWaitForChecks) patch.mergeQueueWaitForChecks = this.mergeQueueWaitForChecks;
		if (this.verificationDepth !== workspace.verificationDepth) patch.verificationDepth = this.verificationDepth;
		if (this.useGpu !== workspace.useGpu) patch.useGpu = this.useGpu;
		if (this.useDocker !== workspace.useDocker) patch.useDocker = this.useDocker;
		if (this.useKvm !== workspace.useKvm) patch.useKvm = this.useKvm;
		if (this.historyRemote !== (workspace.historyRemote ?? null)) patch.historyRemote = this.historyRemote;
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
