import { archivedIds, type Block, docSlugs, getDoc, hasNoteText, isContextual, noteFilePath, markdownReferenceIds, noteFragmentName, pageFragment, pageReferenceIds, readBlocks, readDocs, readEdges, readSettings, specLinks, treeNodes, pendingComments, changeLogLines, PROTOTYPE_MANIFEST, ROUND_COMMENTS, roundDir, splitContextIds } from "@yard/shared/canvas";
import type { ChatContextDoc, ChatContextRef, Preferences } from "@yard/shared/contract";
import { fragmentToMarkdown, titleFromMarkdown } from "@yard/shared/doc";
import type * as Y from "yjs";

const NOTE_LIMIT = 6000;
/** A doc given as context is inlined up to this many characters; the agent reads its file for the rest. */
const DOC_LIMIT = 12_000;
/** A repository the context names that the task has no checkout of (a project made before every context repo was checked out). */
const MISSING = "not checked out in this task (it is not one of the repositories listed above): say so instead of waiting for it, and do not read ~/workspace/repos";
/** Nodes of a tree block told to the agent; past this many the rest is counted. */
const TREE_LIMIT = 80;

const KIND: Record<Block["type"], string> = { note: "NOTE", image: "IMAGE", file: "FILE", link: "LINK", repo: "REPO", code: "CODE", context: "GROUP", container: "PROJECT", chatlog: "CHAT LOG", setup: "SETUP", mirror: "MIRROR", tree: "TREE", flow: "FLOW", cron: "CRON MONITOR", insight: "INSIGHT BOARD", environment: "ENVIRONMENT", spec: "SPEC", prototype: "PROTOTYPE", stat: "STAT", report: "REPORT", goal: "GOAL" };

export const titleOf = (block: Block): string => {
	if (block.type === "code") return `${block.path}${block.from ? `:${block.from}-${block.to ?? block.from}` : ""}`;
	if (block.type === "setup") return "Setup";
	if (block.type === "mirror") return "Shown from another sheet";
	return block.title || (block.type === "note" ? "Untitled note" : block.type);
};

/** What the agent is told a block is called: a note by its first heading or line, as in the context list. */
export function blockName(doc: Y.Doc, block: Block): string {
	const noteText = hasNoteText(block) ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(block.id))) : null;
	return (noteText !== null ? titleFromMarkdown(noteText, "") : "") || titleOf(block);
}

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

/**
 * The pinned blocks of one tab other than the one a message was sent from (or a project is made on), read from that
 * tab's own document by the caller, and only when the person asking may open it. Pins count workspace-wide: a block
 * pinned in any document is context wherever the person is.
 */
export interface PinnedElsewhere {
	/** The tab: null is the workspace canvas. */
	sheetId: string | null;
	/** The tab's name, said in the line. */
	sheet: string;
	/** Where the tab's files are, from the workspace home: "" for the first one, `sheets/<id>/` otherwise. */
	prefix: string;
	pins: { block: Block; noteText: string | null; /** A pinned group's blocks (and theirs). */ members: { block: Block; noteText: string | null }[] }[];
}

/**
 * The pinned blocks of a document, each group with what is inside it. Archived blocks are never pinned context, nor is
 * what cannot be context at all. A pinned block inside a pinned group is listed once, as a member.
 */
export function pinnedOf(all: Block[]): { block: Block; members: Block[] }[] {
	const archived = archivedIds(all);
	const usable = (b: Block) => !archived.has(b.id) && isContextual(b) && b.type !== "mirror";
	const pinned = all.filter((b) => b.pinned && usable(b));
	const out: { block: Block; members: Block[] }[] = [];
	const taken = new Set<string>();
	for (const block of pinned) {
		if (taken.has(block.id)) continue;
		const inside = new Set([block.id]);
		const members: Block[] = [];
		for (let grew = true; grew; ) {
			grew = false;
			for (const b of all) {
				if (b.parent && inside.has(b.parent) && !inside.has(b.id) && usable(b)) {
					inside.add(b.id);
					members.push(b);
					grew = true;
				}
			}
		}
		for (const id of inside) taken.add(id);
		out.push({ block, members });
	}
	// A pinned block that turned out to sit in a pinned group listed before or after it.
	return out.filter((entry) => !out.some((other) => other !== entry && other.members.some((m) => m.id === entry.block.id)));
}

