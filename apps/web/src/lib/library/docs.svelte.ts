/**
 * The Docs app (plan A27, §2.2): the docs of a scope from the objects API (`GET /v1/projects/{p}/objects?kind=doc`),
 * the column's places (Recent, Drafted by agents, the project's docs) and a search over them, and making a doc. A doc
 * is still listed in its project's workspace document (`ws:<id>`, `docs` map); the runner makes its `.ydoc` bundle
 * and its live document (`ydoc:<ws>:<doc>`) from there, so New doc adds it to that list.
 */
import type { components } from "@yard/shared/client";
import { addDoc, docIds, readDocs, renameDoc } from "@yard/shared/canvas";
import type { Project } from "@yard/shared/contract";
import { DocProvider } from "@yard/shared/realtime";
import { getContext, setContext } from "svelte";
import * as Y from "yjs";
import { api, unwrap } from "#lib/api.ts";
import { API_URL } from "#lib/env.ts";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";

export type DocObject = components["schemas"]["ObjectSummary"];

export type DocsPlace = "all" | "recent" | "agents";

export interface DocRow {
	id: string;
	/** The doc's own id (`doc_…`): what its live document and its link are named by. */
	docId: string;
	title: string;
	/** The bundle's folder name without `.ydoc`: what its link may say instead. */
	slug: string;
	/** Under `.yard/docs/`: the folder it is filed in, "" at the top. */
	folder: string;
	path: string;
	projectId: string;
	updatedAt: string;
	madeBy: string | null;
	broken: boolean;
	/** Whether it is an object of the index (a `.ydoc` bundle, layout v2): only those have Raw view and a path. */
	bundled: boolean;
	/** Archived (its research moved to the org): kept and opened by its link, never listed or counted. */
	archived: boolean;
	/** Where an archived doc went: its new doc and that doc's project. */
	movedTo: { docId: string; projectId: string } | null;
}

type LibraryDoc = components["schemas"]["Library"]["docs"][number];

/** A doc of a project still on layout v1 (no `.ydoc` bundles yet), from the workspace's list of docs. */
export function libraryRow(projectId: string, doc: LibraryDoc): DocRow {
	return { id: doc.id, docId: doc.id, title: doc.title || "Untitled", slug: doc.id, folder: "", path: "", projectId, updatedAt: doc.createdAt ?? "", madeBy: null, broken: false, bundled: false, archived: false, movedTo: null };
}

const DOC_ID = /^doc_[A-Za-z0-9]+$/;
export const isDocId = (value: string): boolean => DOC_ID.test(value);

/** A doc object as a row of the list. */
export function docRow(object: DocObject): DocRow {
	const rel = object.path.replace(/^\.yard\/docs\/?/, "");
	const folder = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
	return {
		id: object.id,
		docId: isDocId(object.refId) ? object.refId : "",
		title: object.title || "Untitled",
		slug: object.name.replace(/\.ydoc$/, ""),
		folder,
		path: object.path,
		projectId: object.projectId,
		updatedAt: object.updatedAt,
		madeBy: object.madeBy,
		broken: object.broken,
		bundled: true,
		archived: object.archived ?? false,
		movedTo: object.archived && object.movedTo && isDocId(object.movedTo.id) ? { docId: object.movedTo.id, projectId: object.movedTo.projectId } : null,
	};
}

/**
 * The rows a place of the column shows, newest first for Recent, matching the search. Archived docs are in none of
 * them (nor in the counts): they stay in `rows` only so their links still open.
 */
export function docsIn(rows: readonly DocRow[], place: DocsPlace, query: string): DocRow[] {
	const q = query.trim().toLowerCase();
	let out = rows.filter((r) => !r.archived && (!q || r.title.toLowerCase().includes(q) || r.slug.includes(q)));
	if (place === "agents") out = out.filter((r) => !!r.madeBy);
	if (place === "recent") out = [...out].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 20);
	else out = [...out].sort((a, b) => a.folder.localeCompare(b.folder) || a.title.localeCompare(b.title));
	return out;
}

/** The doc a link names: its doc id or its bundle's slug. */
export function findDoc(rows: readonly DocRow[], key: string): DocRow | null {
	return rows.find((r) => r.docId === key) ?? rows.find((r) => r.slug === key) ?? null;
}

/** What it reads: the API in the app, fakes in tests. */
export interface DocsIO {
	list(projectId: string): Promise<DocObject[]>;
	/** The workspace's own docs (not a sheet's), for a project whose docs are not bundles yet. */
	library(projectId: string): Promise<LibraryDoc[]>;
}

export const httpDocsIO: DocsIO = {
	list: async (project) => (await unwrap(api.GET("/v1/projects/{project}/objects", { params: { path: { project }, query: { kind: "doc" } } }))).objects,
	library: async (ws) => (await unwrap(api.GET("/v1/workspaces/{ws}/library", { params: { path: { ws } } }))).docs.filter((d) => !d.sheetId && !d.archived),
};

