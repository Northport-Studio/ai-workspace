/**
 * An agent's mark from the agent catalog, as data: no component compares provider names. A provider's colour and glyph
 * are a table entry here (one line per agent); an entry of the catalog may carry its own `mark`; an agent with neither
 * gets a label hue picked from its id, so a new agent shows with a colour of its own and no change to any component.
 */
import { AGENT_CATALOG } from "../../src/contract/agent.ts";
import type { AgentMarkData } from "./types.ts";

/** The part of a catalog entry a mark is made from. */
export interface MarkSource {
	provider: string;
	name: string;
	/** The agent's own mark, overriding the table. */
	mark?: Partial<AgentMarkData>;
}

/** The built-in agents' colours (Pane's `--provider-*` tokens) and glyphs. */
export const AGENT_MARKS: Record<string, { label: string; bg: string }> = {
	claude: { label: "Cl", bg: "var(--provider-claude)" },
	codex: { label: "Cx", bg: "var(--provider-openai)" },
	cursor: { label: "Cu", bg: "var(--provider-cursor)" },
	grok: { label: "Gk", bg: "var(--provider-x)" },
	// A mod's agent is not named here (core never names a mod): it gets `fallbackColour` and its name's glyph.
};

/** A hue for an agent the table does not know, the same for the same id. */
export function fallbackColour(provider: string): string {
	let h = 0;
	for (let i = 0; i < provider.length; i++) h = (h * 31 + provider.charCodeAt(i)) >>> 0;
	return `var(--label-${(h % 8) + 1})`;
}

/** Two letters of a name: "Zed" is Ze. */
export const glyph = (name: string) => {
	const s = name.trim();
	return s ? s[0]!.toUpperCase() + (s[1] ?? "").toLowerCase() : "?";
};

/** The mark of an agent of the catalog (or of `catalog`, for tests and mods), with its name as `title`. */
export function agentMarkFor(provider: string, catalog: readonly MarkSource[] = AGENT_CATALOG): AgentMarkData & { title: string } {
	const entry = catalog.find((a) => a.provider === provider);
	const known = AGENT_MARKS[provider];
	const name = entry?.name ?? provider;
	const bg = entry?.mark?.bg ?? known?.bg ?? fallbackColour(provider);
	return {
		label: entry?.mark?.label ?? known?.label ?? glyph(name),
		bg,
		// The label hues are lighter in dark, so their glyph takes the inverse text (white in light, near black in dark).
		fg: entry?.mark?.fg ?? (bg.startsWith("var(--label-") ? "var(--text-inv)" : "var(--on-accent)"),
		...(entry?.mark?.icon ? { icon: entry.mark.icon } : {}),
		title: name,
	};
}

/** An agent's short name for a button ("Ask Claude"): the catalog's name up to its first space ("Claude Code" is Claude). */
export function agentName(provider: string, catalog: readonly MarkSource[] = AGENT_CATALOG): string {
	return (catalog.find((a) => a.provider === provider)?.name ?? provider).split(" ")[0]!;
}

/** Agent and account choices grouped by account, in first-seen order, for a picker's sections. */
export function byAccount<T extends { account: string; owner?: string }>(choices: readonly T[]): { account: string; owner?: string; choices: T[] }[] {
	const groups = new Map<string, { account: string; owner?: string; choices: T[] }>();
	for (const c of choices) {
		const g = groups.get(c.account) ?? { account: c.account, ...(c.owner ? { owner: c.owner } : {}), choices: [] };
		g.choices.push(c);
		groups.set(c.account, g);
	}
	return [...groups.values()];
}