export interface ContextOptions {
	/** Where this sheet's files are, from the workspace home: "" for the first sheet (and a project), `sheets/<id>/` otherwise. */
	prefix?: string;
	/** The mirrors of this sheet that can be shown, by mirror id (see `wantedMirrors`). */
	mirrors?: ReadonlyMap<string, ResolvedMirror>;
	/** What is pinned on the other tabs this person may open (see `PinnedElsewhere`): context like this tab's own pins. */
	elsewhere?: readonly PinnedElsewhere[];
	/** Pinned blocks the person took out of this request (the chips they removed): left out here and among `elsewhere`, unless picked by hand. */
	excludedPins?: readonly string[];
	/**
	 * The document is another tab than the one the message came from, read for the blocks picked on it (`pickedElsewhere`):
	 * only those are described (the tab's pins are `elsewhere`'s business), each said to be on the tab of this name.
	 */
	otherTab?: string;
	/**
	 * With nothing picked: every top-level block is listed (true) or only the pinned ones (false). Not set: as the
	 * document is (`linked`), which is what a request read before the sender could choose (`defaultContext`).
	 */
	all?: boolean;
}

/** What a request with nothing selected reads: everything there is (`all`), or only the pinned blocks. */
export type DefaultContext = "all" | "pinned";

/**
 * What the sender's account says a request without a selection reads (`Preferences.context`), in a project or on a
 * workspace. Not set: everything linked in a project and only the pinned blocks in a workspace, as before the setting.
 */
export function defaultContext(prefs: Preferences["context"] | undefined, project: boolean): DefaultContext {
	if (project) return prefs?.project === "pinned" ? "pinned" : "all";
	return prefs?.workspace === "workspace" ? "all" : "pinned";
}

/** A context block named with its tab (`BlockRef`). */
export interface TabBlock {
	sheetId: string | null;
	blockId: string;
}

/**
 * Splits the blocks picked for a request by the tab each is on: those of `sheetId` (the tab the request is made on)
 * join its own ids; the others are grouped per tab, to be read from that tab's own document.
 */
export function byTab(sheetId: string | null, own: readonly string[], blocks: readonly TabBlock[] = []): { own: string[]; others: { sheetId: string | null; blockIds: string[] }[] } {
	const mine = [...own];
	const others = new Map<string | null, string[]>();
	for (const ref of blocks) {
		const sheet = ref.sheetId ?? null;
		if (sheet === (sheetId ?? null)) mine.push(ref.blockId);
		else others.set(sheet, [...(others.get(sheet) ?? []), ref.blockId]);
	}
	return { own: [...new Set(mine)], others: [...others].map(([sheet, blockIds]) => ({ sheetId: sheet, blockIds: [...new Set(blockIds)] })) };
}

/**
 * The parts of a doc's Markdown under the given headings: each heading with what follows it, up to the next heading of
 * the same or a higher level. Headings are matched by their text, ignoring case and surrounding space; a part inside
 * another one asked for is given once. In document order; "" when no heading matches.
 */
export function docSections(markdown: string, headings: readonly string[]): string {
	const want = new Set(headings.map((h) => h.trim().toLowerCase()).filter(Boolean));
	if (!want.size) return "";
	const lines = markdown.split("\n");
	// Headings outside fenced code: their line and level.
	const marks: { line: number; level: number; text: string }[] = [];
	let fence: string | null = null;
	for (const [i, line] of lines.entries()) {
		const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
		if (open) {
			if (fence === null) fence = open[0]!;
			else if (open[0] === fence) fence = null;
			continue;
		}
		if (fence !== null) continue;
		const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
		if (heading) marks.push({ line: i, level: heading[1]!.length, text: heading[2]!.trim().toLowerCase() });
	}
	const taken = new Array<boolean>(lines.length).fill(false);
	for (const [k, mark] of marks.entries()) {
		if (!want.has(mark.text)) continue;
		const end = marks.slice(k + 1).find((m) => m.level <= mark.level)?.line ?? lines.length;
		for (let i = mark.line; i < end; i++) taken[i] = true;
	}
	const parts: string[] = [];
	let current: string[] = [];
	for (const [i, line] of lines.entries()) {
		if (taken[i]) current.push(line);
		else if (current.length) {
			parts.push(current.join("\n").trim());
			current = [];
		}
	}
	if (current.length) parts.push(current.join("\n").trim());
	return parts.filter(Boolean).join("\n\n");
}

