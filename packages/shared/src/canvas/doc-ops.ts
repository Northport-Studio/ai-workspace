import { z } from "zod";
import type * as Y from "yjs";
import { fragmentToMarkdown } from "../doc/index.ts";
import { BlockId, SPEC_FRAGMENT } from "./model.ts";
import { addBlock, deleteBlocks, emptySpot, getBlock, readBlocks, updateBlock } from "./ops.ts";

/**
 * What the API reads from or changes in a canvas document, as named operations. The API runs them on its own replica;
 * for a private workspace (docs/security.md → Private mode) it has no replica, and the runner runs the same operation
 * on its document (`doc.op`) and answers with the result. So a result must be **control**: ids, counts, paths and
 * names, never note or spec text. Every operation here is part of that promise; `doc-ops.test.ts` checks that no
 * result carries text from the document.
 */

/** At most this many open criteria are kept, each cut to this many characters. */
const OPEN_ITEMS = 20;
const OPEN_CHARS = 200;
const clip = (text: string) => (text.length > OPEN_CHARS ? `${text.slice(0, OPEN_CHARS - 1).trimEnd()}…` : text);

/** An acceptance criterion not ticked yet, with the reason the agent gave for leaving it open. */
interface OpenCriterion {
	text: string;
	reason: string | null;
}

/**
 * Ticked and total acceptance criteria: the task-list items in a spec, not those in a fenced code block (an example
 * of a file the spec describes). `open` is the text of each unticked one, with
 * the reason the agent gave in an `Open: …` sub-bullet under it (see the implement prompt), when there is one. That is
 * spec text: `spec.stats` answers with the counts only.
 */
export function countCriteria(spec: string): { done: number; total: number; open: OpenCriterion[] } {
	let done = 0;
	let total = 0;
	const open: OpenCriterion[] = [];
	/** The unticked item whose sub-bullets are being read, and how deep it is indented. */
	let last: { item: OpenCriterion; indent: number } | null = null;
	/** The fence of the code block being skipped (```` ``` ```` or `~~~`, maybe longer), null outside one. */
	let fence: string | null = null;
	for (const line of spec.split("\n")) {
		const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence) {
			if (marker && marker[0] === fence[0] && marker.length >= fence.length && !line.trim().slice(marker.length).trim()) fence = null;
			continue;
		}
		if (marker) {
			fence = marker;
			last = null;
			continue;
		}
		const item = /^(\s*)[-*+] \[( |x|X)\]\s*(.*)$/.exec(line);
		if (item) {
			total++;
			last = null;
			if (item[2] !== " ") done++;
			else if (open.length < OPEN_ITEMS) {
				const entry = { text: clip(item[3]!.trim()), reason: null };
				open.push(entry);
				last = { item: entry, indent: item[1]!.length };
			}
			continue;
		}
		if (!last || !line.trim()) continue;
		const sub = /^(\s*)[-*+] (?:\*\*|__)?Open:(?:\*\*|__)?\s*(.*)$/i.exec(line);
		if (sub && sub[1]!.length > last.indent) {
			if (!last.item.reason) last.item.reason = clip(sub[2]!.replace(/^(\*\*|__)\s*/, "").trim()) || null;
		} else if ((/^\s*/.exec(line)?.[0].length ?? 0) <= last.indent) last = null;
	}
	return { done, total, open };
}

interface DocOp<A extends z.ZodType, R extends z.ZodType> {
	/** `read` runs without changing anything; `edit` runs in one transaction, attributed to the caller's author. */
	kind: "read" | "edit";
	args: A;
	result: R;
	run(doc: Y.Doc, args: z.output<A>): z.input<R>;
}

const op = <A extends z.ZodType, R extends z.ZodType>(def: DocOp<A, R>) => def;

const Ids = z.array(BlockId).max(2000);
const MirrorRef = z.object({ id: BlockId, source: z.object({ doc: z.string().max(120), block: BlockId }) });

