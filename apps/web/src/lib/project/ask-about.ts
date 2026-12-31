/**
 * "Ask about" on canvas blocks: the shell's Ask panel opens with the blocks as "Looking at" chips (`block:<id>`, the
 * entity key Ask sends) and its composer started with `About "<title>": `. Without a panel (a page outside the
 * shell) the Ask command opens it instead. The panel, the chips' registry and the command are given.
 */
import type { AskChip } from "#lib/ask/ask-context.svelte.ts";

/** Where the canvas puts its chips; the canvas page clears them when it goes. */
export const CANVAS_ASK_SOURCE = "canvas.ask";

export interface AskAboutDeps {
	/** The "Looking at" registry (`askContext`). */
	context: { set(source: string, chips: readonly AskChip[]): unknown };
	/** The shell's right panel, when the page has one. */
	panel?: { askAbout(text: string): void } | null;
	/** Runs a command by id (`commands.run`): true when it ran. */
	run?(id: string): boolean;
}

/** The composer's start for these titles: `About "Plan", "Notes": `, or `About this: ` with none. */
export function askAboutText(titles: readonly string[]): string {
	return titles.length ? `About "${titles.join('", "')}": ` : "About this: ";
}

/** The blocks as "Looking at" chips, each once. */
export function blockChips(blocks: readonly { id: string; title: string }[]): AskChip[] {
	const seen = new Set<string>();
	return blocks.flatMap((block) => {
		if (seen.has(block.id)) return [];
		seen.add(block.id);
		return [{ ref: `block:${block.id}`, label: block.title || "Untitled", icon: "shapes" as const }];
	});
}

/** Opens Ask about these blocks. */
export function askAboutBlocks(blocks: readonly { id: string; title: string }[], deps: AskAboutDeps): void {
	const chips = blockChips(blocks);
	deps.context.set(CANVAS_ASK_SOURCE, chips);
	const text = askAboutText(chips.map((chip) => chip.label));
	if (deps.panel) return deps.panel.askAbout(text);
	deps.run?.("ask");
}
