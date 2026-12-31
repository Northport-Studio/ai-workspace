/**
 * The Files column's "Yard objects · in <project>/.yard" (A6): how many docs, prototypes, items and automations the
 * project keeps as bundles (`GET /v1/projects/{project}/objects`), and its latest items as rows to drop files on to
 * attach them (`GET /v1/projects/{project}/items`). Read once per project; `load` again after a change.
 */
import type { ObjectSummary } from "@yard/shared/contract";
import type { BundleKind } from "@yard/shared/objects";
import type { IconName } from "@yard/shared/ui/icons.ts";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { filesApi } from "./client.ts";

export interface ProjectObjectsClient {
	objects(project: string): Promise<ObjectSummary[]>;
	items(project: string, q: string): Promise<{ id: string; key: string; title: string }[]>;
}

const viaApi: ProjectObjectsClient = {
	objects: async (project) => (await unwrap(api.GET("/v1/projects/{project}/objects", { params: { path: { project } } }))).objects,
	items: (project, q) => filesApi.items(project, q),
};

/** One kind of object in the column: a typed folder that opens its app. */
export interface ObjectGroup {
	kind: BundleKind | "repo";
	/** The folder's name as Files shows it in `.yard`: `docs`, `prototypes`. */
	label: string;
	/** Pane's `data-type` for `.p-bundle`. */
	type: string;
	icon: IconName;
	count: number;
	href: string;
}

const GROUPS: { kind: BundleKind | "repo"; label: string; type: string; icon: IconName; app: string }[] = [
	{ kind: "doc", label: "docs", type: "doc", icon: "file-text", app: "docs" },
	{ kind: "proto", label: "prototypes", type: "proto", icon: "frame", app: "prototypes" },
	{ kind: "item", label: "items", type: "item", icon: "circle-dot", app: "items" },
	{ kind: "flow", label: "automations", type: "flow", icon: "workflow", app: "automations" },
	{ kind: "repo", label: "repos", type: "repo", icon: "git-branch", app: "" },
];

/**
 * The column's typed folders with their counts: docs, prototypes, items and automations from the objects, repos from
 * the project's repositories. `appHref` names each app's page; `reposHref` where repos open (Files' `repos/`).
 */
export function objectGroups(objects: readonly (Pick<ObjectSummary, "bundleKind" | "deleted"> & { archived?: boolean })[], repos: number, appHref: (app: string) => string, reposHref: string): ObjectGroup[] {
	const counts = new Map<string, number>();
	for (const o of objects) if (!o.deleted && !o.archived) counts.set(o.bundleKind, (counts.get(o.bundleKind) ?? 0) + 1);
	return GROUPS.map((g) => ({ kind: g.kind, label: g.label, type: g.type, icon: g.icon, count: g.kind === "repo" ? repos : (counts.get(g.kind) ?? 0), href: g.kind === "repo" ? reposHref : appHref(g.app) }));
}

/** The items the column lists to drop files on: the latest few. */
export const SIDE_ITEMS = 5;

export class ProjectObjects {
	objects = $state.raw<ObjectSummary[]>([]);
	items = $state.raw<{ id: string; key: string; title: string }[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);

	readonly #client: ProjectObjectsClient;
	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		deps: { client?: ProjectObjectsClient } = {},
	) {
		this.#client = deps.client ?? viaApi;
	}

	async load(): Promise<void> {
		const project = this.project();
		const seq = ++this.#seq;
		if (!project) {
			this.objects = [];
			this.items = [];
			this.loaded = false;
			return;
		}
		try {
			const [objects, items] = await Promise.all([this.#client.objects(project), this.#client.items(project, "").catch(() => [])]);
			if (seq !== this.#seq) return;
			this.objects = objects;
			this.items = items.slice(0, SIDE_ITEMS);
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}
}
