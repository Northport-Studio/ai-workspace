/*
 * What the cards under an agent's reply do: send a suggestion to the people who build Yard (a problem when it is
 * something the environment lacks), lead to where the missing piece is connected (and say so once it is), open the
 * workspace setting that helps, or open "Create spec" filled in with what the agent proposed. Also the card a person without an agent account sees when
 * a message is refused, and the send it asks about once an agent is connected.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import type { AgentAccountsState, AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
import { GithubState } from "#lib/state/github.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
import { connectUrl } from "#lib/runners/settings-param.ts";
import { openProjectResources, openSettings, type SettingsTab } from "#lib/settings/tabs.ts";
import type { SpecSource } from "#lib/state/workspace.svelte.ts";
import { AppProposals } from "./app-proposals.svelte.ts";
import { MonitorProposals } from "./monitor-proposals.svelte.ts";
import { ModSuggestions, type ModAction } from "./mod-suggest.svelte.ts";
import type { MakeFor } from "#lib/mods/make-mod-dialog.svelte.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";
import { type ProjectRemote, projectRemote } from "#lib/container/remote-runs.svelte.ts";
import { type InvestigationUi, investigationUi } from "#lib/workspace/investigation.svelte.ts";
import type { AgentChoice, ChatController, ChatMessageDto } from "./chat.svelte.ts";

export type ChatAction = ChatMessageDto["actions"][number];
export type ConnectAction = Extract<ChatAction, { kind: "connect" }>;
export type ConnectTarget = ConnectAction["target"];
export type SpecAction = Extract<ChatAction, { kind: "spec" }>;
export type ConfigureAction = Extract<ChatAction, { kind: "configure" }>;
export type FeedbackAction = Extract<ChatAction, { kind: "feedback" }>;
export type AppAction = Extract<ChatAction, { kind: "app" }>;
export type MonitorAction = Extract<ChatAction, { kind: "monitor" }>;
type OrgStorage = components["schemas"]["OrgStorage"];

/** What the chat's cards need from the workspace they are in. Functions: the workspace loads after the sidebar is made. */
export interface ChatActionsHost {
	workspaceId(): string;
	orgId(): string | null;
	orgSlug(): string;
	runnerOnline(): boolean;
	/** The person may change the workspace's settings (its runner, GPU and limits). */
	canManage(): boolean;
	/** The person's agent accounts (the chat's model picker reads the same ones). */
	accounts: AgentAccountsState;
	/** A project's chat is shown: spec cards only make sense next to the workspace canvas. */
	inProject(): boolean;
	/** The slug of the project whose chat is shown, for its own limits ("project-resources"); null in the workspace's. */
	projectSlug?(): string | null;
	/**
	 * Opens "Create spec" filled in with a spec action, leaving the canvas selection as it is; returns how many of its
	 * blocks the canvas does not have. `source` names the card, so the project created is recorded on it.
	 */
	proposeSpec(action: SpecAction, source: SpecSource): string[];
	/** The title of a workspace canvas block: null when the canvas does not have it, undefined while it cannot be looked up. */
	blockTitle(id: string): string | null | undefined;
	/** Brings a block of the workspace canvas into view, without selecting it. */
	showOnCanvas(id: string): void;
	/** A project of the workspace: `closed` when it was closed; null when it is gone; undefined while that is not known yet. */
	project(id: string): { id: string; slug: string; title: string; closed: boolean } | null | undefined;
	openProject(id: string, slug: string): void;
	/** An open project of the workspace by its slug (an app card saves to the project the setup named). */
	projectBySlug(slug: string): { id: string; slug: string; title: string } | null | undefined;
	/** The project whose chat is shown, or null in the workspace's. */
	chatProject(): { id: string; slug: string; title: string } | null;
	/** Shows where a saved app lives: the workspace settings' Apps tab, or a project's Apps tab. */
	openApps(project: { id: string; slug: string } | null): void;
	/** The workspace's Monitors view (`/<org>/w/<workspace>/monitors`), where a created monitor opens. */
	monitorsBase(): string;
	navigate(href: string): void;
	/** A file of the project whose chat is shown, to show (a remote run's screenshot); null in the workspace's. */
	projectFileUrl?(path: string): string | null;
	/** The org's name, for a mod card's "For <org>". */
	orgName?(): string | null;
	/** The person is an org admin: Make a mod may make an org mod. */
	canOrgMods?(): boolean;
	/**
	 * Starts a mod's project with its first message (`session.askNewProject`), for Make a mod opened in place. Without
	 * it, Make the mod goes to the Mods page with the dialog filled in.
	 */
	startProject?(text: string, title: string): Promise<unknown>;
}

