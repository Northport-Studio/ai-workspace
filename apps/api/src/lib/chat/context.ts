import { type Block, isContextual, noteFilePath, noteFragmentName, readBlocks } from "@yard/shared/canvas";
import type { ChatContextRef } from "@yard/shared/contract";
import { fragmentToMarkdown, titleFromMarkdown } from "@yard/shared/doc";
import type * as Y from "yjs";

const NOTE_LIMIT = 6000;
/** A repository the context names that the task has no checkout of (a project made before every context repo was checked out). */
const MISSING = "not checked out in this task (it is not one of the repositories listed above): say so instead of waiting for it, and do not read ~/workspace/repos";
const KIND: Record<Block["type"], string> = { note: "NOTE", image: "IMAGE", file: "FILE", link: "LINK", repo: "REPO", code: "CODE", context: "GROUP", container: "PROJECT", chatlog: "CHAT LOG", setup: "SETUP" };

export const titleOf = (block: Block): string => {
	if (block.type === "code") return `${block.path}${block.from ? `:${block.from}-${block.to ?? block.from}` : ""}`;
	if (block.type === "setup") return "Setup";
	return block.title || (block.type === "note" ? "Untitled note" : block.type);
};

export interface BuiltContext {
	refs: ChatContextRef[];
	/** One `- …` line per item: what it is and where it is on disk. */
	lines: string[];
	/** Note text, inlined so the agent does not have to open each file. */
	notes: { title: string; path: string; text: string }[];
	/** The canvas has no blocks at all (not only none in this context). */
	empty: boolean;
}

/**
 * Describes canvas blocks for a prompt. With `selected` empty only the pinned
 * blocks are the context. A project's canvas has no pins of its own and holds
 * what was linked to the project, so there (`linked`) everything is listed
 * instead, without inlining note text.
 * `repoPath` says where a repository is from the agent's working directory;
 * null when it is not checked out there.
 */
export function buildContext(doc: Y.Doc, selected: string[], repoPath: (slug: string) => string | null, linked = false): BuiltContext {
	const all = readBlocks(doc);
	const byId = new Map(all.map((b) => [b.id, b]));
	const whole = selected.length === 0;
	const wanted = new Set(!whole ? selected : linked ? all.filter((b) => !b.parent).map((b) => b.id) : []);
	// Pinned blocks are part of every request in the workspace, whatever is selected.
	for (const b of all) if (b.pinned) wanted.add(b.id);
	// A context brings the blocks inside it.
	for (const b of all) if (b.parent && wanted.has(b.parent)) wanted.add(b.id);

	const out: BuiltContext = { refs: [], lines: [], notes: [], empty: !all.some(isContextual) };
	for (const id of wanted) {
		const block = byId.get(id);
		if (!block || block.type === "setup" || block.type === "chatlog") continue;
		if (whole && block.type === "container") continue;
		// A note's title is its first line; the one stored on the block is only what it was at creation.
		const noteText = block.type === "note" ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(id))) : null;
		const title = noteText !== null ? titleFromMarkdown(noteText, "") || titleOf(block) : titleOf(block);
		if (!whole && !block.parent) out.refs.push({ id, type: block.type, title });
		// The id lets the agent name the block, e.g. in a spec action.
		const tag = ` [block ${id}]`;
		const inside = (block.parent ? ` (in group “${titleOf(byId.get(block.parent) ?? block)}”)` : "") + (block.pinned ? " (pinned: always relevant)" : "");
		switch (block.type) {
			case "note": {
				const path = noteFilePath(block);
				out.lines.push(`- ${KIND.note} “${title}” — ${path}${inside}${tag}`);
				if (!whole || block.pinned) {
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
				const repo = all.find((b) => b.id === block.repoBlockId);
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
		}
	}
	return out;
}
