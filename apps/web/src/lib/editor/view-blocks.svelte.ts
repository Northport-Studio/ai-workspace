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
import DocViewBlock from "./DocViewBlock.svelte";

export { viewBlockHost } from "./view-block-host.svelte.ts";

class ViewBlockNodeView implements NodeView {
	readonly dom: HTMLElement;
	#props = $state<{ block: ViewBlock | null }>({ block: null });
	readonly #view: Record<string, unknown>;

	constructor(node: PmNode) {
		this.dom = document.createElement("div");
		this.dom.className = "doc-embed view-embed";
		this.dom.contentEditable = "false";
		this.#props.block = viewBlockOf(node.attrs);
		this.#view = mount(DocViewBlock, { target: this.dom, props: this.#props });
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "viewBlock") return false;
		this.#props.block = viewBlockOf(node.attrs);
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
