/** Pure helpers for the git components (F27): the commit graph's lanes, branch filtering and the change list's keys. */

export type LaneKind = "commit" | "merge" | "pass" | "start" | "end";
export type LaneColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
/** One column of the graph on one commit row. `merge` curves into the next column below; `head` fills the node. */
export interface Lane {
	col: number;
	color: LaneColor;
	kind: LaneKind;
	head?: boolean;
}
export interface LaneShape {
	lines: { d: string; color: LaneColor }[];
	nodes: { cx: number; color: LaneColor; head: boolean }[];
}

/** A row is 32 units high; columns sit 16 apart, the first at 12 (as in Pane's commit rows). */
export const ROW = 32;
export const laneX = (col: number) => 12 + col * 16;
/** The svg width that fits these lanes, at least 48. */
export const lanesWidth = (lanes: Lane[]) => Math.max(48, ...lanes.map((l) => laneX(l.col) + 12 + (l.kind === "merge" ? 16 : 0)));

/** The paths and nodes of one row, newest commit at the top: `start` begins a lane at its node, `end` stops it there. */
export function laneShapes(lanes: Lane[]): LaneShape {
	const out: LaneShape = { lines: [], nodes: [] };
	const mid = ROW / 2;
	for (const l of lanes) {
		const x = laneX(l.col);
		if (l.kind === "pass" || l.kind === "commit" || l.kind === "merge") out.lines.push({ d: `M${x} 0 V${ROW}`, color: l.color });
		else if (l.kind === "start") out.lines.push({ d: `M${x} ${mid} V${ROW}`, color: l.color });
		else out.lines.push({ d: `M${x} 0 V${mid}`, color: l.color });
		if (l.kind === "merge") {
			const to = laneX(l.col + 1);
			out.lines.push({ d: `M${x} ${mid} C${x} ${mid + 8} ${to} ${mid + 8} ${to} ${ROW}`, color: ((l.color % 8) + 1) as LaneColor });
		}
		if (l.kind !== "pass") out.nodes.push({ cx: x, color: l.color, head: !!l.head });
	}
	return out;
}

export interface Branch {
	name: string;
	current?: boolean;
	remote?: boolean;
	ahead?: number;
	behind?: number;
	/** ISO time of its last commit. */
	updated?: string;
}

/** Branches matching the query: local before remote, the current first, then the most recently updated. */
export function filterBranches(branches: Branch[], query: string): Branch[] {
	const q = query.trim().toLowerCase();
	return branches
		.filter((b) => !q || b.name.toLowerCase().includes(q))
		.sort((a, b) => Number(!!a.remote) - Number(!!b.remote) || Number(!!b.current) - Number(!!a.current) || (b.updated ?? "").localeCompare(a.updated ?? "") || a.name.localeCompare(b.name));
}

/** "2 up 1 down", or "" when level with its upstream. */
export function aheadBehind(b: Pick<Branch, "ahead" | "behind">): string {
	return [b.ahead ? `${b.ahead} up` : "", b.behind ? `${b.behind} down` : ""].filter(Boolean).join(" ");
}

/** Whether the query names a branch that could be made: not empty, no spaces, not already there. */
export function canCreateBranch(branches: Branch[], query: string): boolean {
	const q = query.trim();
	return !!q && !/\s|\.\.|^[-/]|[/.]$|[~^:?*[\\]/.test(q) && !branches.some((b) => b.name === q);
}

export type ChangeStatus = "A" | "M" | "D" | "R" | "U";
export interface Change {
	path: string;
	status: ChangeStatus;
	add?: number;
	del?: number;
}
export const STATUS_WORD: Record<ChangeStatus, string> = { A: "Added", M: "Modified", D: "Deleted", R: "Renamed", U: "Conflicted" };

/** A path split for the row: the file name, then its folder. */
export function splitPath(path: string): { name: string; dir: string } {
	const i = path.lastIndexOf("/");
	return i < 0 ? { name: path, dir: "" } : { name: path.slice(i + 1), dir: path.slice(0, i) };
}

/** The row after (or before) `at` in staged then unstaged order; clamps at the ends. Keys are `staged:path` / `unstaged:path`. */
export function changeMove(keys: string[], at: string | null, dir: 1 | -1): string | null {
	if (!keys.length) return null;
	const i = at ? keys.indexOf(at) : -1;
	if (i < 0) return dir > 0 ? keys[0]! : keys[keys.length - 1]!;
	return keys[Math.min(keys.length - 1, Math.max(0, i + dir))]!;
}
