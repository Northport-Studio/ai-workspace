/**
 * What Everything lists beyond the files (plan 7): the workspace's projects, and the entities `GET /entities` lists
 * (chats, monitors, tasks, folders, charts, and every kind a mod registers, `jira.issue`). Each is a row of the same
 * list as docs and uploads (`FileRow`), so the filters, the sort, the selection bar and the tray treat them all alike.
 *
 * Folders link things without moving them: a folder is a `folder` entity whose `Members` component holds refs, and
 * `?folder=<id>` narrows the list to what it links.
 */
import type { StoredEntity } from "@yard/shared/contract";
import { entityHref, entityKindOf } from "@yard/shared/entity";
import type { IconName, WorkRef } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import type { ContainerDto } from "#lib/state/workspace.svelte.ts";

/** A row Everything adds; the list fills in the rest of `FileRow`. */
export interface ExtraRow {
	key: string;
	kind: "project" | "chat" | "monitor" | "task" | "folder" | "chart" | "entity";
	/** A mod's kind (`jira.issue`): its own filter chip. */
	entityKind?: string;
	title: string;
	href: string;
	icon: IconName;
	by?: string;
	at?: string;
	status?: string;
	/** The project it belongs to, by id: the Project filter. */
	project?: string;
	/** What a chat or a drag takes: null for a thing the composer has no chip for yet (a task, a mod's kind). */
	ref: WorkRef | null;
	/** How a folder or the tray links it: any kind. */
	link: { kind: string; id: string; label: string };
}

/** A folder and what it links. */
export interface Folder {
	id: string;
	title: string;
	refs: { kind: string; id: string; label?: string }[];
	version: number;
}

/** One page of `GET /entities`, and how many pages a load follows (docs are listed too, and skipped here). */
const ENTITY_LIMIT = 200;
const ENTITY_PAGES = 5;

/** The row kinds of the entity kinds Everything has a filter for; a mod's kind is an `entity` row. */
const ROW_KIND: Record<string, ExtraRow["kind"]> = { conversation: "chat", monitor: "monitor", task: "task", folder: "folder" };
/** Listed elsewhere: projects come from the session, docs from the sidebar, files from the tree. */
const LISTED_ELSEWHERE = new Set(["project", "doc", "file", "upload"]);

/**
 * A thing of the store, or one an adapter shows, as a row: its title, its `Status`, and where its kind says it opens
 * (`entityHref`); null for kinds listed elsewhere.
 */
export function rowOfEntity(entity: StoredEntity, base: string): ExtraRow | null {
	const data = (type: string) => entity.components[type]?.data as Record<string, unknown> | undefined;
	const title = String(data("Title")?.text ?? entity.id.slice(entity.id.indexOf(":") + 1));
	const status = data("Status")?.state as string | undefined;
	const at = Object.values(entity.components).reduce((latest, c) => (c.updatedAt > latest ? c.updatedAt : latest), entity.createdAt);
	const preview = data("Preview")?.href as string | undefined;
	const link = { kind: entity.kind, id: entity.id, label: title };
	// A store entity goes to a chat as itself; a folder is a place, not context.
	const ref: WorkRef | null = entity.kind === "folder" ? null : { kind: "entity", id: entity.id, label: title };
	// The project it is in: a project's chat lists it in its `UsedIn`.
	const places = (data("UsedIn")?.places as { key: string }[] | undefined) ?? [];
	const project = (data("Project")?.id as string | undefined) ?? places.find((p) => p.key.startsWith("project:"))?.key.slice("project:".length);
	if (LISTED_ELSEWHERE.has(entity.kind)) return null;
	const href = entityHref(entity.id, base, { preview });
	const rawId = entity.id.slice(entity.id.indexOf(":") + 1);
	switch (data("Chart") ? "chart" : ROW_KIND[entity.kind]) {
		case "chat": {
			const conversationId = String(data("Chat")?.conversationId ?? rawId);
			const chatRef = { kind: "conversation" as const, id: conversationId, label: title };
			return { key: entity.id, kind: "chat", title, href, icon: "message-square", at, status: status === "unread" ? "unread" : undefined, project, ref: chatRef, link: chatRef };
		}
		case "monitor":
			return { key: entity.id, kind: "monitor", title, href, icon: "activity", at, status: data("Status")?.label as string | undefined, ref: { kind: "monitor", id: rawId, label: title }, link };
		case "task":
			return { key: entity.id, kind: "task", title, href, icon: "check", at, status, project, ref, link };
		// A folder opens as Everything narrowed to what it links.
		case "folder":
			return { key: entity.id, kind: "folder", title, href: `${base}/everything?folder=${encodeURIComponent(entity.id)}`, icon: "folder", at, ref, link };
		case "chart":
			return { key: entity.id, kind: "chart", title, href, icon: "activity", at, status: chartStatus(data("Chart"), data("UsedIn")) ?? status, ref, link };
	}
	// A mod's kind (`jira.issue`): its own filter chip. The core's other kinds are shown where they live.
	if (!entity.kind.includes(".")) return null;
	const icon = (entityKindOf(entity.kind)?.icon ?? "puzzle") as IconName;
	return { key: entity.id, kind: "entity", entityKind: entity.kind, title, href, icon, at, status, ref, link };
}

