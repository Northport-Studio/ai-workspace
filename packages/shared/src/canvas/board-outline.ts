/**
 * The blocks of a board's tab as an outline: sections by what a block is (Specs, Prototypes, Repositories, Groups,
 * Notes and files, Links, Stats, Monitors), each with its rows. A group brings the blocks inside it, indented, with
 * nested groups nested; a prototype brings its screens; an excerpt sits under the repository block it was cut from.
 * The list view of a tab, the sidebar's "On this tab" and the Pinned page are all drawn from it.
 * (`outline.ts` beside this file is something else: the outline a tree block is made from.)
 */
import { type Block, type BlockType, type PrototypeScreen } from "./model.ts";

export const OUTLINE_SECTIONS = ["specs", "prototypes", "repos", "groups", "notes", "links", "stats", "monitors"] as const;
export type OutlineSectionId = (typeof OUTLINE_SECTIONS)[number];

export const OUTLINE_LABELS: Record<OutlineSectionId, string> = {
	specs: "Specs",
	prototypes: "Prototypes",
	repos: "Repositories",
	groups: "Groups",
	notes: "Notes and files",
	links: "Links",
	stats: "Stats",
	monitors: "Monitors",
};

/** One row: a block, or a screen of a prototype (then `screen` is set and `id` is `<block>:<screen>`). */
export interface OutlineRow {
	/** Unique among the rows of one outline. */
	id: string;
	/** The block the row stands for (a screen's row: its prototype). */
	block: Block;
	screen?: PrototypeScreen;
	/** 0 for a row of a section, 1 for what is inside it, and so on. */
	depth: number;
	children: OutlineRow[];
}

export interface OutlineSection {
	id: OutlineSectionId;
	label: string;
	rows: OutlineRow[];
	/** Blocks in the section, those inside groups counted too (screens are not blocks). */
	blocks: number;
}

/** The section a block of this type is listed in; null for what a list does not show (a project card, a setup card). */
export function outlineSectionOf(type: BlockType): OutlineSectionId | null {
	switch (type) {
		case "spec":
			return "specs";
		case "prototype":
			return "prototypes";
		case "repo":
		case "code":
			return "repos";
		case "context":
			return "groups";
		case "note":
		case "image":
		case "file":
		case "tree":
		case "chatlog":
		case "mirror":
			return "notes";
		case "link":
			return "links";
		case "stat":
			return "stats";
		case "flow":
		case "cron":
		case "insight":
		case "environment":
			return "monitors";
		default:
			return null;
	}
}

const listed = (block: Block): boolean => !block.archived && outlineSectionOf(block.type) !== null && !(block.type === "mirror" && block.hidden);

/** Top to bottom, then left to right: the order the blocks are read in on the canvas. */
const reading = (a: Block, b: Block) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id);

/**
 * The outline of `blocks` (one document). Archived blocks, and what is inside an archived group, are left out. A
 * block whose group is not among `blocks` (or is itself left out) is listed on its own.
 */
export function boardOutline(blocks: readonly Block[]): OutlineSection[] {
	const shown = blocks.filter(listed);
	const byId = new Map(shown.map((block) => [block.id, block]));
	const inside = new Map<string, Block[]>();
	const top: Block[] = [];
	for (const block of shown) {
		const parent = block.parent ? byId.get(block.parent) : undefined;
		// Only a group holds blocks; a parent that points at itself or at anything else is ignored.
		if (parent && parent.type === "context" && parent.id !== block.id) inside.set(parent.id, [...(inside.get(parent.id) ?? []), block]);
		else top.push(block);
	}
	// A group that sits in a group that sits in it (a broken document) would never be reached from the top: list those on their own.
	const reached = new Set<string>();
	const walk = (block: Block) => {
		if (reached.has(block.id)) return;
		reached.add(block.id);
		for (const child of inside.get(block.id) ?? []) walk(child);
	};
	top.forEach(walk);
	for (const block of shown) {
		if (reached.has(block.id)) continue;
		const parent = inside.get(block.parent!);
		if (parent) inside.set(block.parent!, parent.filter((b) => b.id !== block.id));
		top.push(block);
		walk(block);
	}

	const row = (block: Block, depth: number, seen: ReadonlySet<string>): OutlineRow => {
		let children: OutlineRow[] = [];
		if (block.type === "context") {
			const next = new Set(seen).add(block.id);
			children = (inside.get(block.id) ?? []).filter((child) => !next.has(child.id)).sort(reading).map((child) => row(child, depth + 1, next));
		} else if (block.type === "prototype") {
			children = block.screens.map((screen) => ({ id: `${block.id}:${screen.id}`, block, screen, depth: depth + 1, children: [] }));
		}
		return { id: block.id, block, depth, children };
	};
	const count = (rows: OutlineRow[]): number => rows.reduce((sum, r) => sum + (r.screen ? 0 : 1 + count(r.children)), 0);

	// An excerpt goes under the repository block it was cut from, when that one is listed at the top too.
	const repoRows = new Map<string, OutlineRow>();
	const sections = new Map<OutlineSectionId, OutlineRow[]>();
	const ordered = [...top].sort(reading);
	for (const block of ordered) {
		if (block.type !== "repo") continue;
		const made = row(block, 0, new Set());
		repoRows.set(block.id, made);
		sections.set("repos", [...(sections.get("repos") ?? []), made]);
	}
	for (const block of ordered) {
		if (block.type === "repo") continue;
		const owner = block.type === "code" && block.repoBlockId ? repoRows.get(block.repoBlockId) : undefined;
		if (owner) {
			owner.children.push(row(block, 1, new Set()));
			continue;
		}
		const id = outlineSectionOf(block.type)!;
		sections.set(id, [...(sections.get(id) ?? []), row(block, 0, new Set())]);
	}
	return OUTLINE_SECTIONS.flatMap((id) => {
		const rows = sections.get(id);
		return rows?.length ? [{ id, label: OUTLINE_LABELS[id], rows, blocks: count(rows) }] : [];
	});
}

