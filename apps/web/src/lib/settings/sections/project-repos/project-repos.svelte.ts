/**
 * Project → Repos: the project's repositories (main repo first, a fork's parent, the connection agents push as, who
 * can edit), adding one (from the org's, from GitHub, or a public one by name), the project's "Edit only with own
 * GitHub access" default with a per-repo override and the open requests for access, and how new work checks them
 * out. The project's workspace has the project's id. The section's system; the clone list, branch change and removal
 * come from `WorkspaceRepositories`.
 */
import { untrack } from "svelte";
import type { components } from "@yard/shared/client";
import { canEditWorkspace } from "@yard/shared";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import type { SectionContext } from "../../registry.ts";
import { WorkspaceRepositories, type WorkspaceRepo } from "../../repositories.svelte.ts";

export type { WorkspaceRepo };
type Workspace = components["schemas"]["Workspace"];
type GithubRepo = components["schemas"]["GithubRepo"];
type GithubConnection = components["schemas"]["GithubConnection"];
type AccessRequest = components["schemas"]["RepoAccessRequest"];
/** Until codegen picks up the project's own "Edit only with own GitHub access" field. */
type ProjectWorkspace = Workspace & { editRequiresOwnAccess?: boolean };

export const PUBLIC_MODES = [
	{ value: "read_only", label: "Read only", sub: "Pulled once a day. Agents read it, nobody pushes." },
	{ value: "contribute", label: "Contribute", sub: "Forked to your GitHub account; pull requests open on the original." },
];

const FULL_NAME = /^[\w.-]+\/[\w.-]+$/;

