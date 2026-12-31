/**
 * The canvas's keyboard: when it has the keys (`canvasHasFocus`) and the commands it provides (Escape, Select all,
 * Undo/Redo, modes, Fit, Open, Delete, nudges). The commands themselves are rows of the registry's table
 * (`lib/commands/defaults.ts`, `canvas.*`, late: heard after a focused menu or editor has had the key). The toolbar's
 * own keys (Add, Note, Upload, …) are provided beside the toolbar (`toolbar.svelte.ts`); Space and Alt let go are
 * heard by `canvasGestures`.
 */
import type { CanvasState } from "./canvas.svelte.ts";
import { commands as appCommands, type CommandRegistry } from "#lib/commands/registry.svelte.ts";

/** The expanded block's pane beside the canvas (inside the canvas root): it has its own keys and its own drops. */
export const EXPAND_PANE = "[data-expand-pane]";

/**
 * The canvas takes keys when focus is inside it or nowhere in particular. Not while it is in the expanded
 * block's pane: the keys there are the pane's (its note's own Undo, its buttons).
 */
export function canvasHasFocus(root: HTMLElement): boolean {
	const active = document.activeElement;
	if (active?.closest(EXPAND_PANE)) return false;
	return !active || active === document.body || root.contains(active);
}

/** A handler's argument when a key ran it; the palette runs a command with none. */
export function keyPress(args: unknown): KeyboardEvent | null {
	return !!args && typeof args === "object" && "key" in args ? (args as KeyboardEvent) : null;
}

/** What the canvas keys need of the registry. */
export type CanvasCommandHost = Pick<CommandRegistry, "provide" | "enter">;

/**
 * Provides the canvas's commands for the canvas at `root`, and turns the `canvas` context on; returns what takes them
 * away. A key press is the canvas's while it has the focus (`canvasHasFocus`), else it is passed on; the palette's
 * run is always the canvas's on the page.
 */
export function canvasKeys(root: HTMLElement, canvas: CanvasState, focusCanvas: () => void, registry: CanvasCommandHost = appCommands): () => void {
	const hasFocus = () => canvasHasFocus(root);
	const ours = (args: unknown) => !keyPress(args) || hasFocus();
	/** A handler that runs only while the key is ours; otherwise it passes it on. */
	const when = (run: (event: KeyboardEvent | null) => void | boolean) => (args?: unknown) => (ours(args) ? run(keyPress(args)) : false);
	const nudge = (event: KeyboardEvent | null) => {
		const step = event?.shiftKey ? 10 : 1;
		const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
		const move = event ? by[event.key] : undefined;
		if (!move) return false;
		canvas.nudge(move[0], move[1]);
	};
	const offs = [
		registry.enter("canvas"),
		registry.provide("canvas.escape", () => {
			// "Link a block" is cancelled first, then the open spec closes, as an expanded block does.
			if (canvas.specs.linkingFor) canvas.specs.linkingFor = null;
			else if (canvas.specs.openId) {
				canvas.specs.close();
				focusCanvas();
			} else if (canvas.prototypes.openId) {
				canvas.prototypes.close();
				focusCanvas();
			} else if (canvas.expandedId) {
				canvas.collapse();
				focusCanvas();
			} else if (hasFocus()) canvas.select([]);
			// Escape is only looked at, never taken: menus, editors and the Inspect layer keep theirs.
			return false;
		}),
		registry.provide("canvas.selectAll", when(() => void canvas.selectAll())),
		registry.provide("canvas.undo", when(() => void canvas.undo())),
		registry.provide("canvas.redo", when(() => void canvas.redo())),
		// ⌘Y is not a redo on a Mac: only the Control key's.
		registry.provide("canvas.redoCtrlY", when((event) => (event && !event.ctrlKey ? false : void canvas.redo()))),
		registry.provide("canvas.selectMode", when(() => canvas.setMode("select"))),
		registry.provide("canvas.handMode", when(() => canvas.setMode("hand"))),
		registry.provide("canvas.fit", when(() => void canvas.fit())),
		registry.provide("canvas.nearest", when(() => void canvas.goToNearest())),
		// Space on a focused button presses it; anywhere else it pans while held.
		registry.provide("canvas.pan", when((event) => (event?.target instanceof HTMLButtonElement ? false : void (canvas.spaceHeld = true)))),
		registry.provide(
			"canvas.open",
			when((event) => {
				// The one selected block opens: a note in the pane to write in, a group, a picture, a repository.
				const block = canvas.singleSelection;
				if (!block || event?.target instanceof HTMLButtonElement) return false;
				if (block.type === "link" || block.type === "file") canvas.expand(block.id);
				else canvas.activate(block.id);
			}),
		),
		registry.provide("canvas.delete", when(() => (canvas.selection.size > 0 ? void canvas.askDelete() : false))),
		registry.provide("canvas.nudge", when(nudge)),
	];
	return () => offs.forEach((off) => off());
}
