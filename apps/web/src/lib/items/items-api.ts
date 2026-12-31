/**
 * The Items app's systems on the API and the realtime topics. Route pages hand these to `ItemsListState`,
 * `ItemPageState` and `ItemChanges`; components never import them.
 */
import type { CrewOverview, Item, ItemList, ItemLookup, WorkspaceUsage } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { AppsView } from "#lib/apps/apps.svelte.ts";
import { ChatRegistry } from "#lib/chat/chat.svelte.ts";
import { WorktreeGit } from "#lib/code/git.svelte.ts";
import { ConflictsState } from "#lib/conflicts/conflicts.svelte.ts";
import { ConflictReview } from "#lib/conflicts/review.svelte.ts";
import { DiffReview } from "#lib/project/diff-review.svelte.ts";
import { projectPreviews } from "#lib/container/previews.svelte.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { TerminalList } from "#lib/terminal/list.svelte.ts";
import { ItemChanges } from "./changes.svelte.ts";
import type { ItemContainer, ItemPageDeps, ItemTools } from "./item.svelte.ts";
import type { ItemLabelsDeps } from "./item-labels.svelte.ts";
import type { ItemReposDeps, RepoChoice } from "./item-repos.svelte.ts";
import type { ItemsDeps } from "./items.svelte.ts";

const ITEM_EVENTS = ["item.created", "item.changed", "item.moved", "item.deleted", "item.relation", "queue.changed"] as const;

const storage = () => (typeof localStorage === "undefined" ? null : localStorage);

type Toast = (text: string, tone?: "default" | "error") => void;

export function httpItems(extra: Pick<ItemsDeps, "undo" | "toast">): ItemsDeps {
	return {
		...extra,
		storage: storage(),
		async list(scope, query) {
			const q = { ...query } as Record<string, string | number | undefined>;
			if (scope.project) return (await unwrap(api.GET("/v1/projects/{project}/items", { params: { path: { project: scope.project }, query: q } }))) as ItemList;
			return (await unwrap(api.GET("/v1/orgs/{org}/items", { params: { path: { org: scope.org }, query: q } }))) as ItemList;
		},
		create: async (project, body) => (await unwrap(api.POST("/v1/projects/{project}/items", { params: { path: { project } }, body }))) as Item,
		move: async (id, status) => (await unwrap(api.POST("/v1/items/{id}/move", { params: { path: { id } }, body: { status } }))) as Item,
		remove: async (id) => (await unwrap(api.DELETE("/v1/items/{id}", { params: { path: { id } } }))) as Item,
		restore: async (id) => (await unwrap(api.POST("/v1/items/{id}/restore", { params: { path: { id } } }))) as Item,
		follow: (project, onchange) => subscribeTopic("project", project, ITEM_EVENTS, () => onchange()),
	};
}

/** An item's own repositories (`ItemRepos`): the project's mounted ones, a new one, and the item's choice. */
export function httpItemRepos(toast?: Toast): ItemReposDeps {
	const choice = (repo: { id: string; fullName: string; slug: string }): RepoChoice => ({ id: repo.id, fullName: repo.fullName, slug: repo.slug });
	return {
		mounted: async (ws) => (await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws } } }))).repos.map((m) => choice(m.repo)),
		async create(org, ws, name) {
			const repo = await unwrap(api.POST("/v1/orgs/{org}/repos/new", { params: { path: { org } }, body: { name, private: true } }));
			await unwrap(api.POST("/v1/workspaces/{ws}/repos", { params: { path: { ws } }, body: { repoId: repo.id } }));
			return choice(repo);
		},
		save: async (id, repoIds) => (await unwrap(api.PATCH("/v1/items/{id}", { params: { path: { id } }, body: { repoIds } }))) as Item,
		toast,
	};
}

/** An item's labels (`ItemLabels`): the org's and the project's, a new one, and the item's set. */
export function httpItemLabels(toast?: Toast): ItemLabelsDeps {
	return {
		list: async (org, project) => (await unwrap(api.GET("/v1/orgs/{org}/labels", { params: { path: { org }, query: { project } } }))).labels,
		create: async (org, body) => await unwrap(api.POST("/v1/orgs/{org}/labels", { params: { path: { org } }, body })),
		save: async (id, labelIds) => (await unwrap(api.PATCH("/v1/items/{id}", { params: { path: { id } }, body: { labelIds } }))) as Item,
		toast,
	};
}

