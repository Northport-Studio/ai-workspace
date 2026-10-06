/**
 * Beside each unticked acceptance criterion of the spec, why it is open: the agent's `Open:` reason, or the
 * "Blocked by base branch" badge with the failures the base has too. The notes come from the project
 * (`container.criteria.open`) and are matched to task items with `criterionKey`, as the API matches them to spec.md.
 * They are widgets, not part of the document: nothing is written.
 */
import { criterionKey } from "@yard/shared";
import type { OpenCriterion } from "@yard/shared/contract";
import { CriterionNote } from "@yard/shared/ui";
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { mount, unmount } from "svelte";

/** An open criterion as the project carries it (`blocked` is absent on rows stored before it existed). */
export type NoteCriterion = Pick<OpenCriterion, "text" | "reason"> & { blocked?: OpenCriterion["blocked"] };

export const criteriaNotesKey = new PluginKey<CriteriaNotes>("criteriaNotes");

interface CriteriaNotes {
	/** By `criterionKey` of the criterion's text. */
	notes: Map<string, NoteCriterion>;
	/** Criteria whose list of base failures is open. */
	expanded: Set<string>;
	decorations: DecorationSet;
}

/** What makes a note look different: its widget is drawn again when this changes, and kept when it does not. */
const signature = (key: string, item: NoteCriterion, open: boolean) => `${key}|${item.reason ?? ""}|${JSON.stringify(item.blocked ?? null)}|${open}`;

function build(state: EditorState, notes: Map<string, NoteCriterion>, expanded: Set<string>): DecorationSet {
	if (notes.size === 0) return DecorationSet.empty;
	const found: Decoration[] = [];
	state.doc.descendants((node, pos) => {
		if (node.type.name !== "taskItem") return true;
		const first = node.firstChild;
		if (!node.attrs.checked && first?.isTextblock) {
			const key = criterionKey(first.textContent);
			const item = key ? notes.get(key) : undefined;
			if (item && (item.reason || item.blocked)) {
				const open = expanded.has(key);
				// At the end of the criterion's own line, after its text.
				found.push(
					Decoration.widget(pos + 1 + first.nodeSize - 1, (view) => render(view, key, item, open), {
						side: 1,
						key: signature(key, item, open),
						ignoreSelection: true,
						stopEvent: () => true,
						destroy: (dom) => {
							const app = (dom as HTMLElement & { _note?: ReturnType<typeof mount> })._note;
							if (app) void unmount(app);
						},
					}),
				);
			}
		}
		// Nested lists (the `Open:` bullets) hold no criteria of their own worth a note, but nested task items do.
		return true;
	});
	return DecorationSet.create(state.doc, found);
}

function render(view: EditorView, key: string, item: NoteCriterion, expanded: boolean): HTMLElement {
	const dom = document.createElement("span") as HTMLElement & { _note?: ReturnType<typeof mount> };
	dom.className = "criterion-note-host";
	dom.contentEditable = "false";
	dom._note = mount(CriterionNote, {
		target: dom,
		props: {
			reason: item.reason,
			blocked: item.blocked ?? null,
			expanded,
			ontoggle: () => {
				const current = criteriaNotesKey.getState(view.state);
				if (!current) return;
				const next = new Set(current.expanded);
				if (next.has(key)) next.delete(key);
				else next.add(key);
				view.dispatch(view.state.tr.setMeta(criteriaNotesKey, { expanded: next }).setMeta("addToHistory", false));
			},
		},
	});
	return dom;
}

/** The extension; `setCriteriaNotes` gives it the project's open criteria. */
export const CriteriaNotes = Extension.create({
	name: "criteriaNotes",
	addProseMirrorPlugins() {
		return [
			new Plugin<CriteriaNotes>({
				key: criteriaNotesKey,
				state: {
					init: (_, state) => ({ notes: new Map(), expanded: new Set(), decorations: build(state, new Map(), new Set()) }),
					apply: (tr, value, _old, state) => {
						const meta = tr.getMeta(criteriaNotesKey) as Partial<Pick<CriteriaNotes, "notes" | "expanded">> | undefined;
						if (!meta && !tr.docChanged) return value;
						const notes = meta?.notes ?? value.notes;
						const expanded = meta?.expanded ?? value.expanded;
						return { notes, expanded, decorations: build(state, notes, expanded) };
					},
				},
				props: {
					decorations: (state) => criteriaNotesKey.getState(state)?.decorations ?? null,
				},
			}),
		];
	},
});

/** Gives the editor the open criteria to draw notes for. */
export function setCriteriaNotes(view: EditorView, open: readonly NoteCriterion[]): void {
	const notes = new Map<string, NoteCriterion>();
	for (const item of open) {
		const key = criterionKey(item.text);
		if (key && !notes.has(key)) notes.set(key, item);
	}
	view.dispatch(view.state.tr.setMeta(criteriaNotesKey, { notes }).setMeta("addToHistory", false));
}
