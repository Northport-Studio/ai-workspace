import { archivedIds, type Block, isContextual, noteFilePath, noteFragmentName, readBlocks, treeNodes } from "@yard/shared/canvas";
import type { ChatContextRef } from "@yard/shared/contract";
import { fragmentToMarkdown, titleFromMarkdown } from "@yard/shared/doc";
import type * as Y from "yjs";

const NOTE_LIMIT = 6000;
/** A repository the context names that the task has no checkout of (a project made before every context repo was checked out). */
const MISSING = "not checked out in this task (it is not one of the repositories listed above): say so instead of waiting for it, and do not read ~/workspace/repos";
/** Nodes of a tree block told to the agent; past this many the rest is counted. */
const TREE_LIMIT = 80;

const KIND: Record<Block["type"], string> = { note: "NOTE", image: "IMAGE", file: "FILE", link: "LINK", repo: "REPO", code: "CODE", context: "GROUP", container: "PROJECT", chatlog: "CHAT LOG", setup: "SETUP", mirror: "MIRROR", tree: "TREE", flow: "FLOW", cron: "CRON MONITOR", insight: "INSIGHT BOARD", environment: "ENVIRONMENT", spec: "SPEC", prototype: "PROTOTYPE", stat: "STAT" };

export const titleOf = (block: Block): string => {
	if (block.type === "code") return `${block.path}${block.from ? `:${block.from}-${block.to ?? block.from}` : ""}`;
	if (block.type === "setup") return "Setup";
	if (block.type === "mirror") return "Shown from another sheet";
	return block.title || (block.type === "note" ? "Untitled note" : block.type);
};

/**
 * What a mirror on the sheet stands for: its source block, read from the source's own sheet by the caller (and only
 * when the person asking may open that sheet; otherwise the mirror is not in the map and is left out).
 */
export interface ResolvedMirror {
	block: Block;
	/** A note's text, from the source document. */
	noteText: string | null;
	/** Where the source sheet's files are, from the workspace home: "" for the first sheet, `sheets/<id>/` otherwise. */
	prefix: string;
	/** The source sheet's name, said in the line. */
	sheet: string;
	/** A mirrored group's members (and theirs), from the source document. */
	members: { block: Block; noteText: string | null }[];
}

export interface ContextOptions {
	/** Where this sheet's files are, from the workspace home: "" for the first sheet (and a project), `sheets/<id>/` otherwise. */
	prefix?: string;
	/** The mirrors of this sheet that can be shown, by mirror id (see `wantedMirrors`). */
	mirrors?: ReadonlyMap<string, ResolvedMirror>;
}

/**
 * The blocks of a document that are the context: the selection (or, `linked`, every top-level block), the pinned ones, and
 * what is inside groups among them. An archived block, and what is inside an archived group, never is: not even when its
 * document still says it is pinned or selected.
 */
export function wantedIds(all: Block[], selected: string[], linked: boolean): Set<string> {
	const archived = archivedIds(all);
	const whole = selected.length === 0;
	const wanted = new Set(!whole ? selected : linked ? all.filter((b) => !b.parent).map((b) => b.id) : []);
	// Pinned blocks are part of every request in the workspace, whatever is selected.
	for (const b of all) if (b.pinned) wanted.add(b.id);
	// A context brings the blocks inside it.
	for (const b of all) if (b.parent && wanted.has(b.parent)) wanted.add(b.id);
	for (const id of archived) wanted.delete(id);
	return wanted;
}

/**
 * What a new project links from the sheet it is made on: the selected blocks and the pinned top-level ones (pinned
 * blocks go into every new project, whatever was selected), leaving out what cannot be context. An archived block is
 * never linked, not even one its document still says is pinned.
 */
export function projectLinks(all: Block[], selected: string[]): string[] {
	const archived = archivedIds(all);
	const byId = new Map(all.map((b) => [b.id, b]));
	const wanted = [...new Set([...selected, ...all.filter((b) => b.pinned && !b.parent).map((b) => b.id)])];
	return wanted.filter((id) => {
		const b = byId.get(id);
		return !!b && !archived.has(b.id) && b.type !== "container" && b.type !== "setup" && b.type !== "chatlog" && !(b.type === "mirror" && b.hidden);
	});
}

