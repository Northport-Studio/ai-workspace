/**
 * The lists a `RichEditor` opens over its text: "/" (what a line becomes), "@" (a mention) and the reference picker
 * that "Reference a block…" and "Mention a repository…" open. The editor component makes one and draws them.
 */
import { tick, untrack } from "svelte";
import type { Editor } from "@tiptap/core";
import type { Node as PmNode, Schema } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { Transform } from "@tiptap/pm/transform";
import { decisionsAttrs, gapAfter, gapBelow, insertBlocks, KIND_GLYPH, KIND_LABEL, referenceNode, relocate, schemaAttrs, TEXT_KINDS, turnInto, viewBlockAttrs, viewBlockOf, type Reference, type TextKind } from "@yard/shared/doc";
import { dayLabel, readDay } from "#lib/calendar/days.ts";
import type { BlockHandles, EditorHost } from "./block-handles.svelte.ts";
import type { ReferenceOption, ReferenceScope } from "./reference-shown.ts";

export interface SlashOption {
	id: TextKind | "math-inline" | "divider" | "schema" | "attach" | "ref-block" | "ref-repo" | "ref-object" | "mention" | `blocks:${BlockItem}` | `view:${string}`;
	label: string;
	glyph: string;
	/** A doc's Blocks: a line saying what it is. */
	description?: string;
	section?: "Blocks";
	/** A word after it, for a block that is new: "New". */
	badge?: string;
}

/** What "/" offers in a doc, under Blocks. */
type BlockItem = "decisions" | "schema" | "cards" | "image" | "file" | "code" | "link" | "project" | "canvas" | "table";
const BLOCK_ITEMS: { id: BlockItem; label: string; glyph: string; description: string; badge?: string }[] = [
	{ id: "decisions", label: "Decisions", glyph: "K:V", description: "Key, value, state and why, one row each", badge: "New" },
	{ id: "schema", label: "Schema", glyph: "⊟", description: "Tables and their fields: type, constraints and a note", badge: "New" },
	{ id: "cards", label: "Cards", glyph: "▦", description: "A group of files and notes that wraps, three to a row" },
	{ id: "image", label: "Image or video", glyph: "▣", description: "From Images, or upload" },
	{ id: "file", label: "File", glyph: "▤", description: "A PDF, doc or sheet, with a preview" },
	{ id: "code", label: "Code from a repository", glyph: "</>", description: "A file or some lines of it" },
	{ id: "link", label: "Link", glyph: "↗", description: "A web page as a card" },
	{ id: "project", label: "Project", glyph: "◫", description: "Its progress, from Projects" },
	{ id: "canvas", label: "Canvas", glyph: "⊡", description: "A canvas of this workspace, or a new one, to quick view in place" },
	{ id: "table", label: "Table", glyph: "⊞", description: "Rows and columns" },
];

/** A schema to start from: one unnamed table with one empty field. */
const newSchema = (schema: Schema) => schema.nodes.schemaBlock!.create(schemaAttrs([{ name: "", note: "", fields: [{ name: "", type: "", constraints: "", note: "" }] }]));

/** Where what is picked goes. */
type PickerPlace =
	/** In place of an (emptied) line; `inline`: as a mention in a line of text, else as a card. */
	| { kind: "replace"; pos: number; node: PmNode; inline: boolean }
	/** As a block below this one. */
	| { kind: "below"; above: PmNode; inline: boolean }
	/** In a line of text, in place of what is between `from` and `to` (as the "@" list does). */
	| { kind: "range"; from: number; to: number; inline: true };

export type SlashMenuOpen = { pos: number | null; from: number; to: number; query: string; left: number; top: number };
export type MentionOpen = { from: number; to: number; query: string; left: number; top: number };
export type PickerOpen = { scope: ReferenceScope; trail: ReferenceScope[]; into: PickerPlace; left: number; top: number };

export class EditorMenus {
	readonly #host: EditorHost;
	readonly #handles: BlockHandles;

	// ── "/" at the start of an empty line: pick what the block becomes; after a word: a mention ──────

	/**
	 * The open slash menu: the "/…" typed (`from`..`to`), what follows the "/", and where the caret is on screen. `pos` is
	 * the paragraph's when the "/…" is all it holds: only then can the line become a block.
	 */
	slash = $state.raw<SlashMenuOpen | null>(null);
	slashIndex = $state(0);
	/** A "/…" whose menu was closed with Escape stays closed until it changes. */
	#slashClosed: string | null = null;