export const docOps = {
	/** The blocks on the canvas, by the original each copy came from: which linked blocks a project still has. */
	"blocks.present": op({
		kind: "read",
		args: z.object({}),
		result: z.object({ ids: Ids }),
		run: (doc) => ({ ids: [...new Set(readBlocks(doc).map((b) => b.origin ?? b.id))] }),
	}),

	/** What the API keeps of a spec: whether there is one, and its checklist counts. */
	"spec.stats": op({
		kind: "read",
		args: z.object({}),
		result: z.object({ empty: z.boolean(), done: z.number().int(), total: z.number().int() }),
		run: (doc) => {
			const spec = fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT));
			const { done, total } = countCriteria(spec);
			return { empty: !spec.trim(), done, total };
		},
	}),

	/**
	 * A new project starts from the selected blocks of a sheet and its pins: which of them can be linked, the
	 * repositories they name, and the mirrors among them (resolved by `mirror.repos` on their own sheets).
	 */
	"project.place": op({
		kind: "read",
		args: z.object({ blockIds: Ids }),
		result: z.object({ linkable: Ids, repoIds: z.array(z.string()), mirrors: z.array(MirrorRef) }),
		run: (doc, { blockIds }) => {
			const blocks = readBlocks(doc);
			// Pinned blocks go into every new project, whatever was selected.
			const wanted = [...new Set([...blockIds, ...blocks.filter((b) => b.pinned && !b.parent).map((b) => b.id)])];
			const linkable = wanted.filter((id) => {
				const b = blocks.find((x) => x.id === id);
				return b && b.type !== "container" && b.type !== "setup" && b.type !== "chatlog" && !(b.type === "mirror" && b.hidden);
			});
			const linked = new Set(linkable);
			const inside = blocks.filter((b) => linked.has(b.id) || (b.parent && linked.has(b.parent)));
			const repoIds = [...new Set(inside.flatMap((b) => (b.type === "repo" || b.type === "code" ? [b.repoId] : [])))];
			const mirrors = inside.flatMap((b) => (b.type === "mirror" && !b.hidden ? [{ id: b.id, source: b.source }] : []));
			return { linkable, repoIds, mirrors };
		},
	}),

	/** Mirrored blocks on their own sheet: which of them are still there (originals, not mirrors), and the repositories they and their members name. */
	"mirror.repos": op({
		kind: "read",
		args: z.object({ blockIds: Ids }),
		result: z.object({ present: Ids, repoIds: z.array(z.string()) }),
		run: (doc, { blockIds }) => {
			const all = readBlocks(doc);
			const present: string[] = [];
			const repoIds = new Set<string>();
			for (const id of blockIds) {
				const block = getBlock(doc, id);
				// A mirror of a mirror is not followed: what is shown is always an original.
				if (!block || block.type === "mirror") continue;
				present.push(id);
				const inside = new Set([block.id]);
				for (let grew = true; grew; ) {
					grew = false;
					for (const b of all) {
						if (b.parent && inside.has(b.parent) && !inside.has(b.id) && b.type !== "mirror") {
							inside.add(b.id);
							grew = true;
						}
					}
				}
				for (const b of all) if (inside.has(b.id) && (b.type === "repo" || b.type === "code")) repoIds.add(b.repoId);
			}
			return { present, repoIds: [...repoIds] };
		},
	}),

	/** Keeps a project's block and its chat log's titled after the project. */
	"container.syncTitle": op({
		kind: "edit",
		args: z.object({ blockId: BlockId, chatLogBlockId: BlockId.nullable(), title: z.string().max(500) }),
		result: z.object({ ok: z.literal(true) }),
		run: (doc, { blockId, chatLogBlockId, title }) => {
			const block = getBlock(doc, blockId);
			if (block?.type === "container" && block.title !== title) updateBlock(doc, block.id, { title });
			if (chatLogBlockId) {
				const log = getBlock(doc, chatLogBlockId);
				if (log?.type === "chatlog" && log.title !== title) updateBlock(doc, log.id, { title });
			}
			return { ok: true as const };
		},
	}),

	"blocks.delete": op({
		kind: "edit",
		args: z.object({ ids: Ids }),
		result: z.object({ deleted: Ids }),
		run: (doc, { ids }) => ({ deleted: deleteBlocks(doc, ids) }),
	}),

	/** Deletes a project's old frame block, answering with the blocks it linked. */
	"frame.remove": op({
		kind: "edit",
		args: z.object({ blockId: BlockId }),
		result: z.object({ links: Ids }),
		run: (doc, { blockId }) => {
			const frame = getBlock(doc, blockId) as { type?: string; links?: string[] } | null;
			if (frame?.type === "container") deleteBlocks(doc, [blockId]);
			return { links: frame?.links ?? [] };
		},
	}),

	/** Puts a project's conversation on the canvas as a chat-log block, beside its frame; once. */
	"chatlog.place": op({
		kind: "edit",
		args: z.object({ containerId: z.string(), frameId: BlockId.nullable(), title: z.string().max(500) }),
		result: z.object({ blockId: BlockId }),
		run: (doc, { containerId, frameId, title }) => {
			const blocks = readBlocks(doc);
			const existing = blocks.find((b) => b.type === "chatlog" && b.containerId === containerId);
			if (existing) return { blockId: existing.id };
			const frame = frameId ? blocks.find((b) => b.id === frameId) : undefined;
			const beside = frame ? { x: frame.x + frame.w + 24, y: frame.y } : null;
			const free = beside && !blocks.some((b) => !b.parent && b.x < beside.x + 300 && b.x + b.w > beside.x && b.y < beside.y + 120 && b.y + (b.h ?? 120) > beside.y);
			const spot = beside && free ? beside : emptySpot(blocks, 300, 120);
			return { blockId: addBlock(doc, { type: "chatlog", x: spot.x, y: spot.y, containerId, title }).id };
		},
	}),

	/** A picture the runner made (a screenshot) on the canvas, in a free spot. */
	"image.place": op({
		kind: "edit",
		args: z.object({ file: z.string().max(1000), title: z.string().max(500), by: z.string().max(200), createdAt: z.string() }),
		result: z.object({ blockId: BlockId }),
		run: (doc, args) => {
			const spot = emptySpot(readBlocks(doc), 230, 200);
			return { blockId: addBlock(doc, { type: "image", ...spot, ...args }).id };
		},
	}),
} as const;

export type DocOpName = keyof typeof docOps;
export type DocOpArgs<N extends DocOpName> = z.input<(typeof docOps)[N]["args"]>;
export type DocOpResult<N extends DocOpName> = z.output<(typeof docOps)[N]["result"]>;
export const DocOpName = z.enum(Object.keys(docOps) as [DocOpName, ...DocOpName[]]);

/**
 * Runs an operation on a document: its arguments checked, an edit in one transaction with `origin`, and its result
 * checked against the operation's own schema (so nothing it was not meant to answer leaves the runner).
 */
export function runDocOp<N extends DocOpName>(doc: Y.Doc, name: N, rawArgs: unknown, origin?: unknown): DocOpResult<N> {
	const def = docOps[name] as unknown as DocOp<z.ZodType, z.ZodType>;
	const args = def.args.parse(rawArgs ?? {});
	let result: unknown;
	if (def.kind === "edit") doc.transact(() => (result = def.run(doc, args)), origin);
	else result = def.run(doc, args);
	return def.result.parse(result) as DocOpResult<N>;
}