/** "owner/name" out of what was typed: a GitHub URL, `github.com/owner/name`, or the name itself. */
export function fullNameOf(text: string): string {
	return text
		.trim()
		.replace(/^https?:\/\//, "")
		.replace(/^(www\.)?github\.com\//, "")
		.replace(/\.git$/, "")
		.replace(/\/+$/, "");
}

/** Whether agents push only for people whose own GitHub account can write, this repo's override first. */
export const needsOwnAccess = (entry: WorkspaceRepo, projectDefault: boolean): boolean => entry.editRequiresOwnAccess ?? projectDefault;

/** The "Who can edit" cell. */
export function whoCanEdit(entry: WorkspaceRepo, projectDefault: boolean): string {
	const mode = entry.mode ?? (entry.readOnly ? "read_only" : "edit");
	if (mode === "read_only") return "Nobody: read only";
	if (mode === "contribute") return entry.forkFullName ? `Through the fork ${entry.forkFullName}` : "Through a fork";
	return needsOwnAccess(entry, projectDefault) ? "People with their own GitHub access" : "Every project editor";
}

export class ProjectReposSystem {
	list = $state.raw<WorkspaceRepositories | null>(null);
	workspace = $state.raw<ProjectWorkspace | null>(null);
	/** GitHub repositories the caller can connect (from their accounts and the org's app). Null while listed. */
	available = $state.raw<GithubRepo[] | null>(null);
	connections = $state.raw<GithubConnection[]>([]);
	manageUrl = $state<string | null>(null);
	requests = $state.raw<AccessRequest[]>([]);
	project = $state<SectionContext["project"]>(null);
	/** What is being saved: a repo id, a full name being added, or a setting's name. */
	busy = $state<string | null>(null);
	/** The public repo form. */
	publicName = $state(""); // ui-state: the field
	publicMode = $state<"read_only" | "contribute">("read_only"); // ui-state: the choice
	publicError = $state<string | null>(null);
	/** The repo whose connection is being chosen. */
	choosingConnection = $state.raw<WorkspaceRepo | null>(null);
	#stop: (() => void) | null = null;

	constructor(readonly orgState: OrgState) {}

	get org(): string {
		return this.orgState.org?.id ?? "";
	}
	get me(): string | null {
		return auth.user?.id ?? null;
	}
	get canEdit(): boolean {
		return canEditWorkspace(this.workspace?.role ?? null);
	}
	get isOwner(): boolean {
		const orgRole = this.orgState.org?.role;
		return this.workspace?.role === "owner" || orgRole === "owner" || orgRole === "admin";
	}
	get projectDefault(): boolean {
		return this.workspace?.editRequiresOwnAccess ?? false;
	}
	/** Main repo first, then by name. */
	get repos(): WorkspaceRepo[] {
		return [...(this.list?.repos ?? [])].sort((a, b) => Number(b.isMain ?? false) - Number(a.isMain ?? false) || a.repo.fullName.localeCompare(b.repo.fullName));
	}
	/** GitHub repositories not connected to the org yet; the org's connected ones are `list.others`. */
	get fromGithub(): GithubRepo[] {
		const have = new Set([...(this.list?.repos ?? []).map((e) => e.repo.fullName), ...(this.list?.others ?? []).map((r) => r.fullName)]);
		return (this.available ?? []).filter((r) => !r.connected && !have.has(r.fullName));
	}
	get openRequests(): AccessRequest[] {
		return this.requests.filter((r) => r.state === "open");
	}
	get filesHref(): string {
		return `/${this.orgState.org?.slug ?? ""}/${this.project?.slug ?? "all"}/files`;
	}

	/** "Added with @login", "Pushes as the person who asks", or the public pull. */
	connectionText(entry: WorkspaceRepo): string {
		if ((entry.mode ?? (entry.readOnly ? "read_only" : "edit")) === "read_only") return "Read only, pulled daily";
		if (!entry.connectionId) return "Pushes as the person who asks";
		const mine = this.connections.find((c) => c.id === entry.connectionId);
		return mine ? `Pushes as @${mine.login}` : "Pushes as a member's account";
	}

	/** The project in scope: the page's project list may load after the system is made, so the section hands it on. */
	useProject = (project: SectionContext["project"]) => {
		if (project?.id === this.project?.id) return;
		this.#stop?.();
		this.project = project;
		this.workspace = null;
		if (!project || !this.org) return void (this.list = null);
		const list = new WorkspaceRepositories(project.id, this.org);
		this.list = list;
		this.#stop = list.watch();
		untrack(() => void this.load());
	};

	dispose = () => {
		this.#stop?.();
		this.#stop = null;
	};

	load = async () => {
		const ws = this.project?.id;
		if (!ws || !this.list) return;
		await Promise.all([
			this.list.load(),
			unwrap(api.GET("/v1/workspaces/{ws}", { params: { path: { ws } } }))
				.then((w) => (this.workspace = w))
				.catch(() => {}),
			unwrap(api.GET("/v1/github/connections"))
				.then((c) => ((this.connections = c.connections), (this.manageUrl = c.manageUrl)))
				.catch(() => {}),
			unwrap(api.GET("/v1/workspaces/{ws}/repo-access-requests", { params: { path: { ws } } }))
				.then((r) => (this.requests = r.requests))
				.catch(() => {}),
			unwrap(api.GET("/v1/orgs/{org}/github/repos", { params: { path: { org: this.org }, query: {} } }))
				.then((r) => (this.available = r.repos))
				.catch(() => (this.available = [])),
		]);
	};

	async #run(key: string, act: () => Promise<unknown>, done: string): Promise<boolean> {
		if (this.busy) return false;
		this.busy = key;
		try {
			await act();
			toasts.show(done);
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	#settings(entry: WorkspaceRepo, body: components["schemas"]["SetProjectRepoBody"], done: string) {
		const ws = this.project!.id;
		return this.#run(entry.repo.id, async () => {
			await unwrap(api.PUT("/v1/workspaces/{ws}/repos/{id}/settings", { params: { path: { ws, id: entry.repo.id } }, body }));
			await this.list?.load();
		}, done);
	}

	makeMain = (entry: WorkspaceRepo) => this.#settings(entry, { isMain: true }, `${entry.repo.fullName} is the main repo`);
	setOwnAccess = (entry: WorkspaceRepo, on: boolean | null) =>
		this.#settings(entry, { editRequiresOwnAccess: on }, on === null ? `${entry.repo.fullName} follows the project` : on ? `Only people with their own GitHub access edit ${entry.repo.fullName}` : `Every project editor edits ${entry.repo.fullName}`);
	setReadOnly = (entry: WorkspaceRepo, readOnly: boolean) => this.#settings(entry, { mode: readOnly ? "read_only" : "edit" }, readOnly ? `${entry.repo.fullName} is read only` : `${entry.repo.fullName} can be edited`);
	setConnection = async (entry: WorkspaceRepo, connectionId: string | null) => {
		if (await this.#settings(entry, { connectionId }, "Connection changed")) this.choosingConnection = null;
	};

	/** Patches the project's own settings: the access default and how new work checks repos out. */
	#patch(key: string, body: Record<string, unknown>, done: string) {
		const ws = this.project!.id;
		return this.#run(key, async () => {
			this.workspace = await unwrap(api.PATCH("/v1/workspaces/{ws}", { params: { path: { ws } }, body: body as components["schemas"]["UpdateWorkspaceBody"] }));
		}, done);
	}
	setProjectDefault = (on: boolean) => this.#patch("default", { editRequiresOwnAccess: on }, on ? "Agents push only for people with their own GitHub access" : "Agents push for every project editor");
	setWorktrees = (on: boolean) => this.#patch("checkout", { checkoutMode: on ? "worktree" : "direct" }, on ? "New work gets its own worktree" : "New work uses each repo's own checkout");
	setCleanup = (on: boolean) => this.#patch("cleanup", { deleteWorktreesWhenDone: on }, on ? "Worktrees are deleted when their work is done" : "Worktrees are kept when their work is done");

	/** Adds one of the org's connected repositories. */
	addOrgRepo = (repoId: string, fullName: string) =>
		this.#run(fullName, async () => {
			if (!(await this.list!.add(repoId))) throw new Error(this.list!.error ?? "Could not add the repo");
		}, `Added ${fullName}`);

	/** Connects a GitHub repository to the org, then adds it. */
	addGithubRepo = (fullName: string) => {
		const ws = this.project!.id;
		return this.#run(fullName, async () => {
			const repo = await unwrap(api.POST("/v1/orgs/{org}/repos", { params: { path: { org: this.org } }, body: { fullName } }));
			await unwrap(api.POST("/v1/workspaces/{ws}/repos", { params: { path: { ws } }, body: { repoId: repo.id } }));
			await this.load();
		}, `Added ${fullName}`);
	};

	get publicValid(): boolean {
		return FULL_NAME.test(fullNameOf(this.publicName));
	}

	/** A public repo by name: read only (no GitHub connection needed), or forked to the caller's account. */
	addPublic = async () => {
		const fullName = fullNameOf(this.publicName);
		if (!FULL_NAME.test(fullName)) return void (this.publicError = "A GitHub repo, like owner/name or its URL");
		this.publicError = null;
		const ws = this.project!.id;
		const contribute = this.publicMode === "contribute";
		const ok = await this.#run(fullName, async () => {
			if (contribute) await unwrap(api.POST("/v1/workspaces/{ws}/repos/contribute", { params: { path: { ws } }, body: { fullName } }));
			else {
				const repo = await unwrap(api.POST("/v1/orgs/{org}/repos/public", { params: { path: { org: this.org } }, body: { fullName } }));
				await unwrap(api.POST("/v1/workspaces/{ws}/repos", { params: { path: { ws } }, body: { repoId: repo.id, mode: "read_only" } }));
			}
			await this.load();
		}, contribute ? `Forked ${fullName} and added the fork` : `Added ${fullName}, read only`);
		if (ok) this.publicName = "";
	};

	resolveRequest = (request: AccessRequest, state: "granted" | "dismissed") => {
		const ws = this.project!.id;
		return this.#run(request.id, async () => {
			await unwrap(api.PUT("/v1/workspaces/{ws}/repo-access-requests/{rid}", { params: { path: { ws, rid: request.id } }, body: { state } }));
			this.requests = this.requests.filter((r) => r.id !== request.id);
		}, state === "granted" ? `Marked ${request.user.name}'s access as given` : "Request dismissed");
	};

	remind = (request: AccessRequest) => {
		const ws = this.project!.id;
		return this.#run(request.id, async () => {
			const after = await unwrap(api.POST("/v1/workspaces/{ws}/repo-access-requests/{rid}/remind", { params: { path: { ws, rid: request.id } } }));
			this.requests = this.requests.map((r) => (r.id === after.id ? after : r));
		}, "The owners were reminded");
	};

	askAccess = (entry: WorkspaceRepo) => {
		const ws = this.project!.id;
		return this.#run(entry.repo.id, async () => {
			const made = await unwrap(api.POST("/v1/workspaces/{ws}/repos/{id}/access-request", { params: { path: { ws, id: entry.repo.id } } }));
			this.requests = [...this.requests.filter((r) => r.id !== made.id), made];
		}, "The project's owners were asked");
	};

	/** The caller's own open request for a repo, if any. */
	myRequest(entry: WorkspaceRepo, me: string | null): AccessRequest | undefined {
		return this.openRequests.find((r) => r.repoId === entry.repo.id && r.user.id === me);
	}
}

export const create = (ctx: SectionContext) => new ProjectReposSystem(ctx.orgState);
