/**
 * Words and tones of the review digest's UI. Every status is a word first; the colour only repeats it.
 */
import type { ReviewChange, ReviewGroup, ReviewReach, ReviewSetupType } from "../../src/contract/review.ts";

export type ReviewTone = "danger" | "warn" | "info" | "ok" | "neutral";

export const TONE_CLASS: Record<ReviewTone, string> = {
	danger: "bg-danger-bg text-danger-text",
	warn: "bg-warn-bg text-warn-text",
	info: "bg-info-bg text-info-text",
	ok: "bg-ok-bg text-ok-text",
	neutral: "border border-line bg-surface text-fg-muted",
};

/** The tone of a change's kind label. */
export function kindTone(kind: string): ReviewTone {
	if (/^(Breaking|Behaviour changed|Removed|Route changed|Lines changed)/.test(kind)) return "danger";
	if (/^(Extracted|New public surface|Reads env|Similar, not identical|Moved, \d|Default parameter|Block changed|Statement changed|Value changed|Top level changed)/.test(kind)) return "warn";
	if (/^(Moved|Renamed|Same edit|New file|New export|Added|Imports changed)/.test(kind)) return "info";
	if (/^(Generated|Lockfile|Comment only|Formatting)/.test(kind)) return "ok";
	return "neutral";
}

export const GROUP_LABEL: Record<ReviewGroup, string> = {
	readFirst: "Read first",
	moved: "Moved",
	sameEdit: "Same edit, many places",
	newCode: "New code",
	setup: "Setup",
	tests: "Tests",
	folded: "Folded with proof",
};

/** What each group is, in a few words: under its heading. */
export const GROUP_NOTE: Record<ReviewGroup, string> = {
	readFirst: "existing code changed, riskiest first",
	moved: "with what changed in the move",
	sameEdit: "one edit, repeated identically",
	newCode: "nothing outside this pull request calls it yet",
	setup: "summed up in Before you deploy",
	tests: "new and changed cases",
	folded: "each with the proof that allows it",
};

export const SETUP_LABEL: Record<ReviewSetupType, string> = {
	migration: "Migration",
	envNew: "New env",
	envRemoved: "Removed env",
	cron: "Cron",
	routes: "Routes",
	compose: "Compose",
	versions: "Versions",
	inputs: "Inputs",
	removed: "Removed",
	guide: "Guide",
};

export const SETUP_TONE: Record<ReviewSetupType, ReviewTone> = {
	migration: "info",
	envNew: "warn",
	envRemoved: "neutral",
	cron: "info",
	routes: "info",
	compose: "warn",
	versions: "warn",
	inputs: "danger",
	removed: "danger",
	guide: "neutral",
};

/** "2 callers, through `protectedProcedure`, about 129 uses; 4 in tests". */
export function reachText(reach: ReviewReach | null): string | null {
	if (!reach) return null;
	const parts = [reach.callers ? `${reach.callers} ${reach.callers === 1 ? "caller" : "callers"}` : "No callers found outside it"];
	if (reach.through) parts.push(reach.through);
	if (reach.testCallers) parts.push(`${reach.testCallers} in tests`);
	return parts.join("; ");
}

/** The name a change is listed by: its symbol, or its file. */
export function changeName(change: Pick<ReviewChange, "symbol" | "paths" | "kind">): string {
	if (change.symbol) return change.symbol.name;
	const path = change.paths[0] ?? "";
	return path.split("/").pop() || path;
}

export const lines = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "line" : "lines"}`;
