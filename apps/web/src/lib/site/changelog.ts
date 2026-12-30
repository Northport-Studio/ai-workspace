/**
 * The site's "What's new" list, read from `docs/changelog.md` (the source of truth: see changelog-source.ts for the
 * build-time read). Each bullet under `## Built` is an entry, labelled with the `### ` section it sits in; a bullet that
 * says it fixed something is "Fixed", every other one "New". Settled decisions (`## Decisions`) are not releases and are
 * left out.
 */
export type ChangeKind = "new" | "fixed";

export interface ChangeEntry {
	/** The bullet's first sentence, as plain text. */
	title: string;
	/** The `### ` section it belongs to ("Mods", "Hosting", …). */
	area: string;
	kind: ChangeKind;
}

export const CHANGE_FILTERS = [
	{ value: "all", label: "All" },
	{ value: "new", label: "New" },
	{ value: "fixed", label: "Fixed" },
] as const;
export type ChangeFilter = (typeof CHANGE_FILTERS)[number]["value"];

const FIXED = /\b(fix(?:ed|es)?|no longer|bug)\b/i;

/** Markdown inline marks to plain text: code, bold, links, the "(121)" note numbers. */
function plain(text: string): string {
	return text
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/\*([^*]+)\*/g, "$1")
		.replace(/^\(\d+\)\s*/, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** The first sentence: up to the first ". " or ": " that is not inside brackets. */
function firstSentence(text: string): string {
	let depth = 0;
	for (let i = 0; i < text.length - 1; i++) {
		const c = text[i];
		if (c === "(") depth++;
		else if (c === ")") depth = Math.max(0, depth - 1);
		else if (depth === 0 && (c === "." || c === ":") && text[i + 1] === " ") return text.slice(0, i);
	}
	return text.replace(/\.$/, "");
}

export function parseChangelog(markdown: string): ChangeEntry[] {
	const entries: ChangeEntry[] = [];
	let inBuilt = false;
	let area = "";
	for (const line of markdown.split("\n")) {
		if (line.startsWith("## ")) {
			inBuilt = line.slice(3).trim().toLowerCase() === "built";
			area = "";
		} else if (line.startsWith("### ")) {
			area = plain(line.slice(4));
		} else if (inBuilt && line.startsWith("- ")) {
			const text = plain(line.slice(2));
			if (!text) continue;
			entries.push({ title: firstSentence(text), area: area || "Yard", kind: FIXED.test(text) ? "fixed" : "new" });
		}
	}
	return entries;
}

export function filterChanges(entries: ChangeEntry[], filter: ChangeFilter): ChangeEntry[] {
	return filter === "all" ? entries : entries.filter((entry) => entry.kind === filter);
}
