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
import type { DocActions } from "./doc-actions.svelte.ts";
import type { DocsView } from "./docs-view.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";
import { recall, remember } from "#lib/state/recall.ts";

export type DocObject = components["schemas"]["ObjectSummary"];

/** `starred` is the person's pins, which the rows do not say: `homeSections` picks those. */
export type DocsPlace = "all" | "recent" | "starred" | "agents";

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
	/** The item it was drafted in (`SHED-41`). */
	madeBy: string | null;
	/** Who made it, when that is known. */
	author: DocObject["author"];
	/** The start of its text, as Markdown; null when not known. */
	excerpt: string | null;
	/** Filed in the research library, which has a place of its own. */
	research: boolean;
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
	return { id: doc.id, docId: doc.id, title: doc.title || "Untitled", slug: doc.id, folder: "", path: "", projectId, updatedAt: doc.createdAt ?? "", madeBy: null, author: null, excerpt: doc.excerpt, research: false, broken: false, bundled: false, archived: false, movedTo: null };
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
		author: object.author ?? null,
		excerpt: object.excerpt ?? null,
		research: object.research ?? false,
		broken: object.broken,
		bundled: true,
		archived: object.archived ?? false,
		movedTo: object.archived && object.movedTo && isDocId(object.movedTo.id) ? { docId: object.movedTo.id, projectId: object.movedTo.projectId } : null,
	};
}

/** An agent drafted it: in an item's work, or on its own. */
export const byAgent = (row: DocRow): boolean => !!row.madeBy || row.author?.kind === "agent";

/** The docs of a project as its tree shows them: the ones at the top, then each folder by its path. */
export function docTree(rows: readonly DocRow[]): { docs: DocRow[]; folders: { path: string; docs: DocRow[] }[] } {
	const folders = new Map<string, DocRow[]>();
	for (const row of rows) if (row.folder) folders.set(row.folder, [...(folders.get(row.folder) ?? []), row]);
	return { docs: rows.filter((r) => !r.folder), folders: [...folders].map(([path, docs]) => ({ path, docs })).sort((a, b) => a.path.localeCompare(b.path)) };
}