export function httpItemPage(extra: Pick<ItemPageDeps, "undo" | "toast">): ItemPageDeps {
	const items = httpItems({});
	return {
		...extra,
		lookup: async (org, ref, project) => (await unwrap(api.GET("/v1/orgs/{org}/items/{ref}", { params: { path: { org, ref }, query: project ? { project } : {} } }))) as ItemLookup,
		container: async (id) => (await unwrap(api.GET("/v1/containers/{id}", { params: { path: { id } } }))) as ItemContainer,
		patch: async (id, body) => (await unwrap(api.PATCH("/v1/items/{id}", { params: { path: { id } }, body }))) as Item,
		renameContainer: (id, title) => unwrap(api.PATCH("/v1/containers/{id}", { params: { path: { id } }, body: { title } })),
		reopenContainer: (id) => unwrap(api.POST("/v1/containers/{id}/reopen", { params: { path: { id } } })),
		move: items.move,
		remove: items.remove,
		restore: items.restore,
		usage: async (ws) => (await unwrap(api.GET("/v1/workspaces/{ws}/usage", { params: { path: { ws } } }))) as WorkspaceUsage,
		crew: async (id) => (await unwrap(api.GET("/v1/containers/{id}/crew", { params: { path: { id } } }))) as CrewOverview,
		follow: (project, itemId, onchange) =>
			subscribeTopic("project", project, ITEM_EVENTS, (event) => {
				const payload = event.payload as { id?: string; itemId?: string } | undefined;
				if (!payload || payload.id === itemId || payload.itemId === itemId || event.name === "queue.changed") onchange();
			}),
	};
}

type User = () => { id: string; name: string } | null;

/**
 * Sends to my chat in the item's box, naming the comment threads it carries so they are marked sent (W15 "Send to
 * agent"): the turn is queued there with the threads when the agent is busy.
 */
function boxChat(projectId: string, runId: string, user: User) {
	let registry: ChatRegistry | null = null;
	return async (text: string, threadIds: string[]): Promise<boolean> => {
		registry ??= new ChatRegistry({ workspaceId: () => projectId, user: () => user() ?? { id: "", name: "" } });
		const tabs = registry.tabs(runId);
		if (!tabs.loaded) await tabs.load();
		if (!tabs.mineId) return false;
		return registry.controller(tabs.mineId, runId).send(text, threadIds.length ? { commentThreads: threadIds } : {});
	};
}

/** The tabs' systems for a container: Changes (its worktrees' git, comments on lines, conflicts), Preview (apps and ports), Terminals. */
export function itemTools(toast: Toast, user: User = () => (auth.user ? { id: auth.user.id, name: auth.user.name } : null)): ItemTools<WorktreeGit, AppsView, ReturnType<typeof projectPreviews>, TerminalList> {
	return {
		changes: (container) => {
			const conflicts = new ConflictsState(container.workspaceId);
			return new ItemChanges({
				storage: storage(),
				review: new DiffReview({
					workspaceId: container.workspaceId,
					container: { id: container.id, slug: container.slug },
					agent: () => "The agent",
					ask: boxChat(container.workspaceId, container.id, user),
					toast,
					me: () => user()?.id,
				}),
				conflicts: {
					list: () => conflicts.list.filter((conflict) => conflict.container === container.slug),
					open: (id, onresolved) => new ConflictReview(container.workspaceId, id, { onresolved: () => (toast("Conflict resolved"), onresolved()) }),
					start: () => conflicts.start(),
				},
				repos: () => container.repos.map((repo) => ({ ...repo })),
				git: (repo) => {
					const full = container.repos.find((r) => r.linkId === repo.linkId)!;
					return new WorktreeGit({ workspaceId: container.workspaceId, container: { slug: container.slug, title: container.title }, repo: full, toast });
				},
			});
		},
		apps: (container) => new AppsView({ containerId: container.id, workspaceId: container.workspaceId, toast }),
		previews: (container) => projectPreviews(container.id),
		terminals: (container) => new TerminalList(container.workspaceId, container.slug),
	};
}
