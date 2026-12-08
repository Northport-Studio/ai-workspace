/**
 * The Screens tab of a project: which prototype is picked, which screen shows large (or all of them), and the review
 * of the picked prototype (`PrototypePageState`). Kept by the project page, so a pick outlives the tab.
 */
import { untrack } from "svelte";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { PrototypePageState } from "#lib/prototypes/prototype-page.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export class ProjectScreens {
	/** The prototype picked; null: the first. */
	chosen = $state<string | null>(null);
	/** The screen shown large. */
	shown = $state<string | null>(null);
	/** All screens are shown. */
	all = $state(false);

	constructor(
		private readonly session: WorkspaceSession,
		private readonly canvas: () => CanvasState | null,
	) {}

	readonly blocks = $derived.by(() => this.canvas()?.prototypes.list ?? []);
	readonly blockId = $derived.by(() => (this.chosen && this.blocks.some((block) => block.id === this.chosen) ? this.chosen : (this.blocks[0]?.id ?? null)));
	readonly proto = $derived.by(() => {
		const id = this.blockId;
		const canvas = this.canvas();
		if (!id || !canvas) return null;
		return untrack(() => new PrototypePageState({ canvas, library: null, chats: null }, this.session, id, { screen: () => this.shown, show: (screen) => (this.shown = screen) }));
	});

	/** Another prototype from the list: one screen large, the first. */
	pick(id: string): void {
		this.chosen = id;
		this.all = false;
		this.shown = null;
	}
}