/** What docs given as context bring: each one's text (whole, or the sections asked for), and the blocks those parts place or mention. */
export interface DocsContext {
	refs: ChatContextRef[];
	notes: { title: string; path: string; text: string }[];
	/** The blocks the given parts place or mention (a repository by its block), in order, each once. */
	blockIds: string[];
}

/**
 * Reads docs from the document that keeps them: the title as a heading and the page as Markdown (`docs/<id prefix>-<slug>.md` under
 * `prefix`, where the runner writes it), or only the parts under `sections` when it is not given whole. A doc that is
 * not there gives nothing.
 */
export function docContext(doc: Y.Doc, wanted: readonly ChatContextDoc[], prefix = ""): DocsContext {
	const out: DocsContext = { refs: [], notes: [], blockIds: [] };
	const slugs = docSlugs(readDocs(doc));
	for (const ask of wanted) {
		const meta = getDoc(doc, ask.docId);
		if (!meta || out.refs.some((r) => r.id === meta.id)) continue;
		const title = meta.title || "Untitled";
		const page = fragmentToMarkdown(pageFragment(doc, meta.id));
		const partial = !ask.whole && !!ask.sections?.length;
		const body = partial ? docSections(page, ask.sections!) : page;
		// What the doc places and what it mentions in its text (a block, a repository) alike.
		const ids = partial ? markdownReferenceIds(doc, body) : pageReferenceIds(doc, meta.id);
		for (const id of ids) if (!out.blockIds.includes(id)) out.blockIds.push(id);
		const text = `# ${title}\n\n${body}`.trimEnd();
		out.refs.push({ id: meta.id, type: "doc", title });
		out.notes.push({ title: partial ? `${title} (only: ${ask.sections!.join(", ")})` : title, path: `${prefix}docs/${slugs.get(meta.id) ?? "untitled"}.md`, text: text.length > DOC_LIMIT ? `${text.slice(0, DOC_LIMIT)}\n…(truncated; read the file for the rest)` : text });
	}
	return out;
}

/** A canvas given as context lists at most this many blocks; past it the rest is counted. */
const CANVAS_LINES = 150;
/** The notes of one canvas are inlined up to this many characters together; each file is read for the rest. */
const CANVAS_TEXT = 40_000;

/** What a canvas given whole as context brings: its description, and how many blocks it has. */
export interface CanvasContext extends BuiltContext {
	/** Top-level blocks that are context (not archived). */
	items: number;
}

/**
 * Describes a whole canvas (a `canvas` sheet's document) for a prompt: every contextual block that is not archived, and
 * what is inside its groups, through `buildContext` (notes inlined, images and files as paths under `prefix`). The
 * canvas is one item: its blocks come back with no refs of their own, only one for the canvas (`sheetId`, `name`).
 */
export function canvasContext(doc: Y.Doc, repoPath: (slug: string) => string | null, options: { sheetId: string; name: string; prefix: string; mirrors?: ReadonlyMap<string, ResolvedMirror> }): CanvasContext {
	const all = readBlocks(doc);
	const archived = archivedIds(all);
	const top = all.filter((b) => !b.parent && isContextual(b) && !archived.has(b.id));
	// What the canvas links from the workspace (`mirrors`, resolved by the caller) is told as the items themselves.
	const built = buildContext(doc, top.map((b) => b.id), repoPath, false, { prefix: options.prefix, otherTab: options.name, mirrors: options.mirrors });
	const lines = built.lines.length > CANVAS_LINES ? [...built.lines.slice(0, CANVAS_LINES), `- … ${built.lines.length - CANVAS_LINES} more blocks (read ${options.prefix} for the rest)`] : built.lines;
	let budget = CANVAS_TEXT;
	const notes = built.notes.flatMap((note) => {
		if (budget <= 0) return [];
		const text = note.text.length > budget ? `${note.text.slice(0, budget)}\n…(truncated; read the file for the rest)` : note.text;
		budget -= note.text.length;
		return [{ ...note, text }];
	});
	// One chip for the canvas: its blocks are not offered one by one.
	return { ...built, lines, notes, refs: [{ id: options.sheetId, type: "canvas", title: options.name }], items: top.length };
}

