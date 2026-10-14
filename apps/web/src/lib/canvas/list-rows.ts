/**
 * The rows of a list of blocks (`BoardList`, the sidebar's "On this tab"), from a board outline: what each block is
 * called, its kind as a word, and the quiet texts beside it.
 */
import { boardOutline, type Block, type BlockType, type OutlineRow, type OutlineSection } from "@yard/shared/canvas";
import type { IconName, ListGroup, ListItem, StatusTone } from "@yard/shared/ui";
import { relativeTime } from "#lib/workspace/time.ts";

const KIND: Record<BlockType, string> = {
	note: "Note",
	image: "Image",
	file: "File",
	link: "Link",
	repo: "Repository",
	code: "Code",
	context: "Group",
	container: "Project",
	chatlog: "Chat log",
	setup: "Setup",
	mirror: "Shown",
	tree: "Tree",
	flow: "Flow",
	cron: "Cron",
	insight: "Insights",
	environment: "Environment",
	spec: "Spec",
	prototype: "Prototype",
	stat: "Stat",
	report: "Report",
};

const ICON: Record<BlockType, IconName> = {
	note: "note",
	image: "image",
	file: "file",
	link: "link",
	repo: "repo",
	code: "code",
	context: "layers",
	container: "branch",
	chatlog: "chat",
	setup: "plus",
	mirror: "sheet",
	tree: "list",
	flow: "activity",
	cron: "clock",
	insight: "table",
	environment: "server",
	spec: "file-text",
	prototype: "grid",
	stat: "table",
	report: "file-text",
};

export const blockKind = (type: BlockType): string => KIND[type];
export const blockIcon = (type: BlockType): IconName => ICON[type];

export interface ListRowContext {
	titleOf: (block: Block) => string;
	/** A quiet second text for a block: the start of a note, the state of a monitor. */
	detailOf?: (block: Block) => string | undefined;
	/** A state word for a block: a spec's "Draft", a monitor's "Failing". */
	stateOf?: (block: Block) => { label: string; tone: StatusTone } | undefined;
	/** Where the block is, said before who made it: "On Dev" (the Pinned page). */
	placeOf?: (block: Block) => string | undefined;
	now?: number;
}

const hostOf = (url: string): string => {
	try {
		return new URL(url).host;
	} catch {
		return "";
	}
};

/** Who put the block there and when, with where it is in front: "On Dev, Hannah, 2 days ago". A block does not record who changed it last. */
function meta(block: Block, context: ListRowContext): string | undefined {
	const parts = [context.placeOf?.(block), block.by, relativeTime(block.createdAt, context.now)].filter((part): part is string => !!part);
	return parts.length ? parts.join(", ") : undefined;
}

function item(row: OutlineRow, context: ListRowContext): ListItem {
	const { block, screen } = row;
	if (screen) return { id: row.id, selects: block.id, title: screen.name || "Screen", kind: screen.capture ? "Capture" : "Screen" };
	// A group and a repository are told by their picture; everything else by a word, as on its card.
	const pictured = block.type === "context" || block.type === "repo";
	const detail = context.detailOf?.(block) ?? (block.type === "link" ? hostOf(block.url) : block.type === "repo" && block.highlights.length ? `${block.highlights.length} ${block.highlights.length === 1 ? "highlight" : "highlights"}` : undefined);
	return {
		id: row.id,
		title: context.titleOf(block) || "Untitled",
		...(pictured ? { icon: ICON[block.type] } : { kind: KIND[block.type], icon: ICON[block.type] }),
		mono: block.type === "repo" || block.type === "code",
		...(detail ? { detail } : {}),
		meta: meta(block, context),
		state: context.stateOf?.(block),
		pinned: !!block.pinned,
		...(row.children.length ? { children: row.children.map((child) => item(child, context)) } : {}),
	};
}

function count(section: OutlineSection): string {
	if (section.id !== "groups") return String(section.blocks);
	const groups = section.rows.length;
	const inside = section.blocks - groups;
	return `${groups} ${groups === 1 ? "group" : "groups"}, ${inside} ${inside === 1 ? "block" : "blocks"}`;
}

/** The sections of `BoardList` for an outline. */
export function listGroups(sections: readonly OutlineSection[], context: ListRowContext): ListGroup[] {
	return sections.map((section) => ({ id: section.id, label: section.label, count: count(section), items: section.rows.map((row) => item(row, context)) }));
}

/** The same blocks as one tree without sections, in section order: the sidebar's "On this tab". */
export function outlineItems(blocks: readonly Block[], context: ListRowContext): ListItem[] {
	return boardOutline(blocks).flatMap((section) => section.rows.map((row) => item(row, context)));
}
