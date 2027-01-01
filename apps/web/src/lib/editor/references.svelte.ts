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
import { plainReference, type EditorReferences, type ReferenceShown } from "./reference-shown.ts";
import ReferenceNode from "./ReferenceNode.svelte";
import EmbedView from "./EmbedView.svelte";
import type { DocEmbedData } from "@yard/shared/ui";
import type { EditorFiles } from "./attachments.svelte.ts";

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
			this.#props.text = next.text;
			this.#props.thumb = next.thumb;
			this.#props.status = next.status;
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

/** The reference kinds a host may draw as live cards (`EditorReferences.embed`) when on a line of their own. */
const LIVE_KINDS: readonly string[] = ["run", "app"];
/** A run or a hosted app on a line of its own, where the host draws live cards. */
export const isLiveEmbed = (node: PmNode, host: EditorReferences | null): boolean => node.type.name === "reference" && LIVE_KINDS.includes(String(node.attrs.kind)) && !!host?.embed && referenceOf(node) !== null;

/** A run or a hosted app on a line of its own: its live card (`DocEmbed` `run` / `app`), with its state and Open. */
export class LiveEmbedNodeView implements NodeView {
	readonly dom: HTMLElement;
	#node = $state.raw<PmNode | null>(null);
	#props = $state<{ data: DocEmbedData; size: "full"; onopen?: () => void }>({ data: { id: "", kind: "missing", icon: "file", label: "", title: "" }, size: "full" });
	readonly #view: Record<string, unknown>;
	readonly #stop: () => void;

	constructor(node: PmNode, host: () => EditorReferences | null) {
		this.#node = node;
		this.dom = document.createElement("div");
		this.dom.className = "doc-embed";
		this.dom.contentEditable = "false";
		const draw = () => {
			const ref = referenceOf(this.#node!);
			if (!ref) return;
			const refs = host();
			this.#props.data = refs?.embed?.(ref) ?? { id: ref.target, kind: "missing", icon: "activity", label: ref.kind === "app" ? "App" : "Run", title: ref.title || ref.target, meta: "Not available" };
			this.#props.onopen = refs ? () => refs.open(ref) : undefined;
			this.dom.dataset.reference = ref.kind;
			this.dom.dataset.target = ref.target;
		};
		draw();
		this.#view = mount(EmbedView, { target: this.dom, props: this.#props });
		this.#stop = $effect.root(() => {
			$effect(draw);
		});
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "reference" || !LIVE_KINDS.includes(String(node.attrs.kind))) return false;
		this.#node = node;
		return true;
	}

	stopEvent(event: Event): boolean {
		return event.type === "click";
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#stop();
		void unmount(this.#view);
	}
}

/** Draws reference and mention nodes. `host` and `files` are read whenever one is drawn, so they may change. */
export const referenceViews = (host: () => EditorReferences | null, files: () => EditorFiles | null, compact: boolean) =>
	Extension.create({
		name: "referenceViews",
		addProseMirrorPlugins() {
			const view = (node: PmNode) => (isLiveEmbed(node, host()) ? new LiveEmbedNodeView(node, host) : new ReferenceNodeView(node, host, files, compact));
			return [new Plugin({ props: { nodeViews: { reference: view, mention: view } } })];
		},
	});