/** Adds the blocks picked on another tab (`buildContext` of that tab's document with `otherTab`) to a request's context. A block listed already is not listed twice. */
export function addContext(into: BuiltContext, more: BuiltContext, sheetId: string | null | undefined): void {
	const tagged = (line: string) => line.match(/ \[block ([^\]]+)\]$/)?.[1];
	const listed = new Set(into.lines.flatMap((line) => tagged(line) ?? []));
	let skip = false;
	for (const line of more.lines) {
		// A line under a block (a screen, a tree node) follows the block it belongs to.
		if (!line.startsWith("  ")) skip = listed.has(tagged(line) ?? "");
		if (!skip) into.lines.push(line);
	}
	// `sheetId` undefined: blocks of the tab the request was made on.
	for (const ref of more.refs) if (!into.refs.some((r) => r.id === ref.id)) into.refs.push(sheetId === undefined ? ref : { ...ref, sheetId });
	for (const note of more.notes) if (!into.notes.some((n) => n.path === note.path)) into.notes.push(note);
	for (const slug of more.repos) if (!into.repos.includes(slug)) into.repos.push(slug);
	if (more.monitors?.length) into.monitors = [...(into.monitors ?? []), ...more.monitors.filter((m) => !into.monitors?.some((n) => n.id === m.id))];
}

/**
 * The blocks of a document that are the context: the selection (or, `linked`, every top-level block), the pinned ones, and
 * what is inside groups among them. An archived block, and what is inside an archived group, never is: not even when its
 * document still says it is pinned or selected.
 */
export function wantedIds(all: Block[], selected: string[], linked: boolean, excludedPins: readonly string[] = [], pins = true): Set<string> {
	const archived = archivedIds(all);
	const whole = selected.length === 0;
	const wanted = new Set(!whole ? selected : linked ? all.filter((b) => !b.parent).map((b) => b.id) : []);
	// Pinned blocks are part of every request in the workspace, whatever is selected.
	if (pins) for (const b of all) if (b.pinned) wanted.add(b.id);
	// A project leaves out the pinned blocks its page says to (`excludedPins`): they stay in its document, unpinned nowhere.
	// One that was picked for this message by hand is still told.
	const left = new Set(all.filter((b) => b.pinned && excludedPins.includes(b.id) && !selected.includes(b.id)).map((b) => b.id));
	for (const id of left) wanted.delete(id);
	// A context brings the blocks inside it; one that is left out brings none.
	for (let grew = true; grew; ) {
		grew = false;
		for (const b of all) {
			if (!b.parent || left.has(b.id) || !left.has(b.parent) || selected.includes(b.id)) continue;
			left.add(b.id);
			wanted.delete(b.id);
			grew = true;
		}
	}
	for (const b of all) if (b.parent && wanted.has(b.parent) && !left.has(b.id)) wanted.add(b.id);
	for (const id of archived) wanted.delete(id);
	return wanted;
}

/** The pinned blocks a project's document leaves out of its context (`CanvasSettings.excludedPins`); none for any other document. */
export const excludedPinsOf = (doc: Y.Doc, linked: boolean): string[] => (linked ? readSettings(doc).excludedPins : []);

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
export function wantedMirrors(doc: Y.Doc, selected: string[], linked = false, everything = linked): Extract<Block, { type: "mirror" }>[] {
	const all = readBlocks(doc);
	const wanted = wantedIds(all, selected, everything, excludedPinsOf(doc, linked));
	return all.filter((b): b is Extract<Block, { type: "mirror" }> => b.type === "mirror" && !b.hidden && wanted.has(b.id));
}