/** A suggestion as the person is editing it. */
export interface FeedbackDraft {
	title: string;
	body: string;
}

const SENT_KEY = "yard:feedback-sent";
/** Agents in the order the connect card offers them; any other agent the catalog has comes after. */
const AGENT_ORDER = ["claude", "codex", "cursor"];

/** The key of one action of one message: `<message id>:<index>`. */
export const actionKey = (messageId: string, index: number) => `${messageId}:${index}`;

/** Where each kind of connection is set up, or null when it is done right in the chat (agents) or has no page yet. */
export function connectHref(target: ConnectTarget, orgSlug: string): string | null {
	if (target === "github") return "/account#github";
	if (target === "storage") return `/${orgSlug}/settings/storage`;
	if (target === "runner") return `/${orgSlug}/runners`;
	// Agents are added right in the chat; integrations (Luma, …) have no settings page yet.
	return null;
}

/** The settings tab a configure card opens. */
export const configureTab = (target: ConfigureAction["target"]): SettingsTab => (target === "workspace-runner" ? "runner" : "resources");

/** The button of a connect card, in the words of its target. */
export function connectLabel(action: ConnectAction): string {
	if (action.label.trim()) return action.label.trim();
	return action.target === "agent" ? "Connect an agent" : action.target === "github" ? "Connect GitHub" : action.target === "storage" ? "Set up storage" : action.target === "runner" ? "Register a computer" : `Connect ${integrationName(action.integration)}`;
}

/** `luma` → `Luma`, `luma.ai` → `Luma.ai`. */
export function integrationName(id: string | undefined): string {
	const name = (id ?? "").trim();
	return name ? name[0]!.toUpperCase() + name.slice(1) : "it";
}

function readSent(): Record<string, string> {
	try {
		const raw = JSON.parse(localStorage.getItem(SENT_KEY) ?? "{}") as unknown;
		return raw && typeof raw === "object" ? (raw as Record<string, string>) : {};
	} catch {
		return {};
	}
}

/**
 * The state of the action cards in one chat sidebar. Connection facts are read the first time a card asks for them,
 * and again when asked to (`refresh`), e.g. when the person comes back to the tab after connecting something.
 */
export class ChatActionsState {
	/** Edited suggestions, by action key. A card that is not here shows what the agent wrote. */
	drafts = $state.raw<Record<string, FeedbackDraft>>({});
	/** Offers turned into the suggestion form ("Not available yet — suggest it"), by action key. */
	suggesting = $state.raw<Record<string, boolean>>({});
	/** Blocks a spec card named that the canvas did not have when it was opened, by action key. */
	missing = $state.raw<Record<string, string[]>>({});
	/**
	 * Projects this tab created from spec cards, oldest first, by action key: the card says so right away, before the
	 * message comes back with them (`specsCreated`).
	 */
	created = $state.raw<Record<string, string[]>>({});
	/** The action key whose suggestion is being sent. */
	sending = $state<string | null>(null);
	/** Why a suggestion was not sent, by action key. */
	errors = $state.raw<Record<string, string>>({});
	/** Suggestions sent from this browser: action key → feedback id. The message also counts them (`feedbackSent`). */
	sent = $state.raw<Record<string, string>>(readSent());
	/** The open investigation's "Suggested next step" actions. */
	readonly investigation: InvestigationUi = investigationUi;

	/** The organization's storage, once read; null while unknown (not read yet, or not readable by this person). */
	storage = $state.raw<OrgStorage | null>(null);
	readonly github = new GithubState();
	/** The agent the person just started connecting from a card: once it is signed in, the chat uses it. */
	connecting = $state<AgentProvider | null>(null);
	/** The "Use an API key" button whose menu of agents is open. */
	keyMenu = $state<HTMLElement | null>(null);
	/** "Send it now" on the connected card is on its way. */
	sendingNow = $state(false);
	/** Why "Send it now" did not send. Shown on the card: a refusal must never look like nothing happened. */
	sendNowError = $state<string | null>(null);

