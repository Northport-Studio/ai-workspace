/**
 * Raw block ids in text (`[block blk_…]`, what an agent writes when it cites a block without a reference) are drawn
 * as a chip with the block's name. Only how they are shown changes: the document keeps its text.
 */
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { EditorReferences } from "./references.svelte.ts";

const RAW = /\[block (blk_[a-z0-9]+)\]/g;
const key = new PluginKey<DecorationSet>("blockIds");

function decorations(doc: PmNode, host: EditorReferences | null): DecorationSet {
	const found: Decoration[] = [];
	doc.descendants((node, pos) => {
		if (!node.isText || !node.text) return;
		for (const match of node.text.matchAll(RAW)) {
			const from = pos + match.index!;
			const to = from + match[0].length;
			const id = match[1]!;
			let title = "Block";
			let missing = false;
			try {
				const shown = host?.show({ kind: "block", target: id, title: "" } as never);
				if (shown) {
					title = shown.title || "Untitled block";
					missing = !!shown.missing;
				}
			} catch {
				// Nothing to look it up in: the chip says "Block".
			}
			found.push(
				Decoration.widget(
					from,
					() => {
						const chip = document.createElement("span");
						chip.className = "block-id-chip";
						chip.dataset.blockId = id;
						if (missing) chip.dataset.missing = "";
						chip.textContent = missing ? `${title} (removed)` : title;
						chip.title = id;
						return chip;
					},
					{ side: -1, key: `${id}:${title}:${missing}` },
				),
				Decoration.inline(from, to, { class: "block-id-raw" }),
			);
		}
	});
	return DecorationSet.create(doc, found);
}

export const blockIdChips = (host: () => EditorReferences | null) =>
	Extension.create({
		name: "blockIdChips",
		addProseMirrorPlugins() {
			return [
				new Plugin({
					key,
					state: {
						init: (_config, state) => decorations(state.doc, host()),
						// Looked up again on every change: the blocks can arrive after the text (the board syncs on its own).
						apply: (_tr, _value, _old, state) => decorations(state.doc, host()),
					},
					props: { decorations: (state) => key.getState(state) },
				}),
			];
		},
	});
