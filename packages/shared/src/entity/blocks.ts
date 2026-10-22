/**
 * The block rules every surface asks: may a block be given as context, may it be linked into a project, what is it
 * called. Each answers from the block's kind (`builtin.ts`) and the block's own state, in one place.
 */
import { blockTitle, hasNoteText, type Block } from "../canvas/model.ts";
import { specSummary } from "../canvas/spec.ts";
import { titleFromMarkdown } from "../doc/markdown.ts";
import "./builtin.ts";
import { kindOf } from "./kinds.ts";

const kindOfBlock = (block: Pick<Block, "type">) => kindOf({ kind: "block", blockType: block.type });

/**
 * May be given as context (picked, pinned, linked, dropped on a chat). A mirror stands for its source and is context
 * while it is shown; a hidden mirror and an archived block are not, whatever their kind.
 */
export const contextual = (block: Block): boolean => !!kindOfBlock(block)?.contextual && !block.archived && !(block.type === "mirror" && block.hidden);

/**
 * May be linked or copied into another document as itself, by its kind alone: not furniture (a chat log, a setup
 * placeholder, the legacy project frame) and not a proxy of something else (a mirror shows a block of another sheet).
 */
export const linkable = (block: Pick<Block, "type">): boolean => {
	const kind = kindOfBlock(block);
	return !!kind?.contextual && !kind.proxy;
};

/**
 * What a block is called in chips, tiles, lists, prompts and a doc's embeds. A note or spec is called by its text
 * (`noteText`, when the caller has it): the title stored on the block is only what it was when it was made.
 */
export function titleOfBlock(block: Block, noteText?: string | null): string {
	if (noteText != null && hasNoteText(block)) {
		const live = block.type === "spec" ? specSummary(noteText).title : titleFromMarkdown(noteText, "");
		if (live) return live;
	}
	return (kindOfBlock(block)?.title?.(block) ?? blockTitle(block)) || "Untitled";
}
