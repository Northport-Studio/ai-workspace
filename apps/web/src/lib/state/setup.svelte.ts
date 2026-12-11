import { projectHref, slugify, workspaceHref } from "@yard/shared";
import { featureMods } from "@yard/shared/mod";
import { api, unwrap } from "#lib/api.ts";
import { AgentAccountsState, type AgentProvider } from "./agent-accounts.svelte.ts";
import { auth } from "./auth.svelte.ts";
import { GithubState } from "./github.svelte.ts";
import { copyText, errorText } from "#lib/format/nav.ts";
import { OrgState, type Invite, type InviteRole } from "./orgs.svelte.ts";
import { type GithubRepo, ReposState } from "./repos.svelte.ts";
import { RunnersState } from "./runners.svelte.ts";
import { WorkspacesState } from "./workspaces.svelte.ts";
import type { WorkspaceDto } from "./workspace.svelte.ts";
import type { CreateContainerInput } from "./containers.svelte.ts";
import { checkTask, codeChoice, customTools, emptyPicks, pickedMods, taskKind, type ToolPicks } from "#lib/onboarding/tools.ts";
import { connectStart, type DesktopInfo, desktopInfo } from "#lib/desktop.ts";

/**
 * Onboarding (plan 11): Workspace → Your tools → Computer → AI → Check custom tools → Set up mods → First project.
 * Sign up comes before it. The computer comes before the AI because signing in to an AI runs on a computer.
 */
export const SETUP_STEPS = ["Workspace", "Your tools", "Computer", "AI", "Custom tools", "Set up mods", "First project"];

export const STEP = { workspace: 0, tools: 1, computer: 2, ai: 3, custom: 4, mods: 5, project: 6 } as const;

/** Where the wizard was when the browser left for GitHub, so the way back lands on the same step. */
const STEP_KEY = "yard.setup.step";
const ORG_KEY = "yard.setup.org";
/** The tools picked, kept across a reload or a visit to GitHub until the workspace has them. */
const TOOLS_KEY = "yard.setup.tools";

/** The setup that is waiting for GitHub to send the browser back, if any. */
export function pendingSetup(): { step: number; org: string } | null {
	if (typeof sessionStorage === "undefined") return null;
	const step = Number(sessionStorage.getItem(STEP_KEY));
	const org = sessionStorage.getItem(ORG_KEY);
	return org && Number.isInteger(step) && step > 0 && step < SETUP_STEPS.length ? { step, org } : null;
}