	#asked = new Set<ConnectTarget>();

	/** The app cards (`app` actions). */
	readonly apps: AppProposals;
	/** The monitor cards (`monitor` actions). */
	readonly monitors: MonitorProposals;
	/** "This could be a mod" cards (`mod` actions): Not now and Never per member, and Make a mod in place. */
	readonly mods: ModSuggestions;

	constructor(private readonly host: ChatActionsHost) {
		this.apps = new AppProposals({
			projectBySlug: (slug) => host.projectBySlug(slug),
			projectById: (id) => host.project(id),
			chatProject: () => host.chatProject(),
			openApps: (project) => host.openApps(project),
		});
		this.monitors = new MonitorProposals({ monitorsBase: () => host.monitorsBase(), open: (href) => host.navigate(href) });
		this.mods = new ModSuggestions({
			workspaceId: () => host.workspaceId(),
			orgName: () => host.orgName?.() ?? null,
			canOrg: () => host.canOrgMods?.() ?? false,
			preferences: () => preferences.value,
			updatePreferences: (change) => preferences.update(change),
			startChat: (text, title) => host.startProject?.(text, title) ?? Promise.resolve(null),
			// `?from=` makes the editor say where the mod was suggested.
			openMod: (id) => {
				const from = host.chatProject()?.title;
				return host.navigate(`${this.modsBase}/${id}/edit${from ? `?from=${encodeURIComponent(from)}` : ""}`);
			},
		});
	}

	get orgName(): string | null {
		return this.host.orgName?.() ?? null;
	}

	/** The workspace's Mods page. */
	get modsBase(): string {
		return this.host.monitorsBase().replace(/\/monitors$/, "/mods");
	}

	/** "This could be a mod": Make the mod (for whom the card says) or Just for me, in place when the chat can start its project. */
	makeMod(action: ModAction, forWhom: MakeFor, key: string): void {
		if (this.host.startProject) return this.mods.make(action, forWhom, key);
		const query = new URLSearchParams({ make: action.what, name: action.name, for: forWhom === "user" ? "user" : "workspace" });
		this.host.navigate(`${this.modsBase}?${query}`);
	}

	get accounts(): AgentAccountsState {
		return this.host.accounts;
	}

	/** The agents the connect card offers: Claude Code, Codex, Cursor, then whatever else this instance has. */
	get agentChoices(): { provider: AgentProvider; name: string }[] {
		const rank = (provider: string) => (AGENT_ORDER.includes(provider) ? AGENT_ORDER.indexOf(provider) : AGENT_ORDER.length);
		return [...this.accounts.catalog].sort((a, b) => rank(a.provider) - rank(b.provider)).map((agent) => ({ provider: agent.provider, name: agent.name }));
	}

	/** Some agent account of this person is signed in. */
	get hasAgent(): boolean {
		return this.accounts.accounts.some((account) => account.status === "active");
	}

	// ── Connections ─────────────────────────────────────────────────────

	/** Whether what a connect card offers is there: true, false, or null while it is not known yet. Reading starts on the first ask. */
	connected(target: ConnectTarget): boolean | null {
		this.#ensure(target);
		if (target === "agent") return this.accounts.loaded ? this.hasAgent : null;
		if (target === "github") return this.github.me ? this.github.usable : null;
		if (target === "storage") return this.storage ? this.storage.usable : null;
		if (target === "runner") return this.host.runnerOnline();
		return false;
	}

	#ensure(target: ConnectTarget): void {
		if (this.#asked.has(target)) return;
		this.#asked.add(target);
		// Asked while a component renders: the reads start after it.
		queueMicrotask(() => void this.#read(target));
	}

	async #read(target: ConnectTarget): Promise<void> {
		if (target === "agent" && !this.accounts.loaded && !this.accounts.loading) await this.accounts.load();
		else if (target === "github") await this.github.loadMe();
		else if (target === "storage") await this.#readStorage();
	}