/** What a chart's row says of it: a snapshot and its day, or where it is used ("Used in 3"). */
export function chartStatus(chart: Record<string, unknown> | undefined, usedIn: Record<string, unknown> | undefined): string | undefined {
	const snapshotAt = chart?.snapshotAt;
	if (typeof snapshotAt === "string") return `Snapshot ${snapshotAt.slice(0, 10)}`;
	const places = Array.isArray(usedIn?.places) ? usedIn.places.length : 0;
	return places ? `Used in ${places}` : undefined;
}

/** A mod kind's word for its chip: the registry's label, else `issue` of `jira.issue`. */
export function modKindLabel(kind: string): string {
	const label = entityKindOf(kind)?.label;
	if (label) return label;
	const word = kind.slice(kind.indexOf(".") + 1).replace(/-/g, " ");
	return word.charAt(0).toUpperCase() + word.slice(1) + "s";
}

/** A project as a row. */
export function rowOfProject(container: ContainerDto, base: string): ExtraRow {
	const title = container.title || container.slug;
	const status = container.closedAt ? "closed" : container.status;
	const ref = { kind: "project" as const, id: container.id, label: title };
	return { key: `project:${container.id}`, kind: "project", title, href: entityHref(`project:${container.id}`, base, { projectSlug: () => container.slug }), icon: "layers", by: (container.createdBy as { name?: string } | null)?.name?.split(" ")[0], at: container.updatedAt, status, project: container.id, ref, link: ref };
}


/** The folders and the store's things, loaded once and kept live by `entity.changed`. */
export class EverythingEntities {
	entities = $state.raw<StoredEntity[]>([]);
	loaded = $state(false);
	#off: (() => void) | null = null;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(readonly workspaceId: () => string | undefined) {}

	/** Loads, and listens while on screen. Called from a component's effect. */
	use(): () => void {
		const ws = this.workspaceId();
		if (!ws) return () => undefined;
		this.#off = hub.subscribe(`ws:${ws}`, (event) => event.name === "entity.changed" && this.#soon(), { onReady: () => void this.load() });
		void this.load();
		return () => {
			this.#off?.();
			this.#off = null;
			if (this.#timer) clearTimeout(this.#timer);
		};
	}

	#soon(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.load(), 300);
	}

	async load(): Promise<void> {
		const ws = this.workspaceId();
		if (!ws) return;
		const all: StoredEntity[] = [];
		let cursor: string | undefined;
		for (let page = 0; page < ENTITY_PAGES; page++) {
			const got = await unwrap(api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws }, query: { limit: ENTITY_LIMIT, ...(cursor ? { cursor } : {}) } } })).catch(() => null);
			if (!got) {
				if (page === 0) return void (this.loaded = true);
				break;
			}
			all.push(...(got.entities as StoredEntity[]));
			if (!got.cursor) break;
			cursor = got.cursor;
		}
		this.entities = all;
		this.loaded = true;
	}

	get folders(): Folder[] {
		return this.entities
			.filter((entity) => entity.kind === "folder")
			.map((entity) => {
				const members = entity.components.Members;
				return { id: entity.id, title: String((entity.components.Title?.data as { text?: string } | undefined)?.text ?? "Folder"), refs: (members?.data as Folder["refs"] | undefined) ? ((members!.data as { refs: Folder["refs"] }).refs ?? []) : [], version: members?.version ?? 0 };
			});
	}

	/** A new folder, named; it starts empty. */
	async createFolder(title: string): Promise<string | null> {
		const ws = this.workspaceId();
		if (!ws || !title.trim()) return null;
		const made = await unwrap(api.POST("/v1/workspaces/{ws}/entities", { params: { path: { ws } }, body: { kind: "folder", components: { Title: { text: title.trim() }, Members: { refs: [] } } } })).catch(() => null);
		await this.load();
		return made?.id ?? null;
	}

	/** Links refs into a folder (the things stay where they are). Refs already in it are not added twice. */
	async addToFolder(folderId: string, refs: Folder["refs"]): Promise<boolean> {
		const ws = this.workspaceId();
		const folder = this.folders.find((f) => f.id === folderId);
		if (!ws || !folder) return false;
		const seen = new Set(folder.refs.map((ref) => `${ref.kind}:${ref.id}`));
		const next = [...folder.refs, ...refs.filter((ref) => !seen.has(`${ref.kind}:${ref.id}`))];
		const ok = await unwrap(api.PATCH("/v1/workspaces/{ws}/entities/{entity}/components/{type}", { params: { path: { ws, entity: folderId, type: "Members" } }, body: { data: { refs: next }, version: folder.version } }))
			.then(() => true)
			.catch(() => false);
		await this.load();
		return ok;
	}
}
