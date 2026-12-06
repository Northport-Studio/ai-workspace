import { slugify } from "@yard/shared";
import { AgentAccountsState, type AgentProvider } from "./agent-accounts.svelte.ts";
import { auth } from "./auth.svelte.ts";
import { GithubState } from "./github.svelte.ts";
import { copyText } from "#lib/format/nav.ts";
import { OrgState, type Invite, type InviteRole } from "./orgs.svelte.ts";
import { type GithubRepo, ReposState } from "./repos.svelte.ts";
import { RunnersState } from "./runners.svelte.ts";
import { retentionDays as toRetention } from "#lib/format/retention.ts";

export const SETUP_STEPS = ["Organization", "Computer", "GitHub", "Storage", "Models", "Invite team"];

export const STORAGE_OPTIONS = [
	{ id: "r2", title: "Cloudflare R2", description: "Continuous backup, no egress fees" },
	{ id: "s3", title: "Amazon S3", description: "Your AWS account" },
	{ id: "managed", title: "Yard managed", description: "We host it for you" },
] as const;
export type StorageChoice = (typeof STORAGE_OPTIONS)[number]["id"];

export { RETENTION_OPTIONS } from "#lib/format/retention.ts";

const RUNNER_STEP = 1;
const GITHUB_STEP = 2;
const STORAGE_STEP = 3;
const MODELS_STEP = 4;

/** Where the wizard was when the browser left for GitHub, so the way back lands on the same step. */
const STEP_KEY = "yard.setup.step";
const ORG_KEY = "yard.setup.org";

