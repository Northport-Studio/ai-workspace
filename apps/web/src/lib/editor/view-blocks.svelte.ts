/**
 * View blocks (`@yard/shared/doc` `view-block.ts`) drawn in every editor: a mod's `doc.block` view or a stored
 * entity. They only read, so the node is never changed from here; dropping a store entity on a doc makes one
 * (`insertEntityBlock`).
 */
import { Extension, type Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import type { NodeView } from "@tiptap/pm/view";
import { mount, unmount } from "svelte";
import { viewBlockAttrs, viewBlockOf, type ViewBlock } from "@yard/shared/doc";
import { api, unwrap } from "#lib/api.ts";
import DocViewBlock from "./DocViewBlock.svelte";
import { entityBlock, type EntityBlock } from "./view-block.ts";
import { viewBlockHost } from "./view-block-host.svelte.ts";

export { viewBlockHost } from "./view-block-host.svelte.ts";

class ViewBlockNodeView implements NodeView {
	readonly dom: HTMLElement;
	#block = $state.raw<ViewBlock | null>(null);
	/** A stored entity's block: loaded again when the block or the workspace changes. */
	#entity = $state.raw<EntityBlock | null>(null);
	#failed = $state(false);
	readonly #view: Record<string, unknown>;
	readonly #stop: () => void;

	constructor(node: PmNode) {
		this.dom = document.createElement("div");
		this.dom.className = "doc-embed view-embed";
		this.dom.contentEditable = "false";
		this.#block = viewBlockOf(node.attrs);
		this.#stop = $effect.root(() => {
			$effect(() => this.#load(this.#block?.entity, viewBlockHost.workspaceId));
		});
		const self = this;
		this.#view = mount(DocViewBlock, {
			target: this.dom,
			props: {
				get block() {
					return self.#block;
				},
				get entity() {
					return self.#entity;
				},
				get failed() {
					return self.#failed;
				},
			},
		});
	}

	#load(key: string | undefined, at: string | null): (() => void) | undefined {
		this.#entity = null;
		this.#failed = false;
		if (!key || !at) return;
		let gone = false;
		unwrap(api.GET("/v1/workspaces/{ws}/entities/{entity}", { params: { path: { ws: at, entity: key } } }))
			.then((found) => !gone && (this.#entity = entityBlock(found)))
			.catch(() => !gone && (this.#failed = true));
		return () => (gone = true);
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "viewBlock") return false;
		this.#block = viewBlockOf(node.attrs);
		return true;
	}

	// Its buttons and charts are its own: the editor neither selects nor types into it.
	stopEvent(event: Event): boolean {
		return !(event.type === "dragstart" || event.type === "drop");
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#stop();
		void unmount(this.#view);
	}
}

export const viewBlockViews = () =>
	Extension.create({
		name: "viewBlockViews",
		addProseMirrorPlugins() {
			return [new Plugin({ props: { nodeViews: { viewBlock: (node) => new ViewBlockNodeView(node) } } })];
		},
	});

/** Puts a view block at `pos` (or the caret). False when the block does not read. */
export function insertViewBlock(editor: Editor, block: Partial<ViewBlock>, pos?: number): boolean {
	const checked = viewBlockOf(block);
	if (!checked) return false;
	const content = { type: "viewBlock", attrs: viewBlockAttrs(checked) };
	return pos === undefined ? editor.chain().focus().insertContent(content).run() : editor.chain().insertContentAt(pos, content).run();
}