export interface BuiltContext {
	refs: ChatContextRef[];
	/** One `- …` line per item: what it is and where it is on disk. */
	lines: string[];
	/** Note text, inlined so the agent does not have to open each file. */
	notes: { title: string; path: string; text: string }[];
	/** Directory names under `repos/` of the repositories the context gives (its repository blocks and the repositories of its code excerpts), once each. */
	repos: string[];
	/** The canvas has no blocks at all (not only none in this context). */
	empty: boolean;
	/** Monitor blocks picked as context: the engine adds their definitions (`describeMonitors`). */
	monitors?: { type: "flow" | "cron" | "insight" | "environment"; id: string; title: string }[];
}

/**
 * Describes canvas blocks for a prompt. With `selected` empty only the pinned
 * blocks are the context. A project's canvas has no pins of its own and holds
 * what was linked to the project, so there (`linked`) everything is listed
 * instead, without inlining note text. `options.all` chooses between the two
 * whatever the document is.
 * `repoPath` says where a repository is from the agent's working directory;
 * null when it is not checked out there.
 */
export function buildContext(doc: Y.Doc, picked: string[], repoPath: (slug: string) => string | null, linked = false, options: ContextOptions = {}): BuiltContext {
	// Single screens of a prototype travel as `<block>#<screen>`: the block is the context, narrowed to those screens.
	const { ids: selected, screens: pickedScreens } = splitContextIds(picked);
	const all = readBlocks(doc);
	const byId = new Map(all.map((b) => [b.id, b]));
	const whole = selected.length === 0;
	const left = [...excludedPinsOf(doc, linked), ...(options.excludedPins ?? [])];
	const other = options.otherTab ?? null;
	const everything = options.all ?? linked;
	const wanted = other !== null && whole && !everything ? new Set<string>() : wantedIds(all, selected, everything, left, other === null);
	// A spec brings the blocks it is about: the ones its connectors lead to, and what is inside a group among them.
	const edges = readEdges(doc);
	const archived = archivedIds(all);
	const aboutOf = (specId: string) => specLinks(edges, specId).filter((id) => byId.has(id) && !archived.has(id));
	for (const id of [...wanted]) if (byId.get(id)?.type === "spec") for (const about of aboutOf(id)) wanted.add(about);
	const leftOut = (b: Block) => !!b.pinned && left.includes(b.id) && !selected.includes(b.id);
	for (const b of all) if (b.parent && wanted.has(b.parent) && !archived.has(b.id) && !leftOut(b)) wanted.add(b.id);

	const out: BuiltContext = { refs: [], lines: [], notes: [], repos: [], empty: !all.some(isContextual) };
	const given = (slug: string | undefined) => {
		if (slug && !out.repos.includes(slug)) out.repos.push(slug);
	};
	/** Each block to describe: one of this sheet, or the source of a mirror on it (and a mirrored group's members), with where its files are. */
	const items: { id: string; block: Block; noteText: string | null; prefix: string; from: string | null; pinned: boolean; parentTitle: string | null; top: boolean; /** On another tab, not shown on this one. */ elsewhere?: boolean }[] = [];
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
		const noteText = hasNoteText(block) ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(id))) : null;
		items.push({ id, block, noteText, prefix: options.prefix ?? "", from: other, pinned: !!block.pinned, parentTitle, top: !block.parent, ...(other !== null ? { elsewhere: true } : {}) });
	}
	// Pins of the other tabs, after this tab's own: a block shown here as a mirror is listed once, as the mirror.
	for (const tab of options.elsewhere ?? []) {
		for (const pin of tab.pins) {
			if (left.includes(pin.block.id)) continue;
			items.push({ id: pin.block.id, block: pin.block, noteText: pin.noteText, prefix: tab.prefix, from: tab.sheet, pinned: true, parentTitle: null, top: false, elsewhere: true });
			const groupTitle = titleOf(pin.block);
			for (const member of pin.members) items.push({ id: member.block.id, block: member.block, noteText: member.noteText, prefix: tab.prefix, from: tab.sheet, pinned: false, parentTitle: groupTitle, top: false, elsewhere: true });
		}
	}
	const listed = new Set<string>();
	for (const { id, block, noteText, prefix, from, pinned, parentTitle, top, elsewhere } of items) {
		if (listed.has(id) || block.type === "setup" || block.type === "chatlog" || block.type === "mirror") continue;
		listed.add(id);
		if (whole && block.type === "container") continue;
		const title = noteText !== null ? titleFromMarkdown(noteText, "") || titleOf(block) : titleOf(block);
		if (!whole && top) out.refs.push({ id, type: block.type, title });
		// The id lets the agent name the block, e.g. in a spec action.
		const tag = ` [block ${id}]`;
		const inside = (parentTitle !== null ? ` (in group “${parentTitle}”)` : "") + (from !== null ? (elsewhere ? ` (on the tab “${from}”)` : ` (shown from sheet “${from}”)`) : "") + (pinned ? " (pinned: always relevant)" : "");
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
			case "spec": {
				// A spec in the workspace: its text, and the blocks it is about. Once it has a project, the spec lives there.
				const path = `${prefix}${noteFilePath(block)}`;
				const about = aboutOf(id).map((other) => `[block ${other}]`);
				const where = block.slug ? `its project is ~/${block.slug}/ (the spec is spec.md there; ${path} is the draft it started from)` : `${path} (a draft: no project yet)`;
				out.lines.push(`- ${KIND.spec} “${title}” — ${where}${about.length ? `; about ${about.join(", ")}` : ""}${inside}${tag}`);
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
				given(block.slug);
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
				given(repo?.type === "repo" ? repo.slug : block.repo);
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
			case "prototype": {
				// The pages, not only the pictures: where each screen's page and picture are, what is still asked of it, and what it was made from.
				if (!block.dir || block.round < 1) {
					out.lines.push(`- ${KIND.prototype} “${title}” — not made yet${block.request?.what ? ` (asked for: ${block.request.what.replace(/\s+/g, " ").slice(0, 300)})` : ""}${inside}${tag}`);
					break;
				}
				const only = pickedScreens.get(id);
				const some = only ? block.screens.filter((screen) => only.has(screen.id)) : [];
				// Used whole, a prototype is its kept screens: the ones not kept are named once, as left out.
				const kept = block.screens.filter((screen) => screen.kept !== false);
				const dropped = some.length ? [] : block.screens.filter((screen) => screen.kept === false);
				const screens = some.length ? some : kept;
				const shown = some.length ? `; only ${some.length === 1 ? "this screen was" : "these screens were"} selected` : dropped.length ? `; used whole: its ${kept.length} kept ${kept.length === 1 ? "screen" : "screens"}` : "";
				out.lines.push(`- ${KIND.prototype} “${title}” — ${roundDir(block.dir, block.round)}/ (round ${block.round}, ${block.screens.length} ${block.screens.length === 1 ? "screen" : "screens"}; static pages with the product's own styles; manifest ${block.dir}/${PROTOTYPE_MANIFEST}${shown})${inside}${tag}`);
				for (const screen of screens) {
					out.lines.push(`  - screen “${screen.name}” [${screen.id}]${screen.capture ? " (a capture of the page as it is today)" : ""}${screen.kept === false ? " (not kept: drop it from the next round)" : ""} — ${screen.page ? `page ${screen.page}, ` : ""}picture ${screen.image}${screen.phone ? `, at phone size ${screen.phone}` : ""}`);
					for (const comment of pendingComments(block.comments, screen.id)) out.lines.push(`    - open comment${comment.author ? ` (${comment.author})` : ""}: ${comment.text.replace(/\s+/g, " ").slice(0, 600)}`);
				}
				for (const comment of pendingComments(block.comments, ROUND_COMMENTS)) out.lines.push(`  - open comment on the whole round${comment.author ? ` (${comment.author})` : ""}: ${comment.text.replace(/\s+/g, " ").slice(0, 600)}`);
				if (dropped.length) out.lines.push(`  - not kept, left out (and dropped from the next round): ${dropped.map((screen) => `“${screen.name}” [${screen.id}]`).join(", ")}`);
				if (block.sources.length) out.lines.push(`  - made from: ${block.sources.slice(0, 30).join(", ")}`);
				for (const line of changeLogLines(block.changes, block.screens)) out.lines.push(`  - ${line}`);
				break;
			}
			case "goal":
				out.lines.push(`- ${KIND.goal} “${title}” — goal ${block.goalId} (its decisions are goal.md, its stages are projects)${inside}${tag}`);
				break;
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
