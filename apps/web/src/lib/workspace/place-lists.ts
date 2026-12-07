/**
 * Rows of the list beside the rail, from rows the sidebar already builds: Active's projects cut to a few rows, and
 * Home's "Needs you". Pure, so the cutting is tested without a page.
 */
import type { NavDoc } from "@yard/shared/ui";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";

const AGENT: Record<string, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor", fake: "Test agent" };

/** The agent a project runs, in words: "Claude". */
export const agentOf = (container: Pick<ContainerDto, "agent">): string => (container.agent?.provider ? (AGENT[container.agent.provider] ?? container.agent.provider) : "Agent");

/** Active lists this many open projects (and the one on screen); "Show N more" unfolds the rest in place, "Show less" folds them again. */
export const ACTIVE_ROWS = 8;

/**
 * Active's rows: every one when `all`, else the first `rows` and those `keep` says must stay (the one holding the
 * project on screen) wherever they are. `toggle` is the row under them: "Show N more" while some are left out,
 * "Show less" while unfolded past `rows`, none when all fit.
 */
export function cutActive<T>(ordered: readonly T[], all: boolean, keep: (item: T) => boolean, rows = ACTIVE_ROWS): { shown: T[]; toggle: { label: string; expanded: boolean } | null } {
	if (ordered.length <= rows) return { shown: [...ordered], toggle: null };
	if (all) return { shown: [...ordered], toggle: { label: "Show less", expanded: true } };
	const shown = ordered.filter((item, at) => at < rows || keep(item));
	return { shown, toggle: { label: `Show ${ordered.length - shown.length} more`, expanded: false } };
}

/** Home's "Needs you": what waits for an answer, each row saying what it is and what it waits for, with a warn dot. */
export function needsYouRows(waiting: readonly { row: NavDoc; kind: string; why: string }[]): NavDoc[] {
	return waiting.map(({ row, kind, why }) => ({ ...row, detail: [kind, why].filter(Boolean).join(" · "), dot: "warn" as const, note: undefined, running: false }));
}
