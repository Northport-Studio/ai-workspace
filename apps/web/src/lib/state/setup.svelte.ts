import { slugify } from "@yard/shared";
import { api, unwrap } from "#lib/api.ts";
import { AgentAccountsState, type AgentProvider } from "./agent-accounts.svelte.ts";
import { auth } from "./auth.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { OrgState } from "./orgs.svelte.ts";
import { RunnersState } from "./runners.svelte.ts";

/**
 * New organization (`/setup`, docs/public/getting-started.md): Organization → This computer → Agent, then the first
 * project opens. Nothing else is needed to start: no GitHub, no hosting, no cloud. Repos, hosting, backups and
 * integrations are turned on later, each from its one settings section.
 * The computer comes before the agent because signing in to an agent runs on a computer.
 */
export const SETUP_STEPS = ["Organization", "This computer", "Agent"];

export const STEP = { org: 0, computer: 1, agent: 2 } as const;

/** Where the wizard was when the browser left for GitHub (settings → GitHub app sends it back here). */
const STEP_KEY = "yard.setup.step";
const ORG_KEY = "yard.setup.org";
/** Where the wizard is once the organization exists, so a reload (or a new tab) does not start it over. */
const PROGRESS_KEY = "yard.setup.progress";
/** While no computer of its own is online, the list is read this often too, in case a `runner.status` event was missed. */
const RUNNER_POLL_MS = 5_000;

export interface SetupProgress {
	org: string;
	step: number;
	/** Who it belongs to: another person signed in on the same browser does not pick it up. */
	user: string | null;
	/** The first project's name, kept until it is made at the end. */
	project?: string;
}

/** The setup this browser left part-way for this person, if any. */
export function savedProgress(user: string | null): SetupProgress | null {
	try {
		const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(PROGRESS_KEY);
		const parsed = raw ? (JSON.parse(raw) as Partial<SetupProgress>) : null;
		if (!parsed || typeof parsed.org !== "string" || !parsed.org) return null;
		const step = Number(parsed.step);
		if (!Number.isInteger(step) || step < 0 || step >= SETUP_STEPS.length) return null;
		if ((parsed.user ?? null) !== user) return null;
		return { org: parsed.org, step, user, ...(typeof parsed.project === "string" ? { project: parsed.project } : {}) };
	} catch {
		return null;
	}
}

export function saveProgress(progress: SetupProgress | null): void {
	try {
		if (progress) localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
		else localStorage.removeItem(PROGRESS_KEY);
	} catch {
		// Kept for this visit only.
	}
}