/** A project's rows: its doc objects, or (none yet, layout v1) its docs as the workspace lists them. */
async function rowsOf(io: DocsIO, projectId: string): Promise<DocRow[]> {
	const objects = (await io.list(projectId).catch(() => [] as DocObject[])).filter((o) => !o.deleted);
	if (objects.length) return objects.map(docRow);
	return (await io.library(projectId).catch(() => [] as LibraryDoc[])).map((d) => libraryRow(projectId, d));
}

export class DocsState {
	rows = $state.raw<DocRow[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	query = $state("");
	#seq = 0;

	constructor(
		/** The projects of the scope: one, or every project for `all`. */
		private readonly projects: () => Project[],
		private readonly io: DocsIO = httpDocsIO,
	) {}

	async load(): Promise<void> {
		const projects = this.projects();
		const seq = ++this.#seq;
		try {
			const lists = await Promise.all(projects.map((p) => rowsOf(this.io, p.id)));
			if (seq !== this.#seq) return;
			this.rows = lists.flat();
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}

	shown(place: DocsPlace): DocRow[] {
		return docsIn(this.rows, place, this.query);
	}

	count(place: DocsPlace): number {
		return docsIn(this.rows, place, "").length;
	}

	/** The rows by project, for the `all` scope. */
	byProject(place: DocsPlace): { project: Project; rows: DocRow[] }[] {
		const rows = this.shown(place);
		return this.projects()
			.map((project) => ({ project, rows: rows.filter((r) => r.projectId === project.id) }))
			.filter((g) => g.rows.length);
	}
}

/** Does `edit` on a project's workspace document (its list of docs) once it is in step, then leaves it. */
async function withDocList<T>(projectId: string, edit: (doc: Y.Doc) => T): Promise<T> {
	hub.start();
	const doc = new Y.Doc();
	const provider = new DocProvider(hub, docIds.workspace(projectId), doc);
	try {
		await provider.whenSynced();
		const out = edit(doc);
		// Gives the update a moment to leave before the channel closes.
		await new Promise((resolve) => setTimeout(resolve, 150));
		return out;
	} finally {
		provider.destroy();
		doc.destroy();
	}
}

/** The name for a new doc beside these: "Untitled", then "Untitled 2", "Untitled 3", … (the first one free). */
export function nextUntitled(titles: readonly string[], base = "Untitled"): string {
	const taken = new Set(titles.map((t) => t.trim().toLowerCase()));
	if (!taken.has(base.toLowerCase())) return base;
	for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/**
 * Makes a doc in a project; returns its id. The runner makes its bundle and live document. Without a title it is
 * named after the docs already in the list, read once it is in step: "Untitled", "Untitled 2", …
 */
export async function createDoc(projectId: string, input: { title?: string; by?: string; byId?: string } = {}): Promise<string> {
	return withDocList(projectId, (doc) => {
		const title = input.title?.trim() || nextUntitled(readDocs(doc).map((d) => d.title));
		return addDoc(doc, { ...input, title }, "docs-app").id;
	});
}

/** Names a doc (its bundle follows the title). */
export async function renameDocIn(projectId: string, docId: string, title: string): Promise<boolean> {
	return withDocList(projectId, (doc) => !!renameDoc(doc, docId, title, "docs-app"));
}

/** Puts a doc (its object) in the project's Trash, where it can be restored from. */
export async function trashDoc(objectId: string): Promise<void> {
	await unwrap(api.POST("/v1/objects/{id}/trash", { params: { path: { id: objectId } } }));
}

/** Where a doc downloads as Markdown, PDF or Word (Export). */
export const docExportUrl = (projectId: string, docId: string, format: "md" | "pdf" | "docx" = "md"): string =>
	`${API_URL}/v1/workspaces/${encodeURIComponent(projectId)}/docs/${encodeURIComponent(docId)}/export?format=${format}`;

/** What the Docs app's layout hands its pages: the docs of the scope, its project, and New doc. */
export interface DocsApp {
	docs: DocsState;
	/** The scope's project; null for `all`, undefined while unknown. */
	readonly project: Project | null | undefined;
	/** The project a doc is in, by id (the `all` scope lists every project's). */
	projectOf(projectId: string): Project | null;
	/** Makes a doc in the scope's project and opens it; off in the `all` scope. */
	readonly newDoc: (() => void) | null;
	href(doc: DocRow | string): string;
}

const DOCS_APP = Symbol("docs-app");

export function setDocsApp(app: DocsApp): DocsApp {
	return setContext(DOCS_APP, app);
}

export function getDocsApp(): DocsApp {
	const app = getContext<DocsApp | undefined>(DOCS_APP);
	if (!app) throw new Error("getDocsApp() outside the Docs app");
	return app;
}