/** The docs changed last, newest first. */
export const newest = (rows: readonly DocRow[]): DocRow[] => [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/**
 * The rows a place of the column shows, newest first for Recent, matching the search. Archived docs are in none of
 * them (nor in the counts): they stay in `rows` only so their links still open.
 */
export function docsIn(rows: readonly DocRow[], place: DocsPlace, query: string): DocRow[] {
	const q = query.trim().toLowerCase();
	let out = rows.filter((r) => !r.archived && (!q || r.title.toLowerCase().includes(q) || r.slug.includes(q)));
	if (place === "agents") out = out.filter(byAgent);
	if (place === "recent") out = newest(out).slice(0, 20);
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
	let failed: unknown = null;
	const objects = (await io.list(projectId).catch((err) => ((failed = err), [] as DocObject[]))).filter((o) => !o.deleted);
	if (objects.length) return objects.map(docRow);
	const docs = await io.library(projectId).catch((err) => ((failed ??= err), null));
	// Neither could be read (its computer is offline): that is not "no docs".
	if (!docs || (failed && !docs.length)) throw failed;
	return docs.map((d) => libraryRow(projectId, d));
}

const KEPT = "docs:";
const MADE_MS = 2_000;
/** How often, and how many times, a project that is still being set up is asked again. */
const SETUP_MS = 1_500;
const SETUP_TRIES = 40;
const FOLLOW_MS = [800, 6_000];
const notReady = (err: unknown) => (err as { code?: string } | null)?.code === "workspace_not_ready";

export class DocsState {
	rows = $state.raw<DocRow[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	query = $state("");
	#seq = 0;
	/** Docs made here that the list does not have yet: shown until it does. */
	#made: DocRow[] = [];
	#tries = 0;
	#again: ReturnType<typeof setTimeout> | null = null;
	/** A project made a moment ago is still being set up on its computer: its docs are read once it is there. */
	#setup: { tries: number; timer: ReturnType<typeof setTimeout> | null; waiting: (() => void)[] } = { tries: 0, timer: null, waiting: [] };
	/** The projects whose docs were read. */
	readonly #read = new Set<string>();

	constructor(
		/** The projects of the scope: one, or every project for `all`. */
		readonly projects: () => Project[],
		private readonly io: DocsIO = httpDocsIO,
	) {}

	async load(): Promise<void> {
		const ids = this.projects().map((p) => p.id);
		const seq = ++this.#seq;
		const shown = new Map<string, DocRow[]>();
		for (const id of this.#read) shown.set(id, []);
		for (const row of this.rows) if (!this.#made.some((m) => m.id === row.id)) shown.set(row.projectId, [...(shown.get(row.projectId) ?? []), row]);
		// What each project answered last shows while it is read again, or when it cannot be.
		const last = (id: string) => shown.get(id) ?? (this.io === httpDocsIO ? recall<DocRow[]>(KEPT + id) : undefined);
		const before = ids.map(last);
		this.rows = [...before.flatMap((rows) => rows ?? []), ...this.#made.filter((m) => ids.includes(m.projectId))];
		this.loaded = ids.length > 0 && before.every((rows) => rows !== undefined);
		const lists = await Promise.allSettled(ids.map((id) => rowsOf(this.io, id)));
		if (seq !== this.#seq) return;
		if (lists.length && lists.every((l) => l.status === "rejected" && notReady(l.reason)) && this.#setup.tries < SETUP_TRIES) return this.#awaitSetup();
		this.#settled();
		const failed = lists.find((l) => l.status === "rejected");
		this.error = failed ? errorText(failed.reason) : null;
		const rows = lists.flatMap((list, i) => {
			if (list.status === "rejected") return last(ids[i]!) ?? [];
			this.#read.add(ids[i]!);
			return this.io === httpDocsIO ? remember(KEPT + ids[i], list.value) : list.value;
		});
		this.#made = this.#made.filter((m) => ids.includes(m.projectId) && !rows.some((r) => r.docId === m.docId));
		this.rows = [...rows, ...this.#made];
		this.loaded = true;
		this.#awaitMade();
	}

	/** Reads the list again when a doc appears or changes its file in one of these projects (an agent made it). Returns the way to stop. */
	follow(projectIds: readonly string[], on = (topic: string, hear: (event: { name: string; payload: unknown }) => void) => hub.subscribe(topic, hear)): () => void {
		let timers: ReturnType<typeof setTimeout>[] = [];
		const stop = () => timers.forEach(clearTimeout);
		const offs = projectIds.map((id) =>
			on(`ws:${id}`, (event) => {
				if (event.name !== "fs.changed" || !((event.payload as { paths?: string[] }).paths ?? []).some((p) => p.includes(".yard/docs/"))) return;
				stop();
				// Soon, and once more later: a folder an agent wrote by hand is listed a few seconds after it appears.
				timers = FOLLOW_MS.map((ms) => setTimeout(() => void this.load(), ms));
			}),
		);
		return () => {
			stop();
			for (const off of offs) off();
		};
	}

	#awaitSetup(): void {
		if (this.#setup.timer) clearTimeout(this.#setup.timer);
		this.#setup.tries++;
		this.#setup.timer = setTimeout(() => {
			this.#setup.timer = null;
			void this.load();
		}, SETUP_MS);
	}

	#settled(): void {
		if (this.#setup.timer) clearTimeout(this.#setup.timer);
		const waiting = this.#setup.waiting;
		this.#setup = { tries: 0, timer: null, waiting: [] };
		for (const go of waiting) go();
	}

	/** Resolves once the project is set up (at once when it is): a doc cannot be made in it before. */
	ready(): Promise<void> {
		return this.#setup.tries ? new Promise((resolve) => this.#setup.waiting.push(resolve)) : Promise.resolve();
	}

	/** A doc just made has its object (comments, star, history) once its computer filed it: looked for a few times. */
	#awaitMade(): void {
		if (!this.#made.length || this.#tries >= 5 || this.#again) return;
		this.#again = setTimeout(() => {
			this.#again = null;
			this.#tries++;
			void this.load();
		}, MADE_MS);
	}

	dispose(): void {
		this.#settled();
		if (this.#again) clearTimeout(this.#again);
		this.#again = null;
		this.#tries = 5;
	}

	/** A doc just made here: in the list at once, before the computer that keeps the project has filed it. */
	add(projectId: string, docId: string, title: string, author: DocRow["author"]): void {
		// A list read while it was being made can have it already.
		if (this.rows.some((r) => r.docId === docId)) return;
		const row: DocRow = { id: docId, docId, title, slug: docId, folder: "", path: "", projectId, updatedAt: new Date().toISOString(), madeBy: null, author, excerpt: "", research: false, broken: false, bundled: false, archived: false, movedTo: null };
		this.#tries = 0;
		this.#made = [...this.#made, row];
		this.rows = [...this.rows, row];
	}

	/** A doc was renamed: its row says so at once. */
	retitle(docId: string, title: string): void {
		const named = (r: DocRow) => (r.docId === docId ? { ...r, title } : r);
		this.#made = this.#made.map(named);
		this.rows = this.rows.map(named);
	}

	/** A doc went to the Trash. */
	remove(id: string): void {
		this.rows = this.rows.filter((r) => r.id !== id);
	}

	shown(place: DocsPlace): DocRow[] {
		return docsIn(this.rows, place, this.query);
	}

	count(place: DocsPlace): number {
		return docsIn(this.rows, place, "").length;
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
 * Makes a doc in a project; returns its id and the title it got. The runner makes its bundle and live document. Without a title it is
 * named after the docs already in the list, read once it is in step: "Untitled", "Untitled 2", …
 */
export function createDoc(projectId: string, input: { title?: string; by?: string; byId?: string } = {}): Promise<{ id: string; title: string }> {
	return withDocList(projectId, (doc) => {
		const title = input.title?.trim() || nextUntitled(readDocs(doc).map((d) => d.title));
		return { id: addDoc(doc, { ...input, title }, "docs-app").id, title };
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
	/** What a doc's right-click menu does (`doc-actions.svelte.ts`). */
	actions: DocActions;
	/** Grid or list, and the folders folded (`docs-view.svelte.ts`). */
	view: DocsView;
	/** Research has its own place in Docs; off with the feature, when its docs are listed as any other. */
	readonly researchHref: string | null;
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