/** The mirrors among the context of this document that are shown (not turned off): the caller resolves these to their sources. */
export function wantedMirrors(doc: Y.Doc, selected: string[], linked = false): Extract<Block, { type: "mirror" }>[] {
	const all = readBlocks(doc);
	const wanted = wantedIds(all, selected, linked);
	return all.filter((b): b is Extract<Block, { type: "mirror" }> => b.type === "mirror" && !b.hidden && wanted.has(b.id));
}

export interface BuiltContext {
	refs: ChatContextRef[];
	/** One `- …` line per item: what it is and where it is on disk. */
	lines: string[];
	/** Note text, inlined so the agent does not have to open each file. */
	notes: { title: string; path: string; text: string }[];
	/** The canvas has no blocks at all (not only none in this context). */
	empty: boolean;
	/** Monitor blocks picked as context: the engine adds their definitions (`describeMonitors`). */
	monitors?: { type: "flow" | "cron" | "insight" | "environment"; id: string; title: string }[];
}

/**
 * Describes canvas blocks for a prompt. With `selected` empty only the pinned
 * blocks are the context. A project's canvas has no pins of its own and holds
 * what was linked to the project, so there (`linked`) everything is listed
 * instead, without inlining note text.
 * `repoPath` says where a repository is from the agent's working directory;
 * null when it is not checked out there.
 */