/** Every row of an outline in the order it is drawn, children after their parent. `folded` rows keep their children out. */
export function outlineRows(sections: readonly { rows: OutlineRow[] }[], folded: ReadonlySet<string> = new Set()): OutlineRow[] {
	const out: OutlineRow[] = [];
	const walk = (rows: OutlineRow[]) => {
		for (const r of rows) {
			out.push(r);
			if (!folded.has(r.id)) walk(r.children);
		}
	};
	for (const section of sections) walk(section.rows);
	return out;
}

// ── A board's files by kind ───────────────────────────────────────────────

export const FILE_GROUPS = ["uploads", "images", "files", "notes", "links", "code", "research", "prototypes", "repos", "projects", "specs", "monitors", "stats"] as const;
export type FileGroupId = (typeof FILE_GROUPS)[number];

export const FILE_GROUP_LABELS: Record<FileGroupId, string> = {
	uploads: "Uploads",
	images: "Images",
	files: "Files",
	notes: "Notes",
	links: "Links",
	code: "Code excerpts",
	research: "Research",
	prototypes: "Prototypes",
	repos: "Repositories",
	projects: "Projects",
	specs: "Specs",
	monitors: "Monitors",
	stats: "Stats",
};

/** The groups a board's side nav always shows, even empty; the others only when the board has some. */
const ALWAYS: ReadonlySet<FileGroupId> = new Set(["uploads", "images", "files", "notes", "links", "code", "research", "prototypes", "repos", "projects"]);

export interface FileGroup {
	id: FileGroupId;
	label: string;
	blocks: Block[];
	count: number;
	/** Uploads: how many came in since `seenAt`. Other groups: 0. */
	fresh: number;
}

/** The group a filed block is listed in by its kind; null for what the side nav does not list. */
export function fileGroupOf(block: Block): FileGroupId | null {
	if (block.filed === false) return "uploads";
	if (block.folder === "Research" || block.folder?.startsWith("Research/")) return "research";
	switch (block.type) {
		case "image":
			return "images";
		case "file":
			return "files";
		case "note":
		case "tree":
			return "notes";
		case "link":
			return "links";
		case "code":
			return "code";
		case "prototype":
			return "prototypes";
		case "repo":
			return "repos";
		case "container":
			return "projects";
		case "spec":
			return "specs";
		case "stat":
			return "stats";
		case "flow":
		case "cron":
		case "insight":
		case "environment":
			return "monitors";
		default:
			return null;
	}
}

/**
 * A board's library grouped as its side nav lists it: Uploads (what is not filed yet), then one group per kind, and
 * Research for what is filed under `Research/`. Newest first within a group. Archived blocks are left out. `seenAt`
 * is when the person last looked at Uploads, for its "N new".
 */
export function filesByKind(blocks: readonly Block[], seenAt?: string): FileGroup[] {
	const groups = new Map<FileGroupId, Block[]>();
	for (const block of blocks) {
		if (block.archived || (block.type === "mirror" && block.hidden)) continue;
		const id = fileGroupOf(block);
		if (id) groups.set(id, [...(groups.get(id) ?? []), block]);
	}
	const newest = (a: Block, b: Block) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.id.localeCompare(b.id);
	return FILE_GROUPS.flatMap((id) => {
		const list = (groups.get(id) ?? []).sort(newest);
		if (!list.length && !ALWAYS.has(id)) return [];
		const fresh = id === "uploads" ? list.filter((b) => !seenAt || (b.createdAt ?? "") > seenAt).length : 0;
		return [{ id, label: FILE_GROUP_LABELS[id], blocks: list, count: list.length, fresh }];
	});
}