	async #readStorage(): Promise<void> {
		const org = this.host.orgId();
		if (!org) return;
		try {
			this.storage = await unwrap(api.GET("/v1/orgs/{org}/storage", { params: { path: { org } } }));
		} catch {
			// Not readable by this person (or not reachable): the card keeps offering the page.
		}
	}

	/** Reads again what the cards on screen asked about: something may have been connected in another tab. */
	refresh(): void {
		for (const target of this.#asked) {
			if (target === "agent") void this.accounts.load();
			else void this.#read(target);
		}
	}

	href(target: ConnectTarget): string | null {
		// Storage is a section of the organization settings dialog: it opens over the workspace, not instead of it.
		if (target === "storage" && typeof location !== "undefined") return orgSettingsUrl(location.href, "storage");
		return connectHref(target, this.host.orgSlug());
	}

	// ── Workspace settings ──────────────────────────────────────────────

	get canManage(): boolean {
		return this.host.canManage();
	}

	// ── Remote runs (the Needs card) ─────────────────────────────────────

	/** The remote runs of the project whose chat is shown; null in the workspace's chat. */
	remote(): ProjectRemote | null {
		const project = this.host.chatProject();
		return project ? projectRemote(project.id) : null;
	}

	/** Connect a machine from a Needs card: the dialog over this page, the new runner allowed in this workspace. */
	connectMachineHref(current: string): string {
		return connectUrl(current, true, this.host.workspaceId() || null);
	}

	/** Where a project file (a probe's screenshot) is shown from. */
	fileUrl(path: string): string | null {
		return this.host.projectFileUrl?.(path) ?? null;
	}

	/** "Open settings" on a configure card: the workspace's settings dialog, on the tab that changes it. */
	configure(action: ConfigureAction): void {
		const slug = action.target === "project-resources" ? (this.host.projectSlug?.() ?? null) : null;
		void (slug ? openProjectResources(slug) : openSettings(configureTab(action.target)));
	}

	// ── Agents, right from the chat ─────────────────────────────────────

	/**
	 * "Sign in" to an agent from a card: the same sign-in as under Account → Agents, in a dialog over the chat. An
	 * account of that agent that is signed out is signed in again rather than a new one added beside it. It runs on
	 * this workspace's runner when that one is online.
	 */
	signIn(provider: AgentProvider, accountId?: string): void {
		this.connecting = provider;
		this.sendNowError = null;
		const workspaceId = this.host.workspaceId() || undefined;
		// The account a turn was refused with is the one signed in again, not whichever of that agent is signed out.
		const account = accountId ? this.accounts.accounts.find((a) => a.id === accountId && a.auth === "login") : undefined;
		if (account) void this.accounts.signIn(account.id, undefined, workspaceId);
		else void this.accounts.add(provider, { reuseSignedOut: true, workspaceId });
	}

	/** "Not now" on the card: it goes, and so does what it said. */
	dismissNow(chat: ChatController): void {
		this.sendNowError = null;
		chat.dismissProblem();
	}

	/**
	 * "Send it now" once the agent is connected: sends what is in the composer. When the API still refuses, the
	 * card says why, and the accounts are read again (the one that looked connected may need signing in after all).
	 */
	async sendNow(chat: ChatController, choice: AgentChoice): Promise<boolean> {
		if (this.sendingNow) return false;
		this.sendingNow = true;
		this.sendNowError = null;
		try {
			const ok = await chat.submit(choice);
			if (!ok) {
				this.sendNowError = chat.problem?.message ?? "The message was not sent. Try again.";
				await this.accounts.load();
			}
			return ok;
		} finally {
			this.sendingNow = false;
		}
	}

	/** "Use an API key" for an agent: the add dialog, which asks for the key (and still offers the sign-in). */
	useKey(provider: AgentProvider): void {
		this.keyMenu = null;
		this.connecting = provider;
		this.accounts.startAdd(provider, this.host.workspaceId() || undefined);
	}

	// ── Projects ────────────────────────────────────────────────────────

	get inProject(): boolean {
		return this.host.inProject();
	}

	/** "Write spec…" (or "Create again…") on the spec card at `index` of `message`: the dialog, filled in. */
	openSpec(message: ChatMessageDto, index: number, action: SpecAction): void {
		const key = actionKey(message.id, index);
		this.missing = { ...this.missing, [key]: this.host.proposeSpec(action, { chatId: message.chatId, messageId: message.id, index }) };
	}

	/** The dialog created a project from a spec card of this chat. */
	markCreated(source: SpecSource, containerId: string): void {
		const key = actionKey(source.messageId, source.index);
		const had = this.created[key] ?? [];
		if (!had.includes(containerId)) this.created = { ...this.created, [key]: [...had, containerId] };
	}

	/** The projects created from the spec card at `index` of `message`, oldest first: what the message says, then what this tab just made. */
	createdFor(message: ChatMessageDto, index: number): string[] {
		const recorded = (message.specsCreated ?? []).filter((entry) => entry.index === index).map((entry) => entry.containerId);
		const local = this.created[actionKey(message.id, index)] ?? [];
		return [...recorded, ...local.filter((id) => !recorded.includes(id))];
	}

	/** The blocks a spec card names, with their titles on the workspace canvas. */
	specBlocks(action: SpecAction): { id: string; label: string; missing?: boolean }[] {
		const blocks = action.blocks.map((id) => {
			const title = this.host.blockTitle(id);
			return title === null ? { id, label: "missing", missing: true } : { id, label: title ?? "block" };
		});
		return [...blocks, ...(action.unresolved ?? []).map((name) => ({ id: `unresolved:${name}`, label: name, missing: true }))];
	}

	showBlock(id: string): void {
		this.host.showOnCanvas(id);
	}

	project(id: string): ReturnType<ChatActionsHost["project"]> {
		return this.host.project(id);
	}

	openProject(id: string, slug: string): void {
		this.host.openProject(id, slug);
	}

	// ── Suggestions ─────────────────────────────────────────────────────

	/** The suggestion of an action as it is now: edited, or as the agent wrote it. */
	draft(key: string, action: { title: string; summary: string }): FeedbackDraft {
		return this.drafts[key] ?? { title: action.title, body: action.summary };
	}

	edit(key: string, action: { title: string; summary: string }, patch: Partial<FeedbackDraft>): void {
		this.drafts = { ...this.drafts, [key]: { ...this.draft(key, action), ...patch } };
		if (this.errors[key]) {
			const { [key]: _gone, ...rest } = this.errors;
			this.errors = rest;
		}
	}

	setSuggesting(key: string, on: boolean): void {
		this.suggesting = { ...this.suggesting, [key]: on };
	}

	/**
	 * Whether the suggestion of an action was sent: from this browser, or (seen by the API) by anyone. `nth` is the
	 * action's place among the message's suggestions: the message counts what was sent from it, in order.
	 */
	isSent(message: ChatMessageDto, index: number, nth: number): boolean {
		return !!this.sent[actionKey(message.id, index)] || (message.feedbackSent?.length ?? 0) > nth;
	}

	/** Sends the suggestion of the action at `index` of `message`. Resolves to whether it went out. */
	async send(message: ChatMessageDto, index: number, action: { title: string; summary: string; area?: FeedbackAction["area"] }): Promise<boolean> {
		const key = actionKey(message.id, index);
		const draft = this.draft(key, action);
		const title = draft.title.trim();
		if (!title || this.sending) return false;
		this.sending = key;
		try {
			const { id } = await unwrap(
				api.POST("/v1/feedback", { body: { kind: action.area === "environment" ? "bug" : "feature", area: action.area ?? undefined, title: title.slice(0, 140), body: draft.body.trim().slice(0, 5000), workspaceId: this.host.workspaceId() || undefined, chatId: message.chatId, messageId: message.id } }),
			);
			this.sent = { ...this.sent, [key]: id };
			try {
				localStorage.setItem(SENT_KEY, JSON.stringify(this.sent));
			} catch {
				// Not remembered on this browser; the message itself still says it was sent.
			}
			return true;
		} catch (err) {
			this.errors = { ...this.errors, [key]: errorText(err) };
			return false;
		} finally {
			this.sending = null;
		}
	}
}
