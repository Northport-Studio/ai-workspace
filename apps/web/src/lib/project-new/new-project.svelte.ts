/**
 * New project's system (plan O5): what the dialog offers (the org's templates, machines, repos and secret names, and
 * the caller's own agent accounts), the draft the person fills in, and Create project
 * (`POST /v1/orgs/{org}/projects`). A taken key answers 409 `key_taken`: the key field says so and offers the free one.
 */
import type { AgentAccount, CreateProjectResult, ProjectPart, ProjectTemplate, Repo, SecretNameView } from "@yard/shared/contract";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import type { Runner } from "#lib/state/runners.svelte.ts";
import { blankDraft, blocker, deriveKey, keyProblem, STEPS, suggestedKey, toggle, toInput, withTemplate, type Draft, type Grants, type Step } from "./new-project.ts";

export interface NewProjectSources {
	templates: ProjectTemplate[];
	runners: Runner[];
	accounts: AgentAccount[];
	secrets: SecretNameView[];
	repos: Repo[];
	/** Keys the org's projects have: the key field warns before the server does. */
	takenKeys: string[];
}

export const EMPTY_SOURCES: NewProjectSources = { templates: [], runners: [], accounts: [], secrets: [], repos: [], takenKeys: [] };

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export class NewProjectState {
	sources = $state.raw<NewProjectSources>(EMPTY_SOURCES);
	loading = $state(false);
	loaded = $state(false);
	loadError = $state<string | null>(null);
	draft = $state.raw<Draft>(blankDraft(null));
	/** The person typed the key: the name no longer changes it. */
	keyEdited = $state(false);
	/** The server said the key is taken (a stale list, or a race): its message, with the free key. */
	keyTaken = $state<string | null>(null);
	busy = $state(false);
	createError = $state<string | null>(null);
	/** The phone sheet's step. */
	step = $state<Step>("basics");

	readonly #org: () => string | undefined;

	constructor(org: () => string | undefined, sources?: NewProjectSources) {
		this.#org = org;
		if (sources) this.#use(sources);
	}

	get template(): ProjectTemplate | null {
		return this.sources.templates.find((t) => t.id === this.draft.templateId) ?? null;
	}

	get online(): Runner[] {
		return this.sources.runners.filter((r) => r.online);
	}

	get keyError(): string | null {
		return this.keyTaken ?? keyProblem(this.draft.key, new Set(this.sources.takenKeys));
	}

	get blocker(): string | null {
		return blocker(this.draft, this.keyError);
	}

	/** Loads what the dialog offers; a part that fails leaves its list empty and says so once. */
	async load(templateSlug?: string): Promise<void> {
		const org = this.#org();
		if (!org) return;
		this.loading = true;
		this.loadError = null;
		const path = { params: { path: { org } } };
		const settled = await Promise.allSettled([
			unwrap(api.GET("/v1/orgs/{org}/project-templates", path)),
			unwrap(api.GET("/v1/orgs/{org}/runners", path)),
			unwrap(api.GET("/v1/agent-accounts")),
			unwrap(api.GET("/v1/orgs/{org}/secret-names", { params: { path: { org }, query: {} } })),
			unwrap(api.GET("/v1/orgs/{org}/repos", path)),
			unwrap(api.GET("/v1/orgs/{org}/projects", path)),
		]);
		const [templates, runners, accounts, secrets, repos, projects] = settled;
		const value = <T>(r: PromiseSettledResult<T>): T | null => (r.status === "fulfilled" ? r.value : null);
		const failed = settled.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
		this.loadError = failed ? message(failed.reason, "Part of what a project can use did not load") : null;
		this.#use({
			templates: value(templates)?.templates ?? [],
			runners: (value(runners) as { runners?: Runner[] } | null)?.runners ?? [],
			accounts: value(accounts)?.accounts ?? [],
			secrets: (value(secrets)?.names ?? []).filter((s) => s.projectId === null),
			repos: value(repos)?.repos ?? [],
			takenKeys: (value(projects)?.projects ?? []).map((p) => p.key).filter((k): k is string => !!k),
		});
		if (templateSlug) {
			const t = this.sources.templates.find((x) => x.slug === templateSlug || x.id === templateSlug);
			if (t) this.setTemplate(t.id);
		}
		this.loading = false;
		this.loaded = true;
	}

	#use(sources: NewProjectSources): void {
		this.sources = sources;
		const runner = sources.runners.find((r) => r.online) ?? null;
		const accounts = sources.accounts.filter((a) => a.status === "active" && a.isActive).map((a) => a.id);
		this.draft = { ...blankDraft(runner?.id ?? null, accounts), repos: sources.repos.map((r) => ({ repoId: r.id, name: r.slug, fullName: r.fullName, defaultBranch: r.defaultBranch, attached: false, branch: "" })) };
		this.keyEdited = false;
		this.keyTaken = null;
		this.createError = null;
		this.step = "basics";
	}

	/** Starts over with a blank project. */
	reset(): void {
		this.#use(this.sources);
	}

	setName(name: string): void {
		this.draft = { ...this.draft, name, key: this.keyEdited ? this.draft.key : name.trim() ? deriveKey(name) : "" };
		if (!this.keyEdited) this.keyTaken = null;
	}

	setKey(key: string): void {
		const next = key.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
		this.keyEdited = next !== "";
		this.keyTaken = null;
		this.draft = { ...this.draft, key: next || (this.draft.name.trim() ? deriveKey(this.draft.name) : "") };
	}

	setTemplate(id: string | null): void {
		const template = this.sources.templates.find((t) => t.id === id) ?? null;
		const next = withTemplate(this.draft, template);
		// A template's worktree repos are attached when the org has a repo of that name.
		const wanted = new Set((template?.repos ?? []).filter((r) => r.kind === "worktree").map((r) => (r.name ?? "").toLowerCase()));
		this.draft = { ...next, repos: next.repos.map((r) => (wanted.size && wanted.has(r.name.toLowerCase()) ? { ...r, attached: true, branch: template?.repos.find((x) => (x.name ?? "").toLowerCase() === r.name.toLowerCase())?.base ?? r.branch } : r)) };
	}

	setPart(part: ProjectPart, on: boolean): void {
		this.draft = { ...this.draft, parts: toggle(this.draft.parts, part, on) };
	}

	setRunner(id: string): void {
		this.draft = { ...this.draft, runnerId: id };
	}

	attach(repoId: string, on: boolean): void {
		this.draft = { ...this.draft, repos: this.draft.repos.map((r) => (r.repoId === repoId ? { ...r, attached: on } : r)) };
	}

	setBranch(repoId: string, branch: string): void {
		this.draft = { ...this.draft, repos: this.draft.repos.map((r) => (r.repoId === repoId ? { ...r, branch } : r)) };
	}

	grant(kind: keyof Grants, id: string, on: boolean): void {
		this.draft = { ...this.draft, grants: { ...this.draft.grants, [kind]: toggle(this.draft.grants[kind], id, on) } };
	}

	go(step: Step): void {
		this.step = step;
	}

	next(): void {
		this.step = STEPS[Math.min(STEPS.indexOf(this.step) + 1, STEPS.length - 1)]!;
	}

	back(): void {
		this.step = STEPS[Math.max(STEPS.indexOf(this.step) - 1, 0)]!;
	}

	/** Creates the project. Resolves to the result, or null when it was refused (the dialog says why). */
	async create(): Promise<CreateProjectResult | null> {
		const org = this.#org();
		if (!org || this.busy || this.blocker) return null;
		this.busy = true;
		this.createError = null;
		try {
			return await unwrap(api.POST("/v1/orgs/{org}/projects", { params: { path: { org } }, body: toInput(this.draft) }));
		} catch (e) {
			if (e instanceof ApiRequestError && e.code === "key_taken") {
				this.keyTaken = e.message;
				const free = suggestedKey(e.message);
				if (free) this.sources = { ...this.sources, takenKeys: [...this.sources.takenKeys, this.draft.key] };
				this.step = "basics";
			} else this.createError = message(e, "The project was not created");
			return null;
		} finally {
			this.busy = false;
		}
	}

	/** Takes the key the server said is free. */
	useSuggested(): void {
		const free = this.keyTaken ? suggestedKey(this.keyTaken) : null;
		if (!free) return;
		this.keyTaken = null;
		this.keyEdited = true;
		this.draft = { ...this.draft, key: free };
	}
}
