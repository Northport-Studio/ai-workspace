/**
 * "Insert into a doc" on a prototype's review: the prototype goes at the end of one of the project's docs as an embed
 * of its block (`[[block:<id>]]`, a `reference` card the doc's editor draws from the project's canvas). The doc is the
 * one last opened in the project when that is known here; else the person picks one of the project's docs. A doc that
 * holds the prototype already is left as it is. The reading, writing and opening come in as `DocInsertDeps`
 * (`doc-insert-live.ts` in the app, fakes in tests). Outside the canvas (a run's page) the same flow puts a reference
 * card in (`appendReference`, `#lib/library/insert-into-doc.svelte.ts`).
 */
import { type Block, embedElement, pageBlockIds } from "@yard/shared/canvas";
import type { ReferenceKind } from "@yard/shared/doc";
import type { ToastAction } from "#lib/state/toasts.svelte.ts";
import * as Y from "yjs";

export interface DocChoice {
	id: string;
	title: string;
}

export type PlaceResult = "placed" | "already" | "failed";

/** Puts the block's embed at the end of a doc's page, unless the page places it already. Pure on the fragment. */
export function appendEmbed(page: Y.XmlFragment, block: Block, origin?: unknown): Exclude<PlaceResult, "failed"> {
	if (pageBlockIds(page).includes(block.id)) return "already";
	const run = () => page.insert(page.length, [embedElement(block)]);
	if (page.doc) page.doc.transact(run, origin);
	else run();
	return "placed";
}

/** What can go in a doc from outside the canvas: a run, a message, a file, as the doc's own reference card. */
export interface DocRef {
	kind: Exclude<ReferenceKind, "block">;
	target: string;
	title: string;
}

/**
 * Puts a reference card (`[[kind:target]](title)`) at the end of a doc's page, unless the page has a card of it at
 * its top level already. Pure on the fragment, as `appendEmbed` is for a block.
 */
export function appendReference(page: Y.XmlFragment, ref: DocRef, origin?: unknown): Exclude<PlaceResult, "failed"> {
	const has = page.toArray().some((n) => n instanceof Y.XmlElement && n.nodeName === "reference" && n.getAttribute("kind") === ref.kind && n.getAttribute("target") === ref.target);
	if (has) return "already";
	const run = () => {
		const el = new Y.XmlElement("reference");
		el.setAttribute("kind", ref.kind);
		el.setAttribute("target", ref.target);
		el.setAttribute("title", ref.title);
		page.insert(page.length, [el]);
	};
	if (page.doc) page.doc.transact(run, origin);
	else run();
	return "placed";
}

export interface DocInsertDeps {
	/** The project the prototype is in; null while it is not known. */
	project: () => string | null;
	/** The project's docs, in the order they are offered. */
	docs: (projectId: string) => Promise<DocChoice[]>;
	/** The doc last opened in the project, if known. */
	lastDoc: (projectId: string) => string | null;
	/** Puts the prototype's embed at the end of the doc. */
	place: (projectId: string, docId: string) => Promise<PlaceResult>;
	/** What the prototype is called in what is said. */
	title: () => string;
	toast: (text: string, tone?: "default" | "error", action?: ToastAction) => void;
	/** Opens the doc's page. */
	open: (doc: DocChoice) => void;
}

export class DocInsert {
	/** The project's docs, once read. */
	docs = $state.raw<DocChoice[]>([]);
	loaded = $state(false);
	/** The picker of the project's docs is open. */
	picking = $state(false);
	busy = $state(false);
	readonly #deps: DocInsertDeps;
	#seq = 0;

	constructor(deps: DocInsertDeps) {
		this.#deps = deps;
	}

	async load(): Promise<void> {
		const project = this.#deps.project();
		if (!project) return;
		const seq = ++this.#seq;
		try {
			const docs = await this.#deps.docs(project);
			if (seq === this.#seq) this.docs = docs;
		} catch {
			// No docs to offer: Insert says so.
			if (seq === this.#seq) this.docs = [];
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}

	/** The doc last opened in the project, while it is still one of its docs. */
	get last(): DocChoice | null {
		const project = this.#deps.project();
		const id = project ? this.#deps.lastDoc(project) : null;
		return (id && this.docs.find((d) => d.id === id)) || null;
	}

	/** "Insert into a doc": straight into the last doc opened, else the picker (or a word that there is no doc). */
	async start(): Promise<void> {
		if (this.busy) return;
		if (!this.loaded) await this.load();
		const last = this.last;
		if (last) return void (await this.into(last));
		if (!this.docs.length) return this.#deps.toast("This project has no doc to put it in yet.");
		this.picking = true;
	}

	cancel(): void {
		this.picking = false;
	}

	/** Puts the prototype at the end of `doc`; true when it was placed. */
	async into(doc: DocChoice): Promise<boolean> {
		this.picking = false;
		const project = this.#deps.project();
		if (!project || this.busy) return false;
		const title = this.#deps.title() || "The prototype";
		const open: ToastAction = { label: "Open", run: () => this.#deps.open(doc) };
		this.busy = true;
		try {
			const result = await this.#deps.place(project, doc.id).catch((): PlaceResult => "failed");
			if (result === "already") this.#deps.toast(`${title} is in ${doc.title} already.`, "default", open);
			else if (result === "placed") this.#deps.toast(`Placed ${title} at the end of ${doc.title}.`, "default", open);
			else this.#deps.toast(`Could not put ${title} in ${doc.title}. Try again in a moment.`, "error");
			return result === "placed";
		} finally {
			this.busy = false;
		}
	}
}
