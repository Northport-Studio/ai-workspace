/**
 * How references inside a document are drawn in the editor: a card for one
 * that stands alone, a chip for one inside text. The nodes and their
 * markdown form (`[[kind:target]](label)`) are in the shared schema; this is
 * only the browser side.
 *
 * A reference shows what it points at as that is right now: the host
 * (`EditorReferences`) looks the target up each time something it read
 * changes, so a renamed note is renamed in the spec and a deleted block
 * shows as missing.
 */
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import type { NodeView } from "@tiptap/pm/view";
import { mount, unmount } from "svelte";
import { goto } from "$app/navigation";
import { isWebUrl, parseCodeTarget, referenceLabel, referenceOf, type Reference } from "@yard/shared/doc";
import type { ReferenceKind, ReferenceOptionRow } from "@yard/shared/ui";
import ReferenceNode from "./ReferenceNode.svelte";
import type { EditorFiles } from "./attachments.svelte.ts";

/** What a reference shows. */
export interface ReferenceShown {
	kind: ReferenceKind;
	title: string;
	/** The kind in a word: `NOTE`, `REPO`, `PDF`. */
	label?: string;
	meta?: string;
	/** Address of the picture, for an image. */
	src?: string;
	/** What it points at is not there. */
	missing?: boolean;
	/** A prototype's screens as it shows them on a line of its own: the kept ones, each with its picture. */
	screens?: ReferenceScreen[];
}

/** A screen of a prototype as a reference shows it. */
export interface ReferenceScreen {
	id: string;
	name: string;
	src: string;
}

/** Something the picker offers. `id` is unique among the options given together. */
export interface ReferenceOption extends ReferenceOptionRow {
	ref: Reference;
	/** Picking it opens the picker on this scope instead of putting anything in: a repository, then a file of it. */
	next?: ReferenceScope;
}

/** Which things a picker lists. `code:<repo>` lists a repository's files, `code:<repo>/<path>` the lines of one. */
export type ReferenceScope = "block" | "repo" | "any" | `kind:${string}` | `code:${string}`;

/** What the picker says while it lists a scope: its name, the search field's hint, and what shows with nothing to list. */
export interface ReferencePrompt {
	label: string;
	placeholder: string;
	empty: string;
}

/** What the editor needs from its host to show, open and add references. */
export interface EditorReferences {
	/** What a reference points at right now. Called inside an effect: what it reads reactively keeps the card up to date. */
	show(ref: Reference): ReferenceShown;
	/** A reference was pressed. */
	open(ref: Reference): void;
	/** One screen of a prototype reference was pressed. Without it, the reference opens as a whole. */
	openScreen?(ref: Reference, screenId: string): void;
	/** What can be referenced, in the order to offer it. Read reactively while the picker is open. */
	options(scope: ReferenceScope): ReferenceOption[];
	/** What matches the search in a scope the host searches itself (a repository's files, a line range); null for the others, which the picker filters by their words. */
	search?(scope: ReferenceScope, query: string): ReferenceOption[] | null;
	/** What the picker says for a scope; null keeps its own words. */
	prompt?(scope: ReferenceScope): ReferencePrompt | null;
	/** More options are still being fetched. */
	readonly loading: boolean;
	/** The picker opened (the host may start fetching what it lists) or closed. */
	picking?(open: boolean): void;
	/** An option was chosen. Resolves to the reference to put in, once whatever it needs (linking the block) is done; rejects with a readable message. */
	pick(option: ReferenceOption): Promise<Reference>;
	/** Picking did not work. */
	failed?(error: unknown): void;
	/** A file was uploaded and is now referenced. */
	uploaded?(path: string, size: number): void;
}

const KIND_LABEL: Record<Reference["kind"], string> = { image: "Image", file: "File", link: "Link", block: "Block", repo: "Repository", code: "Code", doc: "Doc", project: "Project", prototype: "Prototype", canvas: "Canvas", research: "Research project", branch: "Branch", pr: "Pull request", issue: "Issue", task: "Task", cycle: "Cycle", "calendar-entry": "Calendar entry", conversation: "Conversation", "conversation-message": "Message", person: "Person", date: "Date" };
const shortUrl = (url: string): string => url.replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** What a reference shows where nothing can look its target up (a note on the canvas): its own words. */
export function plainReference(ref: Reference, files: EditorFiles | null): ReferenceShown {
	const title = referenceLabel(ref);
	switch (ref.kind) {
		case "image":
			return { kind: "image", title, label: KIND_LABEL.image, meta: ref.target, src: files?.url(ref.target) };
		case "link":
			return { kind: "link", title, label: KIND_LABEL.link, meta: shortUrl(ref.target) };
		case "block":
			return { kind: "block", title, label: KIND_LABEL.block };
		case "code": {
			const code = parseCodeTarget(ref.target)!;
			const range = code.from === undefined ? "" : `:${code.from}${code.to && code.to !== code.from ? `-${code.to}` : ""}`;
			const at = files?.codeHref?.(code.repo, code.path, code.from);
			const meta = `${code.repo}/${code.path}${range}`;
			return at && !at.known ? { kind: "code", title, label: KIND_LABEL.code, meta: `${meta}, not in this workspace`, missing: true } : { kind: "code", title, label: KIND_LABEL.code, meta };
		}
		default:
			return { kind: ref.kind, title, label: KIND_LABEL[ref.kind], meta: ref.target };
	}
}