	// ── "@" where a word could start: mention a block or a repository without leaving the text ──

	/** The open mention list: where the "@…" is in the document, what was typed after the "@", and where it is on screen. */
	at = $state.raw<MentionOpen | null>(null);
	atIndex = $state(0);
	atBusy = $state<string | null>(null);
	/** An "@" whose list was closed with Escape stays closed while the caret is still in it. */
	#atClosed: number | null = null;

	// ── References: the picker that "Reference a block…", "Mention a repository…" and "@" open ──

	/** The open picker; `trail` holds the scopes it went through to get to `scope` (a repository, before its files). */
	refPicker = $state.raw<PickerOpen | null>(null);
	refQuery = $state("");
	refActive = $state<string | null>(null);
	refBusy = $state<string | null>(null);

	constructor(host: EditorHost, handles: BlockHandles) {
		this.#host = host;
		this.#handles = handles;

		// Escape with the "/" menu or the "@" list open closes only that. A window the editor sits in (an expanded note) listens
		// for Escape on the document before the editor sees the key, so this listens on the window, earlier still.
		$effect(() => {
			if (!(this.slash && this.slashOptions.length) && !(this.at && this.atOptions.length)) return;
			const onKey = (event: KeyboardEvent) => {
				if (event.key !== "Escape" || !host.editor?.isFocused) return;
				event.stopPropagation();
				event.preventDefault();
				if (this.slash) {
					this.#slashClosed = `${this.slash.from}/${this.slash.query}`;
					this.slash = null;
				} else if (this.at) {
					this.#atClosed = this.at.from;
					this.at = null;
				}
			};
			window.addEventListener("keydown", onKey, true);
			return () => window.removeEventListener("keydown", onKey, true);
		});

		// While either list is open the host may fetch what it offers (the blocks of the workspace canvas).
		$effect(() => {
			const references = host.references;
			if (!references || !this.#picking) return;
			untrack(() => references.picking?.(true));
			return () => references.picking?.(false);
		});

		// The right to write can go while the picker is open.
		$effect(() => {
			if (!host.canReference) untrack(() => this.closePicker(false));
		});
	}

	readonly slashOptions = $derived.by((): SlashOption[] => {
		const { page, canReference, canAttach } = this.#host;
		const offers = this.#host.references?.offers ?? { blocks: true, repos: true };
		const query = this.slash?.query.trim().toLowerCase() ?? "";
		const all: SlashOption[] = [
			...(page && canReference ? BLOCK_ITEMS.map((item) => ({ id: `blocks:${item.id}` as const, label: item.label, glyph: item.glyph, description: item.description, section: "Blocks" as const, ...(item.badge ? { badge: item.badge } : {}) })) : []),
			// Mods' views for docs (the `doc.block` slot): each a block drawn live in the doc.
			...(page && canReference ? (page.blockViews?.() ?? []).map((entry) => ({ id: `view:${entry.key}` as const, label: entry.view.title, glyph: "◧", description: `From the ${entry.mod} mod`, section: "Blocks" as const })) : []),
			...TEXT_KINDS.map((kind) => ({ id: kind, label: KIND_LABEL[kind], glyph: KIND_GLYPH[kind], ...(kind === "math" ? { description: "A block of TeX, drawn: $$ … $$" } : {}) })),
			{ id: "math-inline", label: "Inline math", glyph: "$", description: "TeX in the line: $ … $" },
			{ id: "divider", label: "Divider", glyph: "—" },
			// A doc offers it under Blocks; a spec or a note, where plans write their tables, offers it here.
			...(page && canReference ? [] : [{ id: "schema" as const, label: "Schema", glyph: "⊟" }]),
			...(canAttach ? [{ id: "attach" as const, label: "Image or file", glyph: "+" }] : []),
			...(canReference
				? [
						...(offers.objects ? [{ id: "ref-object" as const, label: "Embed an object…", glyph: "◫", description: "An item, prototype, file or run, shown live" }] : []),
						...(offers.people ? [{ id: "mention" as const, label: "Mention a person or agent…", glyph: "@" }] : []),
						...(offers.blocks ? [{ id: "ref-block" as const, label: "Reference a block…", glyph: "↗" }] : []),
						...(offers.repos ? [{ id: "ref-repo" as const, label: "Mention a repository…", glyph: "@" }] : []),
					]
				: []),
		];
		// A doc's own picker covers images and files: "Image or file" would only upload around the library.
		const inDoc = page ? all.filter((option) => option.id !== "attach" && option.id !== "ref-block") : all;
		// After other text on the line only what stands in a line fits: the rest would turn the whole line into something else.
		const shown = this.slash?.pos === null ? inDoc.filter((option) => option.id === "ref-repo" || option.id === "mention" || option.id === "math-inline") : inDoc;
		return query ? shown.filter((option) => option.label.toLowerCase().includes(query)) : shown;
	});

	/**
	 * "/" and a few letters up to the caret, at the start of a line or after a space, in text that is not code. The menu
	 * offers blocks only when they are all a paragraph of the document itself holds; elsewhere it offers mentions.
	 */
	slashAt(instance: Editor): SlashMenuOpen | null {
		if (!this.#host.showBlocks || !instance.isEditable || !instance.isFocused) return null;
		const selection = instance.state.selection;
		const at = selection.$from;
		const paragraph = at.parent;
		const typed = selection.empty && paragraph.isTextblock && !paragraph.type.spec.code && !at.marks().some((mark) => mark.type.name === "code") ? /(?:^|\s)\/([\w -]{0,20})$/.exec(paragraph.textBetween(0, at.parentOffset, undefined, "￼")) : null;
		if (!typed) {
			this.#slashClosed = null;
			return null;
		}
		const query = typed[1] ?? "";
		const from = at.pos - query.length - 1;
		const key = `${from}/${query}`;
		if (this.#slashClosed === key) return null;
		this.#slashClosed = null;
		const alone = at.depth === 1 && paragraph.type.name === "paragraph" && paragraph.childCount === 1 && paragraph.textContent === `/${query}` && at.parentOffset === paragraph.content.size;
		const caret = instance.view.coordsAtPos(at.pos);
		if (this.slash?.query !== query) this.slashIndex = 0;
		return { pos: alone ? at.before(1) : null, from, to: at.pos, query, left: caret.left, top: caret.bottom };
	}

	chooseSlash = (option: SlashOption | undefined): void => {
		const instance = this.#host.editor;
		const open = this.slash;
		if (!instance || !open || !option) return;
		const apply = this.#handles.apply.bind(this.#handles);
		this.slash = null;
		const doc = instance.state.doc;
		if (option.id === "math-inline") {
			// The "/…" goes and empty math stands in its place, open to type its TeX.
			const math = instance.schema.nodes.mathInline;
			if (!math) return;
			const tr = new Transform(doc);
			tr.replaceWith(open.from, open.to, math.create());
			apply({ tr, pos: open.from });
			return;
		}
		if (open.pos === null) {
			// After other text: only the "/…" goes, and the mention is put where it was.
			if (option.id !== "ref-repo" && option.id !== "mention") return;
			const tr = new Transform(doc);
			tr.delete(open.from, open.to);
			if (!apply({ tr, pos: open.from }, false)) return;
			this.openPicker(option.id === "mention" ? "kind:person" : "repo", { kind: "range", from: open.from, to: open.from, inline: true }, { left: open.left, top: open.top });
			return;
		}
		const paragraph = doc.nodeAt(open.pos);
		if (!paragraph || paragraph.type.name !== "paragraph") return;
		// The "/…" goes, then the now empty paragraph becomes what was chosen: one step.
		const tr = new Transform(doc);
		tr.delete(open.pos + 1, open.pos + 1 + paragraph.content.size);
		let pos = open.pos;
		if (option.id.startsWith("view:")) {
			const block = viewBlockOf({ view: option.id.slice(5), label: option.label });
			if (!block) return;
			const made = instance.schema.nodes.viewBlock!.create(viewBlockAttrs(block));
			tr.replaceWith(open.pos, open.pos + 2, [made, instance.schema.nodes.paragraph!.create()]);
			apply({ tr, pos: open.pos + made.nodeSize });
			return;
		}
		if (option.id === "schema") {
			const made = newSchema(instance.schema);
			tr.replaceWith(open.pos, open.pos + 2, [made, instance.schema.nodes.paragraph!.create()]);
			apply({ tr, pos: open.pos + made.nodeSize });
			return;
		} else if (option.id === "divider") {
			tr.replaceWith(open.pos, open.pos + 2, [instance.schema.nodes.horizontalRule!.create(), instance.schema.nodes.paragraph!.create()]);
			pos = open.pos + 1;
		} else if (option.id.startsWith("blocks:")) {
			const item = option.id.slice(7) as BlockItem;
			const schema = instance.schema;
			if (item === "schema") {
				const made = newSchema(schema);
				tr.replaceWith(open.pos, open.pos + 2, [made, schema.nodes.paragraph!.create()]);
				apply({ tr, pos: open.pos + made.nodeSize });
				return;
			}
			if (item === "decisions") {
				// One empty row to start from, open until someone settles it.
				const made = schema.nodes.decisions!.create(decisionsAttrs([{ key: "", value: "", state: "open", why: "" }]));
				tr.replaceWith(open.pos, open.pos + 2, [made, schema.nodes.paragraph!.create()]);
				apply({ tr, pos: open.pos + made.nodeSize });
				return;
			}
			if (item === "cards" || item === "table") {
				const made =
					item === "cards"
						? schema.nodes.cards!.create()
						: schema.nodes.table!.create(null, [
								schema.nodes.tableRow!.create(null, [schema.nodes.tableHeader!.create(null, schema.nodes.paragraph!.create()), schema.nodes.tableHeader!.create(null, schema.nodes.paragraph!.create())]),
								schema.nodes.tableRow!.create(null, [schema.nodes.tableCell!.create(null, schema.nodes.paragraph!.create()), schema.nodes.tableCell!.create(null, schema.nodes.paragraph!.create())]),
							]);
				tr.replaceWith(open.pos, open.pos + 2, [made, schema.nodes.paragraph!.create()]);
				apply({ tr, pos: item === "table" ? open.pos + 3 : open.pos + made.nodeSize });
				return;
			}
			if (!apply({ tr, pos }, false)) return;
			const line = instance.state.doc.nodeAt(open.pos);
			if (line) this.openPicker(`kind:${item}`, { kind: "replace", pos: open.pos, node: line, inline: false }, { left: open.left, top: open.top });
			return;
		} else if (option.id === "ref-block" || option.id === "ref-repo" || option.id === "ref-object" || option.id === "mention") {
			// The line is emptied now; what is picked takes its place.
			if (!apply({ tr, pos }, false)) return;
			const line = instance.state.doc.nodeAt(open.pos);
			const scope = ({ "ref-block": "block", "ref-repo": "repo", "ref-object": "kind:object", mention: "kind:person" } as const)[option.id];
			if (line) this.openPicker(scope, { kind: "replace", pos: open.pos, node: line, inline: option.id === "ref-repo" || option.id === "mention" }, { left: open.left, top: open.top });
			return;
		} else if (option.id !== "attach" && option.id !== "paragraph") {
			const turned = turnInto(tr.doc, open.pos, option.id as TextKind);
			if (turned) {
				for (const step of turned.tr.steps) tr.step(step);
				pos = turned.pos;
			}
		}
		apply({ tr, pos });
		if (option.id === "attach") {
			// The picture takes the empty line's place: it goes right above it.
			this.#handles.pickerGap = open.pos;
			this.#host.picker?.click();
		}
	};

	/** Before the editor's own keys: while the menu is open, Enter chooses and the arrows move in it. */
	slashKey(event: KeyboardEvent): boolean {
		const slash = this.slash;
		if (!slash || this.slashOptions.length === 0) return false;
		const count = this.slashOptions.length;
		if (event.key === "ArrowDown") this.slashIndex = (this.slashIndex + 1) % count;
		else if (event.key === "ArrowUp") this.slashIndex = (this.slashIndex - 1 + count) % count;
		else if (event.key === "Enter" || event.key === "Tab") this.chooseSlash(this.slashOptions[Math.min(this.slashIndex, count - 1)]);
		else if (event.key === "Escape") {
			// Only the menu closes: whatever the editor sits in (the canvas) does not also take the key.
			event.stopPropagation();
			this.#slashClosed = `${slash.from}/${slash.query}`;
			this.slash = null;
		} else return false;
		return true;
	}

	readonly atOptions = $derived.by((): ReferenceOption[] => {
		const open = this.at;
		const references = this.#host.references;
		if (!open || !references) return [];
		const query = open.query.trim().toLowerCase();
		// A host that searches itself (the org's objects) answers the words; the others are filtered here.
		const searched = references.search?.("any", open.query) ?? null;
		const all = searched ?? references.options("any");
		const matches = query && !searched ? all.filter((option) => option.title.toLowerCase().includes(query)) : all;
		// "@16 Dec", "@tomorrow", "@2026-12-16": the day first, linking to the calendar (`[[date:…]]`).
		const day = query ? readDay(open.query) : null;
		const date: ReferenceOption[] = day ? [{ id: `date:${day}`, kind: "date", title: dayLabel(day), meta: day, group: "Date", ref: { kind: "date", target: day, title: dayLabel(day) } }] : [];
		return [...date, ...matches];
	});

	/**
	 * "@" and what follows it, up to the caret, where a mention could be meant:
	 * at the start of a word, in text that is not code. Anything that matches
	 * nothing (an address, a handle, "@@") is simply text: the list only shows
	 * while something matches.
	 */
	atAt(instance: Editor): MentionOpen | null {
		if (!this.#host.canReference || !instance.isEditable || !instance.isFocused) return null;
		const selection = instance.state.selection;
		const caret = selection.$from;
		const typed = selection.empty && caret.parent.isTextblock && !caret.parent.type.spec.code && !caret.marks().some((mark) => mark.type.name === "code") ? /(?:^|[\s(\[{"'“‘])@([^\s@][^@]{0,39})?$/.exec(caret.parent.textBetween(0, caret.parentOffset, undefined, "￼")) : null;
		if (!typed) {
			this.#atClosed = null;
			return null;
		}
		const query = typed[1] ?? "";
		const from = caret.pos - query.length - 1;
		if (this.#atClosed === from) return null;
		this.#atClosed = null;
		if (this.at?.query !== query) this.atIndex = 0;
		const place = instance.view.coordsAtPos(from);
		return { from, to: caret.pos, query, left: place.left, top: place.bottom };
	}

	/** Puts the mention where the "@…" is. A block that is not in this container yet is linked first. */
	chooseAt = async (option: ReferenceOption | undefined): Promise<void> => {
		const open = this.at;
		const host = this.#host.references;
		const instance = this.#host.editor;
		if (!open || !host || !instance || !option || this.atBusy) return;
		this.atBusy = option.id;
		let ref: Reference;
		try {
			ref = option.kind === "date" ? option.ref : await host.pick(option);
		} catch (err) {
			host.failed?.(err);
			return;
		} finally {
			this.atBusy = null;
		}
		const chip = instance.isDestroyed || !instance.isEditable ? null : referenceNode(instance.schema, ref, true);
		if (!chip) return;
		const doc = instance.state.doc;
		// When the "@…" is no longer where it was typed (someone else wrote above it), the mention goes where the caret is.
		const still = open.to <= doc.content.size && doc.textBetween(open.from, open.to, undefined, "￼") === `@${open.query}`;
		const { from, to } = still ? open : instance.state.selection;
		const tr = instance.state.tr.replaceWith(from, to, [chip, instance.schema.text(" ")]);
		instance.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + chip.nodeSize + 1)).scrollIntoView());
		instance.view.focus();
	};

	/** Before the editor's own keys: while the list is open, Enter chooses and the arrows move in it. */
	atKey(event: KeyboardEvent): boolean {
		const at = this.at;
		const count = this.atOptions.length;
		if (!at || count === 0) return false;
		if (event.key === "ArrowDown") this.atIndex = (this.atIndex + 1) % count;
		else if (event.key === "ArrowUp") this.atIndex = (this.atIndex - 1 + count) % count;
		else if (event.key === "Enter" || event.key === "Tab") void this.chooseAt(this.atOptions[Math.min(this.atIndex, count - 1)]);
		else if (event.key === "Escape") {
			// Only the list closes: whatever the editor sits in does not also take the key.
			event.stopPropagation();
			this.#atClosed = at.from;
			this.at = null;
		} else return false;
		return true;
	}

	readonly refOptions = $derived.by((): ReferenceOption[] => {
		const open = this.refPicker;
		const references = this.#host.references;
		if (!open || !references) return [];
		const searched = references.search?.(open.scope, this.refQuery);
		if (searched) return searched;
		const query = this.refQuery.trim().toLowerCase();
		const all = references.options(open.scope);
		return query ? all.filter((option) => `${option.title} ${option.meta ?? ""}`.toLowerCase().includes(query)) : all;
	});
	readonly refShown = $derived(this.refOptions.some((option) => option.id === this.refActive) ? this.refActive : (this.refOptions[0]?.id ?? null));
	readonly #picking = $derived(this.refPicker !== null || this.at !== null);

	openPicker(scope: ReferenceScope, into: PickerPlace, where: { left: number; top: number }): void {
		if (!this.#host.canReference) return;
		this.refQuery = "";
		this.refActive = null;
		this.refBusy = null;
		this.refPicker = { scope, trail: [], into, ...where };
	}

	/** An option that leads on (a repository) was picked: the picker lists what is in it. */
	#pickerInto(scope: ReferenceScope): void {
		const open = this.refPicker;
		if (!open) return;
		this.refQuery = "";
		this.refActive = null;
		this.refPicker = { ...open, scope, trail: [...open.trail, open.scope] };
	}

	/** Back to the scope the picker came from. */
	pickerBack = (): void => {
		const open = this.refPicker;
		if (!open?.trail.length) return;
		this.refQuery = "";
		this.refActive = null;
		this.refPicker = { ...open, scope: open.trail.at(-1)!, trail: open.trail.slice(0, -1) };
	};

	/** Closes the picker; with `refocus` the caret goes back into the text. */
	closePicker = (refocus = true): void => {
		if (!this.refPicker) return;
		this.refPicker = null;
		this.refBusy = null;
		const editor = this.#host.editor;
		if (refocus && editor && !editor.isDestroyed && editor.isEditable) editor.view.focus();
	};

	pickReference = async (id: string): Promise<void> => {
		const open = this.refPicker;
		const host = this.#host.references;
		const instance = this.#host.editor;
		const option = this.refOptions.find((candidate) => candidate.id === id);
		if (!open || !host || !instance || !option || this.refBusy) return;
		if (option.next) {
			this.#pickerInto(option.next);
			return;
		}
		this.refBusy = id;
		let ref: Reference;
		try {
			// A block that is not in this container yet is linked first.
			ref = await host.pick(option);
		} catch (err) {
			if (this.refPicker === open) this.refBusy = null;
			host.failed?.(err);
			return;
		}
		if (this.refPicker !== open) return;
		this.closePicker(false);
		if (!instance.isDestroyed) this.#insertReference(instance, ref, open.into);
	};

	#insertReference(instance: Editor, ref: Reference, into: PickerPlace): void {
		const schema = instance.schema;
		const doc = instance.state.doc;
		const node = referenceNode(schema, ref, into.inline);
		if (!node) return;
		if (into.kind === "range") {
			// When the text moved meanwhile (someone else wrote above it), the mention goes where the caret is.
			const { from, to } = into.to <= doc.content.size && doc.resolve(into.from).parent.isTextblock ? into : instance.state.selection;
			// A space after the mention, unless the text after it starts with one.
			const spaced = !/^\s/.test(doc.textBetween(to, Math.min(to + 1, doc.resolve(to).end()), undefined, "￼"));
			const tr = instance.state.tr.replaceWith(from, to, spaced ? [node, schema.text(" ")] : [node]);
			instance.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + node.nodeSize + (spaced ? 1 : 0))).scrollIntoView());
			instance.view.focus();
			return;
		}
		// A mention stands in a line of text, with room to go on writing after it.
		const block = into.inline ? schema.nodes.paragraph!.create(null, [node, schema.text(" ")]) : node;
		let gap: number;
		if (into.kind === "replace") {
			const spot = relocate(doc, into);
			if (spot && spot.depth === 0 && spot.node.type.name === "paragraph" && spot.node.content.size === 0) {
				const tr = new Transform(doc);
				// After a card there is a line to go on writing in.
				tr.replaceWith(spot.pos, spot.pos + spot.node.nodeSize, into.inline ? [block] : [block, schema.nodes.paragraph!.create()]);
				if (this.#handles.apply({ tr, pos: into.inline ? spot.pos : spot.pos + block.nodeSize }, true, "end")) reveal(instance);
				return;
			}
			gap = spot ? gapAfter(doc, spot.pos) : doc.content.size;
		} else gap = gapBelow(doc, into.above);
		if (this.#handles.apply(insertBlocks(doc, gap, [block]), true, "end")) reveal(instance);
	}

	/** "Reference a block below…" / "Mention a repository below…" in the block's menu. */
	pickBelow = (scope: "block" | "repo"): void => {
		const block = this.#handles.held;
		const rect = this.#host.grip?.getBoundingClientRect();
		if (!block || !rect) return;
		// The menu closes itself (and lets go of the block) right after this.
		this.openPicker(scope, { kind: "below", above: block.node, inline: scope === "repo" }, { left: rect.left, top: rect.bottom });
	};
}

/** Brings what was just put in into view, once the caret is there: in a long spec it may be below the fold. */
function reveal(instance: Editor): void {
	void tick()
		.then(tick)
		.then(() => {
			if (!instance.isDestroyed && instance.isEditable) instance.view.dispatch(instance.state.tr.scrollIntoView());
		});
}