/** The setup that is waiting for GitHub to send the browser back, if any. */
export function pendingSetup(): { step: number; org: string } | null {
	if (typeof sessionStorage === "undefined") return null;
	const step = Number(sessionStorage.getItem(STEP_KEY));
	const org = sessionStorage.getItem(ORG_KEY);
	return org && Number.isInteger(step) && step > 0 && step < SETUP_STEPS.length ? { step, org } : null;
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SLUG_MAX = 40;

/** The six-step "Set up your org" flow. One instance per visit to `/setup`. */
export class SetupWizard {
	step = $state(0);
	busy = $state(false);
	error = $state<string | null>(null);

	// Organization step
	name = $state("");
	slug = $state("");
	#slugEdited = false;

	// Storage step
	storage = $state<StorageChoice>("managed");
	retention = $state("90");

	// Invite step
	inviteEmail = $state("");
	inviteRole = $state<InviteRole>("member");
	/** Invites added during this visit, newest last. */
	added = $state<Invite[]>([]);

	readonly orgState = new OrgState();
	// The steps after the first work on the org it created.
	/** Step 2: where the agents run; the list is watched so a runner that connects shows at once. */
	readonly runners = new RunnersState(() => this.org?.id);
	#stopRunners: (() => void) | null = null;
	readonly github = new GithubState(() => this.org?.id);
	readonly repos = new ReposState(() => this.org?.id);
	readonly agents = new AgentAccountsState();

	/** Coming back from GitHub: the org is being read again before the step shows. */
	resuming = $state(pendingSetup() !== null);

	get org() {
		return this.orgState.org;
	}

	/** Step 2: a runner of this organization or of the person is online (shared official runners do not count). */
	get runnerReady(): boolean {
		return this.runners.online.some((r) => r.kind === "org" || r.kind === "personal");
	}

	/** The GitHub step has something to show for itself: the App is installed, or the person is connected. */
	get githubReady(): boolean {
		return this.github.installations.length > 0 || !!this.github.me?.connected;
	}

	/** The Models step: at least one agent is signed in. */
	get agentReady(): boolean {
		return this.agents.accounts.some((a) => a.status === "active");
	}

	/** Continue on the optional steps reads "Skip for now" until something is connected. */
	get skippable(): boolean {
		return (this.step === RUNNER_STEP && !this.runnerReady) || (this.step === GITHUB_STEP && !this.githubReady) || (this.step === MODELS_STEP && !this.agentReady);
	}

	get isLast(): boolean {
		return this.step === SETUP_STEPS.length - 1;
	}

	setName(value: string): void {
		this.name = value;
		// The URL follows the name until the user types one of their own.
		if (!this.#slugEdited) this.slug = slugify(value, SLUG_MAX);
	}

	setSlug(value: string): void {
		this.#slugEdited = true;
		this.slug = value.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, SLUG_MAX);
	}

	/** Earlier steps can be revisited from the step list. */
	goTo(index: number): void {
		if (this.busy || index > this.step) return;
		this.error = null;
		this.#enter(index);
	}

	back(): void {
		this.goTo(this.step - 1);
	}

	/** Continue: saves what the current step collected, then advances. */
	async next(): Promise<void> {
		if (this.busy || this.isLast) return;
		this.busy = true;
		this.error = null;
		const ok = this.step === 0 ? await this.#createOrg() : this.step === STORAGE_STEP ? await this.#saveStorage() : true;
		this.busy = false;
		if (ok) this.#enter(this.step + 1);
	}

	/** Shows a step and reads what it needs. */
	#enter(index: number): void {
		// A sign-in left half-way does not survive leaving the Models step.
		if (this.step === MODELS_STEP && index !== MODELS_STEP) void this.agents.cancel();
		if (index !== RUNNER_STEP) this.#unwatchRunners();
		this.step = index;
		if (index === RUNNER_STEP) {
			void this.runners.loadReleases();
			if (!this.#stopRunners) this.#stopRunners = this.runners.watch(3000);
		} else if (index === GITHUB_STEP) {
			void this.github.load();
			void this.repos.load();
		} else if (index === MODELS_STEP) {
			void this.agents.load();
		}
	}

	/**
	 * Picks the wizard up after GitHub sent the browser back: reads the org
	 * again and returns to the remembered step. False when there was nothing
	 * to resume.
	 */
	async resume(): Promise<boolean> {
		const pending = pendingSetup();
		this.forget();
		if (!pending) {
			this.resuming = false;
			return false;
		}
		this.resuming = true;
		await this.orgState.load(pending.org);
		this.resuming = false;
		const org = this.org;
		if (!org || !this.orgState.isAdmin) {
			this.orgState.org = null;
			return false;
		}
		this.name = org.name;
		this.slug = org.slug;
		this.retention = String(org.retentionDays);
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

	/** Sends the browser to GitHub to install the App on the new org. */
	async installGithub(): Promise<boolean> {
		this.error = null;
		this.remember();
		if (await this.github.install("/setup")) return true;
		this.forget();
		return this.#fail(this.github.error);
	}

	/** Ticks or unticks a repository in the GitHub step: connects it to the org, or disconnects it. */
	async toggleRepo(repo: GithubRepo): Promise<boolean> {
		this.error = null;
		const connected = this.repos.repos.find((r) => r.fullName === repo.fullName);
		const ok = connected ? await this.repos.disconnect(connected.id) : await this.repos.connect(repo.fullName);
		return ok || this.#fail(this.repos.error);
	}

	/** Starts signing in to an agent from the Models step. An agent that is already signed in is left alone. */
	async connectAgent(provider: AgentProvider): Promise<boolean> {
		if (this.agents.activeFor(provider)) return true;
		this.error = null;
		if (this.agents.login) await this.agents.cancel();
		return this.agents.add(provider);
	}

	/** Stops timers and subscriptions when the page goes away. */
	#unwatchRunners(): void {
		this.#stopRunners?.();
		this.#stopRunners = null;
	}

	dispose(): void {
		this.#unwatchRunners();
		this.agents.dispose();
		this.repos.dispose();
	}

	async #createOrg(): Promise<boolean> {
		if (this.org) return true;
		const name = this.name.trim();
		if (!name) return this.#fail("Give the organization a name.");
		if (!SLUG.test(this.slug)) return this.#fail("Use lowercase letters, numbers and dashes for the URL.");
		const org = await this.orgState.createOrg(name, this.slug);
		if (!org) return this.#fail(this.orgState.error);
		this.name = org.name;
		this.slug = org.slug;
		this.retention = String(org.retentionDays);
		// The new org must show up in the switcher and in `/app`.
		await auth.refresh();
		return true;
	}

	async #saveStorage(): Promise<boolean> {
		const org = this.org;
		if (!org) return false;
		const retentionDays = toRetention(this.retention);
		if (retentionDays === org.retentionDays) return true;
		if (await this.orgState.update({ retentionDays })) return true;
		return this.#fail(this.orgState.error);
	}

	async addInvite(): Promise<void> {
		const email = this.inviteEmail.trim();
		if (!email || this.busy) return;
		this.busy = true;
		this.error = null;
		const created = await this.orgState.invite(email, this.inviteRole);
		this.busy = false;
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
		const created = await this.orgState.invite(undefined, this.inviteRole);
		this.busy = false;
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