export function buildContext(doc: Y.Doc, selected: string[], repoPath: (slug: string) => string | null, linked = false, options: ContextOptions = {}): BuiltContext {
	const all = readBlocks(doc);
	const byId = new Map(all.map((b) => [b.id, b]));
	const whole = selected.length === 0;
	const wanted = wantedIds(all, selected, linked);

	const out: BuiltContext = { refs: [], lines: [], notes: [], empty: !all.some(isContextual) };
	/** Each block to describe: one of this sheet, or the source of a mirror on it (and a mirrored group's members), with where its files are. */
	const items: { id: string; block: Block; noteText: string | null; prefix: string; from: string | null; pinned: boolean; parentTitle: string | null; top: boolean }[] = [];
	for (const id of wanted) {
		const block = byId.get(id);
		if (!block) continue;
		const parentTitle = block.parent ? titleOf(byId.get(block.parent) ?? block) : null;
		if (block.type === "mirror") {
			// A mirror stands for its source, shown here: left out when it is turned off, gone, or on a sheet the person may not open.
			const resolved = block.hidden ? undefined : options.mirrors?.get(block.id);
			if (!resolved) continue;
			items.push({ id: resolved.block.id, block: resolved.block, noteText: resolved.noteText, prefix: resolved.prefix, from: resolved.sheet, pinned: !!block.pinned, parentTitle, top: !block.parent });
			const groupTitle = titleOf(resolved.block);
			for (const member of resolved.members) items.push({ id: member.block.id, block: member.block, noteText: member.noteText, prefix: resolved.prefix, from: resolved.sheet, pinned: false, parentTitle: groupTitle, top: false });
			continue;
		}
		// A note's title is its first line; the one stored on the block is only what it was at creation.
		const noteText = block.type === "note" ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(id))) : null;
		items.push({ id, block, noteText, prefix: options.prefix ?? "", from: null, pinned: !!block.pinned, parentTitle, top: !block.parent });
	}
	const listed = new Set<string>();
	for (const { id, block, noteText, prefix, from, pinned, parentTitle, top } of items) {
		if (listed.has(id) || block.type === "setup" || block.type === "chatlog" || block.type === "mirror") continue;
		listed.add(id);
		if (whole && block.type === "container") continue;
		const title = noteText !== null ? titleFromMarkdown(noteText, "") || titleOf(block) : titleOf(block);
		if (!whole && top) out.refs.push({ id, type: block.type, title });
		// The id lets the agent name the block, e.g. in a spec action.
		const tag = ` [block ${id}]`;
		const inside = (parentTitle !== null ? ` (in group “${parentTitle}”)` : "") + (from !== null ? ` (shown from sheet “${from}”)` : "") + (pinned ? " (pinned: always relevant)" : "");
		switch (block.type) {
			case "note": {
				const path = `${prefix}${noteFilePath(block)}`;
				out.lines.push(`- ${KIND.note} “${title}” — ${path}${inside}${tag}`);
				if (!whole || pinned) {
					const text = noteText ?? "";
					if (text.trim()) out.notes.push({ title, path, text: text.length > NOTE_LIMIT ? `${text.slice(0, NOTE_LIMIT)}\n…(truncated; read the file for the rest)` : text });
				}
				break;
			}
			case "image":
			case "file":
				out.lines.push(`- ${KIND[block.type]} “${title}” — ${block.file}${inside}${tag}`);
				break;
			case "link":
				out.lines.push(`- ${KIND.link} “${title}” — ${block.url}${inside}${tag}`);
				break;
			case "repo": {
				const dir = repoPath(block.slug);
				if (dir === null) {
					out.lines.push(`- ${KIND.repo} ${title} — ${MISSING}${tag}`);
					break;
				}
				out.lines.push(`- ${KIND.repo} ${title} — ${dir}/${tag}`);
				for (const h of block.highlights) {
					const where = h.kind === "lines" ? `${h.path}:${h.from}-${h.to}` : h.kind === "dir" ? `${h.path}/` : h.path;
					out.lines.push(`  - pay particular attention to ${where}${h.note ? ` — ${h.note}` : ""}`);
				}
				break;
			}
			case "code": {
				const repo = all.find((b) => b.id === block.repoBlockId) ?? items.find((i) => i.id === block.repoBlockId)?.block;
				// An excerpt a project's agent made names its repository itself.
				const dir = repo?.type === "repo" ? repoPath(repo.slug) : block.repo ? repoPath(block.repo) : "repos";
				if (dir === null) {
					out.lines.push(`- ${KIND.code} ${block.path} in ${repo?.type === "repo" ? repo.title : (block.repo ?? "a repository")} — ${MISSING}${tag}`);
					break;
				}
				out.lines.push(`- ${KIND.code} ${dir}/${block.path}${block.from ? ` lines ${block.from}-${block.to ?? block.from}` : ""}${tag}`);
				break;
			}
			case "context":
				out.lines.push(`- ${KIND.context} “${title}”${block.source ? ` (from ${block.source})` : ""}${tag}`);
				break;
			case "container":
				out.lines.push(`- ${KIND.container} “${title}” — ~/${block.slug}/ (a task in progress; read spec.md there for what it covers)${tag}`);
				break;
			case "flow":
			case "cron":
			case "insight":
			case "environment": {
				const id = block.type === "environment" ? block.environmentId : block.monitorId;
				const how = block.type === "flow" ? `yard flow show ${id}` : block.type === "cron" ? `yard cron show ${id}` : block.type === "environment" ? "yard env list" : "yard insight list";
				out.lines.push(`- ${KIND[block.type]} “${title}” — ${how}${inside}${tag}`);
				if (!whole || pinned) (out.monitors ??= []).push({ type: block.type, id, title });
				break;
			}
			case "tree": {
				// The outline itself, indented as drawn, with what each node links to: short enough to read in full.
				out.lines.push(`- ${KIND.tree} “${title}”${block.source ? ` — made from ${prefix}${block.source}` : ""}${inside}${tag}`);
				const nodes = treeNodes(block.nodes);
				for (const { node, depth } of nodes.slice(0, TREE_LIMIT)) {
					const link = node.link ? ("block" in node.link ? ` → [block ${node.link.block}]` : "sheet" in node.link ? ` → sheet ${node.link.sheet}` : ` → ${prefix}${node.link.path}`) : "";
					out.lines.push(`${"  ".repeat(depth + 1)}- ${node.title}${link}`);
				}
				if (nodes.length > TREE_LIMIT) out.lines.push(`  - …and ${nodes.length - TREE_LIMIT} more nodes`);
				break;
			}
		}
	}
	return out;
}
