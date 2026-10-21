/**
 * A data model's tables (`schema-block.ts`), drawn in every editor: a spec, a note and a doc alike, since a spec is
 * where a plan writes its tables. Each edit (a cell left, a field or a table added or removed) writes the node's
 * `tables` in one transaction.
 */
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import type { EditorView, NodeView } from "@tiptap/pm/view";
import { mount, unmount } from "svelte";
import { schemaAttrs, schemaOf, type SchemaTable } from "@yard/shared/doc";
import { SchemaBlock } from "@yard/shared/ui";

class SchemaNodeView implements NodeView {
	readonly dom: HTMLElement;
	#node = $state.raw<PmNode | null>(null);
	#editable = $state(false);
	#props = $state<{ tables: SchemaTable[]; editable: boolean; onchange: (tables: SchemaTable[]) => void }>({ tables: [], editable: false, onchange: () => {} });
	readonly #view: Record<string, unknown>;
	readonly #stop: () => void;
	readonly #watch: MutationObserver;

	constructor(node: PmNode, view: EditorView, getPos: () => number | undefined) {
		this.#node = node;
		this.#editable = view.editable;
		this.dom = document.createElement("div");
		this.dom.className = "doc-embed schema-embed";
		this.dom.contentEditable = "false";
		this.#props.onchange = (tables) => {
			const pos = getPos();
			const current = pos === undefined ? null : view.state.doc.nodeAt(pos);
			if (pos === undefined || current?.type.name !== "schemaBlock" || !view.editable) return;
			view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, schemaAttrs(tables)));
		};
		const draw = () => {
			const tables = schemaOf(this.#node!.attrs);
			// Tables someone tampered with are not drawn to edit: the Markdown keeps them as a code block.
			this.#props.tables = tables ?? [];
			this.#props.editable = !!tables && this.#editable;
		};
		draw();
		this.#view = mount(SchemaBlock, { target: this.dom, props: this.#props });
		this.#stop = $effect.root(() => {
			$effect(draw);
		});
		// The editor turns editing on and off without redrawing its nodes: follow its own attribute.
		this.#watch = new MutationObserver(() => (this.#editable = view.editable));
		this.#watch.observe(view.dom, { attributes: true, attributeFilter: ["contenteditable"] });
	}

	update(node: PmNode): boolean {
		if (node.type.name !== "schemaBlock") return false;
		this.#node = node;
		return true;
	}

	// Its cells and buttons are its own: the editor neither selects nor types into it.
	stopEvent(event: Event): boolean {
		return !(event.type === "dragstart" || event.type === "drop");
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		this.#watch.disconnect();
		this.#stop();
		void unmount(this.#view);
	}
}

export const schemaViews = () =>
	Extension.create({
		name: "schemaViews",
		addProseMirrorPlugins() {
			return [new Plugin({ props: { nodeViews: { schemaBlock: (node, view, getPos) => new SchemaNodeView(node, view, getPos as () => number | undefined) } } })];
		},
	});