function readPicks(): ToolPicks {
	try {
		const raw = localStorage.getItem(TOOLS_KEY);
		const parsed = raw ? (JSON.parse(raw) as Partial<ToolPicks>) : null;
		return parsed ? { ...emptyPicks(), ...parsed } : emptyPicks();
	} catch {
		return emptyPicks();
	}
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SLUG_MAX = 40;

export type ProjectStart = "task" | "repo" | "folder";
export interface TaskItem {
	id: string;
	title: string;
}
export interface CustomCheck {
	status: "idle" | "starting" | "started" | "error";
	href?: string;
	error?: string;
}

/** The onboarding flow. One instance per visit to `/setup`. */
export class SetupWizard {
	step = $state(0);
	busy = $state(false);
	error = $state<string | null>(null);

	// Workspace step: the organization, the workspace's name and who joins.
	name = $state("");
	slug = $state("");
	#slugEdited = false;
	workspaceName = $state("");
	inviteEmail = $state("");
	inviteRole = $state<InviteRole>("member");
	/** Invites added during this visit, newest last. */
	added = $state<Invite[]>([]);

	// Your tools
	picks = $state<ToolPicks>(readPicks());

	/** The workspace: made at the Computer step, once there is a computer for it. */
	workspace = $state.raw<WorkspaceDto | null>(null);

	// Check custom tools: one small project per tool, where the agent answers and the person says yes or no.
	checks = $state<Record<string, CustomCheck>>({});

	// Set up mods
	modsApplied = $state(false);
	modsError = $state<string | null>(null);

	// First project
	start = $state<ProjectStart>("folder");
	instructions = $state("");
	tasks = $state.raw<TaskItem[]>([]);
	tasksLoaded = $state(false);
	taskId = $state<string | null>(null);
	repoId = $state<string | null>(null);

	readonly orgState = new OrgState();
	readonly runners = new RunnersState(() => this.org?.id);
	#stopRunners: (() => void) | null = null;
	readonly github = new GithubState(() => this.org?.id);
	readonly repos = new ReposState(() => this.org?.id);
	readonly agents = new AgentAccountsState();
	readonly workspaces = new WorkspacesState(() => this.org?.id);

	/**
	 * In Yard for desktop's window (the bridge answers `desktop_info`): the Computer step is this computer. Once it is
	 * connected (`runnerId`) the step is done and skipped, and the workspace is made on it; before, it connects this
	 * computer from here (`connectThisComputer`). In a browser this stays null and the step is as it always was.
	 */
	desktop = $state.raw<DesktopInfo | null>(null);
	#desktopTimer: ReturnType<typeof setInterval> | null = null;

	/** Coming back from GitHub: the org is being read again before the step shows. */
	resuming = $state(pendingSetup() !== null);

	get org() {
		return this.orgState.org;
	}

	/** A computer of this organization or of the person is online. */
	get runnerReady(): boolean {
		return this.runners.online.some((r) => r.kind === "org" || r.kind === "personal");
	}

	/**
	 * Where the workspace goes: in the desktop window this computer once it is online, else the person's or the org's
	 * own computer, else Yard's cloud computer when one is online.
	 */
	get computer() {
		const online = this.runners.online;
		const here = this.desktop?.runnerId ? online.find((r) => r.id === this.desktop?.runnerId) : undefined;
		return here ?? online.find((r) => r.kind === "org" || r.kind === "personal") ?? online.find((r) => r.kind === "official" || r.kind === "official-pro") ?? null;
	}

	/** In the desktop window, and this computer is connected: the Computer step is done. */
	get desktopConnected(): boolean {
		return !!this.desktop?.runnerId;
	}

	/** Asks the window which computer it runs on (null in a browser). */
	async loadDesktop(): Promise<void> {
		this.desktop = await desktopInfo(true);
	}

	/**
	 * The Computer step in the desktop window: the window starts `yard connect` and gives back its code, and the person
	 * chooses what this computer may do on the usual connect page. The window then asks for their yes before anything
	 * is set up, and this step moves on once the computer is connected.
	 */
	async connectThisComputer(): Promise<string | null> {
		this.error = null;
		const started = await connectStart();
		if ("error" in started) {
			this.#fail(started.error);
			return null;
		}
		this.remember();
		return `/connect?code=${encodeURIComponent(started.code)}&from=desktop`;
	}

	get githubReady(): boolean {
		return this.github.installations.length > 0 || !!this.github.me?.connected;
	}

	/** At least one AI is signed in. */
	get agentReady(): boolean {
		return this.agents.accounts.some((a) => a.status === "active");
	}

	get custom() {
		return customTools(this.picks);
	}

	get mods() {
		return pickedMods(this.picks);
	}

	get code() {
		return codeChoice(this.picks);
	}

	/** Custom tools are only checked once a computer, an AI and the workspace are there. */
	get canCheck(): boolean {
		return !!this.workspace && !!this.computer && this.agentReady;
	}

	/** Continue reads "Skip for now" until the step has what it is for. */
	get skippable(): boolean {
		if (this.step === STEP.computer) return !this.computer;
		if (this.step === STEP.ai) return !this.agentReady;
		if (this.step === STEP.custom) return !this.custom.every((t) => this.checks[t.name]?.status === "started");
		return false;
	}

	get isLast(): boolean {
		return this.step === SETUP_STEPS.length - 1;
	}

	setName(value: string): void {
		const follows = !this.workspaceName || this.workspaceName === this.name;
		this.name = value;
		if (follows) this.workspaceName = value;
		// The URL follows the name until the user types one of their own.
		if (!this.#slugEdited) this.slug = slugify(value, SLUG_MAX);
	}

	setSlug(value: string): void {
		this.#slugEdited = true;
		this.slug = value.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, SLUG_MAX);
	}

	setPicks(picks: ToolPicks): void {
		this.picks = picks;
		try {
			localStorage.setItem(TOOLS_KEY, JSON.stringify(picks));
		} catch {
			// Kept for this visit only.
		}
	}

	/** Earlier steps can be revisited from the step list. */
	goTo(index: number): void {
		if (this.busy || index > this.step) return;
		this.error = null;
		this.#enter(index);
	}

	back(): void {
		let to = this.step - 1;
		if (to === STEP.custom && this.custom.length === 0) to--;
		this.goTo(to);
	}

	/** Continue: saves what the current step collected, then advances. Custom tools is skipped when there are none. */
	async next(): Promise<void> {
		if (this.busy || this.isLast) return;
		this.busy = true;
		this.error = null;
		const ok = this.step === STEP.workspace ? await this.#createOrg() : this.step === STEP.computer ? await this.#ensureWorkspace() : true;
		this.busy = false;
		if (!ok) return;
		let to = this.step + 1;
		if (to === STEP.custom && this.custom.length === 0) to++;
		// The desktop window's own computer is connected: the Computer step is done, and the workspace is made on it.
		if (to === STEP.computer && this.desktopConnected) {
			this.#enter(to);
			this.busy = true;
			await this.runners.load();
			const made = await this.#ensureWorkspace();
			this.busy = false;
			if (!made || !this.workspace) return;
			to = STEP.ai;
		}
		this.#enter(to);
	}

	/** Shows a step and reads what it needs. */
	#enter(index: number): void {
		// A sign-in left half-way does not survive leaving the AI step.
		if (this.step === STEP.ai && index !== STEP.ai) void this.agents.cancel();
		this.step = index;
		if (index === STEP.computer || index === STEP.ai || index === STEP.custom) {
			void this.runners.loadReleases();
			if (!this.#stopRunners) this.#stopRunners = this.runners.watch();
		} else this.#unwatchRunners();
		// In the desktop window, waiting for this computer: asked again until the window names its runner.
		if (index === STEP.computer && this.desktop && !this.desktopConnected && !this.#desktopTimer)
			this.#desktopTimer = setInterval(() => {
				void this.loadDesktop().then(() => {
					if (this.desktopConnected) this.#stopDesktop();
				});
			}, 3000);
		else if (index !== STEP.computer) this.#stopDesktop();
		if (index === STEP.ai || index === STEP.custom) void this.agents.load();
		if (index === STEP.mods) {
			void this.#applyMods();
			if (this.code === "github") {
				void this.github.load();
				void this.repos.load();
			}
		}
		if (index === STEP.project) void this.#loadProjectChoices();
	}

	/** Picks the wizard up after GitHub sent the browser back. False when there was nothing to resume. */
	async resume(): Promise<boolean> {
		const pending = pendingSetup();
		this.forget();
		if (!pending) {
			this.resuming = false;
			return false;
		}
		this.resuming = true;
		await this.orgState.load(pending.org);
		const org = this.org;
		if (!org || !this.orgState.isAdmin) {
			this.resuming = false;
			this.orgState.org = null;
			return false;
		}
		this.name = org.name;
		this.slug = org.slug;
		await this.workspaces.load();
		this.workspace = this.workspaces.workspaces[0] ?? null;
		if (this.workspace) this.workspaceName = this.workspace.name;
		this.resuming = false;
		this.#enter(pending.step);
		return true;
	}

	/** Call right before the browser leaves for GitHub. */
	remember(): void {
		if (!this.org) return;
		sessionStorage.setItem(STEP_KEY, String(this.step));
		sessionStorage.setItem(ORG_KEY, this.org.slug);
	}

	/** The browser did not leave after all, or it is back. */
	forget(): void {
		if (typeof sessionStorage === "undefined") return;
		sessionStorage.removeItem(STEP_KEY);
		sessionStorage.removeItem(ORG_KEY);
	}

	async installGithub(): Promise<boolean> {
		this.error = null;
		this.remember();
		if (await this.github.install("/setup")) return true;
		this.forget();
		return this.#fail(this.github.error);
	}

	async toggleRepo(repo: GithubRepo): Promise<boolean> {
		this.error = null;
		const connected = this.repos.repos.find((r) => r.fullName === repo.fullName);
		const ok = connected ? await this.repos.disconnect(connected.id) : await this.repos.connect(repo.fullName);
		return ok || this.#fail(this.repos.error);
	}

	async connectAgent(provider: AgentProvider): Promise<boolean> {
		if (this.agents.activeFor(provider)) return true;
		this.error = null;
		if (this.agents.login) await this.agents.cancel();
		return this.agents.add(provider);
	}

	#unwatchRunners(): void {
		this.#stopRunners?.();
		this.#stopRunners = null;
	}

	#stopDesktop(): void {
		if (this.#desktopTimer) clearInterval(this.#desktopTimer);
		this.#desktopTimer = null;
	}

	dispose(): void {
		this.#unwatchRunners();
		this.#stopDesktop();
		this.agents.dispose();
		this.repos.dispose();
	}

	async #createOrg(): Promise<boolean> {
		if (!this.workspaceName.trim()) this.workspaceName = this.name.trim();
		if (this.org) return true;
		const name = this.name.trim();
		if (!name) return this.#fail("Give the organization a name.");
		if (!SLUG.test(this.slug)) return this.#fail("Use lowercase letters, numbers and dashes for the URL.");
		const org = await this.orgState.createOrg(name, this.slug);
		if (!org) return this.#fail(this.orgState.error);
		this.name = org.name;
		this.slug = org.slug;
		// The new org must show up in the switcher and in `/app`.
		await auth.refresh();
		return true;
	}

	/** Makes the workspace on the computer that is online. Without one the step can be left and the workspace made later. */
	async #ensureWorkspace(): Promise<boolean> {
		if (this.workspace) return true;
		const computer = this.computer;
		if (!computer) return true;
		try {
			this.workspace = await this.workspaces.create(this.workspaceName.trim().slice(0, 60) || this.name || "Workspace", computer.id, false);
			return true;
		} catch (err) {
			return this.#fail(errorText(err));
		}
	}

	/** Turns the picked mods on in the workspace and Yard's features switched off, off. Runs again on a retry. */
	async #applyMods(): Promise<void> {
		const ws = this.workspace;
		if (!ws || this.modsApplied) return;
		this.modsError = null;
		const failed: string[] = [];
		// A feature switched off is every mod here that is it (its `feature`), whatever it is called.
		let here: { id: string; feature?: string | null; source?: string }[] = [];
		if (this.picks.featuresOff.length) {
			try {
				here = (await unwrap(api.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws: ws.id }, query: {} } }))).mods;
			} catch (err) {
				failed.push(errorText(err));
			}
		}
		const turns = [...this.mods.map((mod) => [mod, true] as const), ...this.picks.featuresOff.flatMap((f) => featureMods(here, f).map((mod) => [mod.id, false] as const))];
		for (const [mod, enabled] of turns) {
			try {
				await unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: { ws: ws.id, mod } }, body: enabled ? { scope: "workspace", enabled, withNeeded: true } : { scope: "workspace", enabled, confirm: true } }));
			} catch (err) {
				failed.push(`${mod}: ${errorText(err)}`);
			}
		}
		if (failed.length) this.modsError = failed.join(" · ");
		else this.modsApplied = true;
	}

	retryMods(): void {
		this.modsApplied = false;
		void this.#applyMods();
	}

	/** Starts the agent's check of a custom tool, as a small project whose chat holds its answer. */
	async checkTool(tool: { group: string; name: string }): Promise<void> {
		const ws = this.workspace;
		const org = this.org;
		if (!ws || !org || !this.canCheck) return;
		this.checks = { ...this.checks, [tool.name]: { status: "starting" } };
		try {
			const created = await unwrap(api.POST("/v1/workspaces/{ws}/containers", { params: { path: { ws: ws.id } }, body: { title: `Check ${tool.name}`.slice(0, 80), instructions: checkTask(tool), flow: "direct", start: true, blockIds: [], repos: [], attachments: [] } }));
			this.checks = { ...this.checks, [tool.name]: { status: "started", href: projectHref(org.slug, ws.slug, created.slug) } };
		} catch (err) {
			this.checks = { ...this.checks, [tool.name]: { status: "error", error: errorText(err) } };
		}
	}

	async #loadProjectChoices(): Promise<void> {
		const ws = this.workspace;
		if (!ws) return;
		void this.repos.load();
		const kind = taskKind(this.picks);
		if (kind && !this.tasksLoaded) {
			try {
				const { entities } = await unwrap(api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws: ws.id }, query: { kind } } }));
				this.tasks = entities.slice(0, 50).map((e) => ({ id: e.id.slice(e.id.indexOf(":") + 1), title: String((e.components.Title?.data as { text?: string } | undefined)?.text ?? e.id) }));
			} catch {
				this.tasks = [];
			}
			this.tasksLoaded = true;
			if (this.tasks.length) this.start = "task";
		}
		if (this.start === "folder" && this.code !== "folder" && this.repos.repos.length) this.start = "repo";
	}

	/** Starts the first project and returns its page; null with `error` set when it could not. */
	async createProject(): Promise<string | null> {
		const ws = this.workspace;
		const org = this.org;
		if (!ws || !org || this.busy) return null;
		const kind = taskKind(this.picks);
		if (this.start === "task" && (!kind || !this.taskId)) return this.#fail("Pick a task to start from."), null;
		if (this.start === "repo" && !this.repoId) return this.#fail("Pick a repository."), null;
		if (this.start !== "task" && !this.instructions.trim()) return this.#fail("Say what the agent should make."), null;
		this.busy = true;
		this.error = null;
		try {
			const body: CreateContainerInput = {
				instructions: this.instructions.trim(),
				start: true,
				flow: "spec",
				blockIds: [],
				attachments: [],
				repos: this.start === "repo" && this.repoId ? [{ repoId: this.repoId, mode: "worktree" }] : [],
				...(this.start === "task" && kind && this.taskId ? { from: { kind, id: this.taskId } } : {}),
			};
			const created = await unwrap(api.POST("/v1/workspaces/{ws}/containers", { params: { path: { ws: ws.id } }, body }));
			this.#finished();
			return projectHref(org.slug, ws.slug, created.slug);
		} catch (err) {
			this.#fail(errorText(err));
			return null;
		} finally {
			this.busy = false;
		}
	}

	/** Where "Finish" goes without a project: the workspace, else the organization. */
	finishHref(): string | null {
		const org = this.org;
		if (!org) return null;
		this.#finished();
		return this.workspace ? workspaceHref(org.slug, this.workspace.slug) : `/${org.slug}`;
	}

	#finished(): void {
		try {
			localStorage.removeItem(TOOLS_KEY);
		} catch {
			// Nothing kept.
		}
	}

	async addInvite(): Promise<void> {
		const email = this.inviteEmail.trim();
		if (!email || this.busy) return;
		this.busy = true;
		this.error = null;
		// Invites need the organization: the first one creates it.
		const ready = await this.#createOrg();
		const created = ready ? await this.orgState.invite(email, this.inviteRole) : null;
		this.busy = false;
		if (!ready) return;
		if (!created) {
			this.#fail(this.orgState.error);
			return;
		}
		this.added = [...this.added, created.invite];
		this.inviteEmail = "";
	}

	async removeInvite(id: string): Promise<void> {
		this.error = null;
		if (await this.orgState.revokeInvite(id)) this.added = this.added.filter((i) => i.id !== id);
		else this.#fail(this.orgState.error);
	}

	/** Creates a shareable link invite and copies it. Returns the URL and whether the copy worked. */
	async copyInviteLink(): Promise<{ url: string; copied: boolean } | null> {
		if (this.busy) return null;
		this.busy = true;
		this.error = null;
		const ready = await this.#createOrg();
		const created = ready ? await this.orgState.invite(undefined, this.inviteRole) : null;
		this.busy = false;
		if (!ready) return null;
		if (!created) {
			this.#fail(this.orgState.error);
			return null;
		}
		this.added = [...this.added, created.invite];
		return { url: created.url, copied: await copyText(created.url) };
	}

	#fail(message: string | null): false {
		this.error = message ?? "Something went wrong.";
		return false;
	}
}