type CardProps = ReferenceShown & { inline: boolean; compact: boolean; onopen?: () => void; onscreen?: (screenId: string) => void };

export class ReferenceNodeView implements NodeView {
	readonly dom: HTMLElement;
	readonly #type: string;
	#node = $state.raw<PmNode | null>(null);
	#props = $state<CardProps>({ kind: "block", title: "", inline: false, compact: false });
	readonly #card: Record<string, unknown>;
	readonly #stop: () => void;

	constructor(node: PmNode, host: () => EditorReferences | null, files: () => EditorFiles | null, compact: boolean) {
		this.#type = node.type.name;
		this.#node = node;
		const inline = node.type.name === "mention";
		this.dom = document.createElement(inline ? "span" : "div");
		this.dom.className = inline ? "note-mention" : "note-reference";
		this.dom.contentEditable = "false";
		this.#props.inline = inline;
		this.#props.compact = compact;

		/**
		 * The attributes were written by some browser or parsed from a file an
		 * agent wrote: nothing in them is trusted. A target that is not allowed
		 * is shown as its label and never looked up or opened.
		 */
		const shown = (): ReferenceShown => {
			const ref = referenceOf(this.#node!);
			if (!ref) return { kind: "block", title: referenceLabel(this.#node!.attrs), label: "REFERENCE", meta: "not a valid reference", missing: true };
			return host()?.show(ref) ?? plainReference(ref, files());
		};
		const open = () => {
			const ref = referenceOf(this.#node!);
			if (!ref) return;
			const refs = host();
			if (refs) refs.open(ref);
			else if (ref.kind === "link" && isWebUrl(ref.target)) window.open(ref.target, "_blank", "noopener,noreferrer");
			else if ((ref.kind === "image" || ref.kind === "file") && files()) window.open(files()!.url(ref.target), "_blank", "noopener,noreferrer");
			else if (ref.kind === "code" && files()?.codeHref) {
				const code = parseCodeTarget(ref.target);
				const at = code ? files()!.codeHref!(code.repo, code.path, code.from) : null;
				if (at?.href) void goto(at.href);
			}
		};
		const draw = () => {
			const next = shown();
			const ref = referenceOf(this.#node!);
			this.#props.kind = next.kind;
			this.#props.title = next.title;
			this.#props.label = next.label;
			this.#props.meta = next.meta;
			this.#props.src = next.src;
			this.#props.missing = next.missing ?? false;
			this.#props.screens = next.screens;
			// Something that can be opened: anything the host knows, a link, or a file where files can be shown.
			this.#props.onopen = ref && (host() || ref.kind === "link" || ((ref.kind === "image" || ref.kind === "file") && files()) || (ref.kind === "code" && !!files()?.codeHref)) ? open : undefined;
			const refs = host();
			this.#props.onscreen = ref && next.screens?.length ? (screenId) => (refs?.openScreen ? refs.openScreen(ref, screenId) : open()) : undefined;
			this.dom.dataset.reference = ref?.kind ?? "invalid";
			// What it shows as (an image, a prototype): a spec sets pictures side by side by it.
			this.dom.dataset.shown = next.missing ? "missing" : next.kind;
			this.dom.dataset.target = ref?.target ?? "";
			if (next.missing) this.dom.dataset.missing = "";
			else delete this.dom.dataset.missing;
		};
		draw();
		this.#card = mount(ReferenceNode, { target: this.dom, props: this.#props });
		// Drawn again whenever the node or anything the host read to describe it changes.
		this.#stop = $effect.root(() => {
			$effect(draw);
		});
	}

	update(node: PmNode): boolean {
		if (node.type.name !== this.#type) return false;
		this.#node = node;
		return true;
	}

	// A press on the card opens it; the editor does not also move its selection there and start a text drag.
	stopEvent(event: Event): boolean {
		return event.type === "click";
	}

	// The card is not the editor's to read or repair.
	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#stop();
		void unmount(this.#card);
	}
}

/** Draws reference and mention nodes. `host` and `files` are read whenever one is drawn, so they may change. */
export const referenceViews = (host: () => EditorReferences | null, files: () => EditorFiles | null, compact: boolean) =>
	Extension.create({
		name: "referenceViews",
		addProseMirrorPlugins() {
			const view = (node: PmNode) => new ReferenceNodeView(node, host, files, compact);
			return [new Plugin({ props: { nodeViews: { reference: view, mention: view } } })];
		},
	});
