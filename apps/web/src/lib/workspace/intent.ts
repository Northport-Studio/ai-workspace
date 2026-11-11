/**
 * What a draft starts, read from what was written: a question is asked (Ask), anything else is a project. Only
 * while the person has not picked the mode by hand; the composer's line says so ("A question switches it to Ask").
 */
import type { WorkMode } from "@yard/shared/ui";

/** The words end in a question mark (trailing spaces and closing quotes or brackets aside). */
export function isQuestion(text: string): boolean {
	return /\?["'”’)\]]*\s*$/.test(text.trim()) && text.trim().length > 1;
}

/**
 * The mode after typing `text`: Project becomes Ask on a question, and a switch the draft made itself goes back once
 * it is no longer one. `auto` says whether the mode now is the draft's own pick.
 */
export function modeFromText(text: string, mode: WorkMode, chosen: boolean, auto: boolean): { mode: WorkMode; auto: boolean } {
	if (chosen) return { mode, auto: false };
	const asks = isQuestion(text);
	if (asks && mode === "work") return { mode: "ask", auto: true };
	if (!asks && auto && mode === "ask") return { mode: "work", auto: false };
	return { mode, auto };
}
