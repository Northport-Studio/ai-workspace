/**
 * A project's History page (W25), pure: one file's diff cut into the hunks the API reverts one at a time (each as
 * the diff shows it, `@@` line first, the file's `diff --git`, `---` and `+++` lines left out), in the order the
 * DiffView draws them (`parseUnified`); what a revert asks before it runs; and what it says once done.
 */

import { plural } from "@yard/shared";

/** The hunks of one file's unified diff, as text: the same cut the API makes (`hunksOf` in `v1/history.ts`). */
export function hunkTexts(diff: string): string[] {
	const hunks: string[][] = [];
	for (const line of diff.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n")) {
		if (line.startsWith("@@")) hunks.push([line]);
		else if (line.startsWith("diff --git")) continue;
		else if (hunks.length && /^[ +\-\\]/.test(line) && !line.startsWith("--- ") && !line.startsWith("+++ ")) hunks.at(-1)!.push(line);
	}
	return hunks.map((h) => `${h.join("\n")}\n`);
}

export type RevertMode = "revert" | "restore" | "file" | "hunk";

export interface RevertAsk {
	sha: string;
	mode: RevertMode;
	path?: string;
	/** For `hunk`: which of the file's hunks (`hunkTexts`), and its text. */
	index?: number;
	hunk?: string;
}

/** The confirm's title, body and button for a revert. */
export function revertWords(ask: RevertAsk): { title: string; body: string; confirm: string; danger: boolean } {
	const short = ask.sha.slice(0, 7);
	switch (ask.mode) {
		case "restore":
			return { title: `Restore the project to ${short}?`, body: "Every file goes back to how it was at this commit, in a new commit. Later changes stay in the history and can be brought back.", confirm: "Restore", danger: true };
		case "file":
			return { title: `Revert ${ask.path} from ${short}?`, body: "A new commit undoes what this commit changed in this file. Parts changed again since are left as they are.", confirm: "Revert file", danger: false };
		case "hunk":
			return { title: `Revert this change in ${ask.path}?`, body: `A new commit undoes change ${(ask.index ?? 0) + 1} of this file in ${short}. The rest of the commit stays.`, confirm: "Revert change", danger: false };
		default:
			return { title: `Revert ${short}?`, body: "A new commit undoes what this one changed. Nothing in the history is lost.", confirm: "Revert", danger: false };
	}
}

/** The toast once a revert is done. */
export function revertDone(ask: RevertAsk, result: { sha: string | null; skipped?: number }): string {
	const short = ask.sha.slice(0, 7);
	if (!result.sha) return "Nothing changed: the project already reads that way.";
	const kept = result.skipped ? ` (${plural(result.skipped, "part")} changed since ${result.skipped === 1 ? "was" : "were"} left)` : "";
	switch (ask.mode) {
		case "restore":
			return `Restored the project to ${short}`;
		case "file":
			return `Reverted ${ask.path} from ${short}${kept}`;
		case "hunk":
			return `Reverted a change in ${ask.path}`;
		default:
			return `Reverted ${short}`;
	}
}