/** The setup that is waiting for GitHub to send the browser back, if any. */
export function pendingSetup(): { step: number; org: string } | null {
	if (typeof sessionStorage === "undefined") return null;
	const step = Number(sessionStorage.getItem(STEP_KEY));
	const org = sessionStorage.getItem(ORG_KEY);
	return org && Number.isInteger(step) && step > 0 && step < SETUP_STEPS.length ? { step, org } : null;
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SLUG_MAX = 40;
const PROJECT_MAX = 60;

/** The new-organization flow. One instance per visit to `/setup`. */
export class SetupWizard {
	step = $state(0);
	busy = $state(false);
	error = $state<string | null>(null);

	// Organization step: its name, its URL and the first project's name.
	name = $state("");
	slug = $state("");
	#slugEdited = false;
	projectName = $state("");

	readonly orgState = new OrgState();
	readonly runners = new RunnersState(() => this.org?.id);
	#stopRunners: (() => void) | null = null;
	readonly agents = new AgentAccountsState();

	/** After a reload: the org is being read again before the step shows. */
	resuming = $state(pendingSetup() !== null || savedProgress(auth.user?.id ?? null) !== null);
	/** The poll that backs up the live runner events on the steps that need a computer. */
	#runnerPoll: ReturnType<typeof setInterval> | null = null;

	get org() {
		return this.orgState.org;
	}

	/** The person's own computer (or one of the org's), online: where the first project runs. */
	get computer() {
		return this.runners.online.find((r) => r.kind === "personal") ?? this.runners.online.find((r) => r.kind === "org") ?? null;
	}

	get runnerReady(): boolean {
		return !!this.computer;
	}

	/** At least one agent account is signed in. */
	get agentReady(): boolean {
		return this.agents.accounts.some((a) => a.status === "active");
	}

	/** Continue reads "Skip for now" until the step has what it is for. */
	get skippable(): boolean {
		if (this.step === STEP.computer) return !this.computer;
		if (this.step === STEP.agent) return !this.agentReady;
		return false;
	}

	get isLast(): boolean {
		return this.step === SETUP_STEPS.length - 1;
	}

	/** What the first project is called: the name typed, else one made from the organization's. */
	get firstProjectName(): string {
		return (this.projectName.trim() || `${this.name.trim() || "First"} project`).slice(0, PROJECT_MAX);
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
		const ok = this.step === STEP.org ? await this.#createOrg() : true;
		this.busy = false;
		if (ok) this.#enter(this.step + 1);
	}

	/** Shows a step and reads what it needs. */
	#enter(index: number): void {
		// A sign-in left half-way does not survive leaving the agent step.
		if (this.step === STEP.agent && index !== STEP.agent) void this.agents.cancel();
		this.step = index;
		this.#save();
		if (index === STEP.computer || index === STEP.agent) {
			void this.runners.loadReleases();
			void this.runners.load();
			if (!this.#stopRunners) this.#stopRunners = this.runners.watch();
			if (!this.#runnerPoll)
				this.#runnerPoll = setInterval(() => {
					if (!this.runnerReady) void this.runners.load();
				}, RUNNER_POLL_MS);
		} else this.#unwatchRunners();
		if (index === STEP.agent) void this.agents.load();
	}

	#save(): void {
		if (this.org) saveProgress({ org: this.org.slug, step: this.step, user: auth.user?.id ?? null, project: this.projectName });
	}

	/** Picks the wizard up after a reload once the organization was made. False when there was nothing to resume. */
	async resume(): Promise<boolean> {
		const pending = pendingSetup() ?? savedProgress(auth.user?.id ?? null);
		const project = savedProgress(auth.user?.id ?? null)?.project ?? "";
		this.forget();
		if (!pending) {
			this.resuming = false;
			return false;
		}
		this.resuming = true;
		await this.orgState.load(pending.org);
		const org = this.org;
		if (!org || !this.orgState.isAdmin) {
			// The organization is gone or no longer this person's to set up: start over rather than resume into it.
			saveProgress(null);
			this.resuming = false;
			this.orgState.org = null;
			return false;
		}
		this.name = org.name;
		this.slug = org.slug;
		this.projectName = project;
		this.resuming = false;
		this.#enter(pending.step);
		return true;
	}

	/** Forgets a GitHub round trip an older version of these steps left behind. */
	forget(): void {
		if (typeof sessionStorage === "undefined") return;
		sessionStorage.removeItem(STEP_KEY);
		sessionStorage.removeItem(ORG_KEY);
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
		if (this.#runnerPoll) clearInterval(this.#runnerPoll);
		this.#runnerPoll = null;
	}

	dispose(): void {
		this.#unwatchRunners();
		this.agents.dispose();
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
		// Made: a reload from here on comes back to this organization instead of asking for a new one.
		this.#save();
		// The new org must show up in the switcher and in `/app`.
		await auth.refresh();
		return true;
	}

	/**
	 * Finish: makes the first project on the computer (`POST /v1/orgs/{org}/projects`) and returns its Items, or the
	 * org home when no computer is connected yet (its checklist says what is left). Null with `error` when it failed.
	 */
	async finish(): Promise<string | null> {
		const org = this.org;
		if (!org || this.busy) return null;
		const computer = this.computer;
		if (!computer) {
			saveProgress(null);
			return `/${org.slug}/all`;
		}
		this.busy = true;
		this.error = null;
		try {
			const created = await unwrap(api.POST("/v1/orgs/{org}/projects", { params: { path: { org: org.id } }, body: { name: this.firstProjectName, runnerId: computer.id, repos: [], grants: { machines: [], agentAccounts: [], secrets: [] } } }));
			saveProgress(null);
			return created.project.key ? `/${org.slug}/${created.project.key}/items` : `/${org.slug}/all`;
		} catch (err) {
			this.#fail(errorText(err));
			return null;
		} finally {
			this.busy = false;
		}
	}

	#fail(message: string | null): false {
		this.error = message ?? "Something went wrong.";
		return false;
	}
}
