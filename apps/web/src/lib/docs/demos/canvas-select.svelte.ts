import type { CanvasMode, ContextBoxItem } from "@yard/shared/ui";

export interface DemoBlock {
	id: string;
	kind: "note" | "image" | "repo" | "link";
	title: string;
	x: number;
	y: number;
	width: number;
}

/** Sample blocks: nothing here is saved or sent anywhere. */
const BLOCKS: DemoBlock[] = [
	{ id: "note", kind: "note", title: "Bulk select in the asset library", x: 24, y: 24, width: 230 },
	{ id: "image", kind: "image", title: "selection-sketch.png", x: 280, y: 20, width: 190 },
	{ id: "link", kind: "link", title: "Asset library research", x: 494, y: 34, width: 190 },
	{ id: "repo", kind: "repo", title: "northport/atlas", x: 300, y: 196, width: 230 },
];

/**
 * The canvas basics on sample data: select, add to the selection, group, switch between Select and Hand and pan.
 * The real canvas lives in `apps/web/src/lib/canvas`; this keeps only the rules a reader needs to see.
 */
export class CanvasSelectDemo {
	mode = $state<CanvasMode>("select");
	selected = $state<string[]>([]);
	/** Blocks gathered into the one group this demo can make, with the group's place on the canvas. */
	group = $state<{ ids: string[]; x: number; y: number } | null>(null);
	pan = $state({ x: 0, y: 0 });
	/** What the last action did, read out to the reader. */
	said = $state("Click a block. Shift-click adds another.");

	readonly blocks = BLOCKS;
	loose = $derived(this.blocks.filter((b) => !this.group?.ids.includes(b.id)));
	groupItems = $derived<ContextBoxItem[]>(
		(this.group?.ids ?? []).map((id) => {
			const b = this.blocks.find((block) => block.id === id)!;
			return { id: b.id, kind: b.kind, title: b.title, ...(b.kind === "repo" ? { meta: "main" } : b.kind === "link" ? { meta: "docs.example.com" } : {}) };
		}),
	);
	/** What is written in the work composer. */
	draft = $state("");
	/** The selection as the work composer's chips. */
	chips = $derived(this.selected.map((id) => ({ id, label: id === "group" ? "Asset library" : (this.blocks.find((b) => b.id === id)?.title ?? id), kind: id === "group" ? "Group" : "Block" })));
	summary = $derived(this.selected.length === 0 ? "nothing selected" : this.selected.map((id) => (id === "group" ? "Group" : this.blocks.find((b) => b.id === id)?.title)).join(", "));

	#drag: { x: number; y: number; pan: { x: number; y: number } } | null = null;

	press(id: string, shift: boolean) {
		if (this.mode === "hand") return;
		if (shift) this.selected = this.selected.includes(id) ? this.selected.filter((s) => s !== id) : [...this.selected, id];
		else this.selected = [id];
		this.said = this.selected.length > 1 ? `${this.selected.length} blocks selected. Group them, or start work on them from the composer.` : "Selected. Shift-click another block to add it.";
	}

	clear() {
		if (this.mode !== "select" || this.selected.length === 0) return;
		this.selected = [];
		this.said = "Selection cleared.";
	}

	selectAll() {
		this.selected = [...this.loose.map((b) => b.id), ...(this.group ? ["group"] : [])];
		this.said = "Everything selected.";
	}

	groupSelection() {
		const ids = this.selected.filter((id) => id !== "group");
		if (ids.length < 2 || this.group) return;
		const first = this.blocks.filter((b) => ids.includes(b.id));
		this.group = { ids, x: Math.min(...first.map((b) => b.x)), y: Math.min(...first.map((b) => b.y)) };
		this.selected = ["group"];
		this.said = "Grouped. In Yard a group is one block you can open, move and hand to an agent as context.";
	}

	ungroup() {
		if (!this.group) return;
		this.selected = this.group.ids;
		this.group = null;
		this.said = "Ungrouped: the blocks are back on the canvas.";
	}

	setMode(mode: CanvasMode) {
		this.mode = mode;
		if (mode === "hand") this.said = "Hand mode: drag anywhere to move around. Press V to go back to Select.";
		else this.said = "Select mode: click blocks to select them.";
	}

	/** The work composer's Start work: in Yard a project starts with the selection as its context. */
	startWork() {
		this.said = `In Yard this starts a project${this.draft.trim() ? ` for “${this.draft.trim()}”` : ""} with ${this.summary} as the agent's context.`;
		this.draft = "";
	}

	grab(event: PointerEvent) {
		if (this.mode !== "hand") return;
		this.#drag = { x: event.clientX, y: event.clientY, pan: { ...this.pan } };
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}

	move(event: PointerEvent) {
		if (!this.#drag) return;
		const clamp = (v: number) => Math.max(-160, Math.min(160, v));
		this.pan = { x: clamp(this.#drag.pan.x + event.clientX - this.#drag.x), y: clamp(this.#drag.pan.y + event.clientY - this.#drag.y) };
	}

	release() {
		this.#drag = null;
	}

	/** The canvas's own keys, while the demo has focus. */
	key(event: KeyboardEvent) {
		const mod = event.metaKey || event.ctrlKey;
		const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
		const done = () => event.preventDefault();
		if (mod && key === "a") return done(), this.selectAll();
		if (mod && key === "g") return done(), event.shiftKey ? this.ungroup() : this.groupSelection();
		if (mod || event.altKey) return;
		if (key === "v") return this.setMode("select");
		if (key === "h") return this.setMode("hand");
		if (key === "Escape") return this.clear();
	}

	reset() {
		this.mode = "select";
		this.selected = [];
		this.group = null;
		this.pan = { x: 0, y: 0 };
		this.said = "Click a block. Shift-click adds another.";
	}
}
