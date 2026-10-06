/**
 * The prompt of one agent turn, from references (`@yard/shared/prompt`).
 *
 * The API builds it from its document replica and the database; a private runner (docs/security.md → Private mode)
 * builds it from its own documents and chat files, because the API has neither. Both go through `assemblePrompt` with
 * the same `PromptRefs`, so they build the same prompt byte for byte (`prompt-parity.test.ts`). What differs is only
 * where the documents, the conversation and the message come from (`PromptSources`).
 */
import type * as Y from "yjs";
import { z } from "zod";
import { type Block, getBlock, noteFragmentName, readBlocks, SPEC_FRAGMENT } from "../canvas/index.ts";
import { fragmentToMarkdown } from "../doc/index.ts";
import { type BuiltContext, buildContext, type ResolvedMirror, wantedMirrors } from "./context.ts";
import { buildPrompt, type TurnMode } from "./prompt.ts";

export * from "./context.ts";
export * from "./prompt.ts";

/** How many earlier messages of the chat the agent is told, and how much of each. */
export const HISTORY_MESSAGES = 12;
export const HISTORY_CHARS = 1500;

/** Everything about a turn's prompt that is not content: what the API knows and sends a private runner. */
export const PromptRefs = z.object({
	mode: z.enum(["chat", "spec-draft", "implement"]),
	workspaceName: z.string(),
	/** The document the message was sent from: the sheet, or the project's canvas. */
	docId: z.string().max(200),
	/** Sheets the sender may open (besides `docId`): mirrors of their blocks are followed. */
	places: z.array(z.object({ docId: z.string().max(200), prefix: z.string().max(200), name: z.string().max(200) })).max(500),
	container: z.object({ slug: z.string(), title: z.string(), status: z.enum(["creating", "draft", "ready", "done"]), autoPush: z.boolean().optional(), autoOpenPr: z.boolean().optional() }).optional(),
	repos: z.array(z.object({ slug: z.string(), fullName: z.string(), branch: z.string(), mode: z.enum(["worktree", "readonly"]).optional(), linkBranch: z.string().optional(), readOnly: z.boolean().optional() })).max(200),
	sheet: z.object({ name: z.string(), dir: z.string() }).optional(),
	contextBlockIds: z.array(z.string()).max(2000),
	attachments: z.array(z.string()).max(200),
	sender: z.string(),
	/** A turn that carries on one that was cut off: Yard speaks, with the resume message. */
	resumes: z.boolean().optional(),
});
export type PromptRefs = z.infer<typeof PromptRefs>;

/** One earlier message, as the history needs it. */
export interface HistoryMessage {
	role: "user" | "agent" | "system";
	/** The person's name for their own message. */
	who: string | null;
	text: string;
	/** A git line: told to the agent (other system lines are not). */
	git?: boolean;
}

/** Where the content comes from: the API's replica and database, or a private runner's documents and files. */
export interface PromptSources {
	/** A loaded document, or null when it cannot be read. */
	doc(docId: string): Y.Doc | null;
	/** The project's instructions (its first request). */
	instructions: string;
	/** The chat's earlier messages, oldest first (at most `HISTORY_MESSAGES`, a fork's quoted ones first). */
	history: HistoryMessage[];
	/** What the sender wrote. */
	message: string;
}

/** What the agent is told when it carries on a turn that was cut off. */
export const RESUME_MESSAGE = "Your previous turn was cut off before it finished (the runner lost its connection, or the workspace moved to another runner). Carry on where you left off: check git status in the worktrees and your todo list, finish what is left, and do not redo finished work.";

/** The conversation as the agent is told it: git lines and messages, without other system lines, each cut to `HISTORY_CHARS`. */
export function historyLines(messages: HistoryMessage[]): { who: string; text: string }[] {
	return messages
		.filter((m) => m.role !== "system" || m.git)
		.filter((m) => m.text.trim())
		.map((m) => ({ who: m.role === "agent" ? "Agent" : m.role === "system" ? "Yard" : (m.who ?? "Someone"), text: m.text.length > HISTORY_CHARS ? `${m.text.slice(0, HISTORY_CHARS)}…` : m.text }));
}

/** The documents a turn reads besides its own: the sheets of the mirrors in its context. */
export function mirrorDocs(refs: PromptRefs, doc: Y.Doc): string[] {
	if (refs.container) return [];
	return [...new Set(wantedMirrors(doc, refs.contextBlockIds).map((m) => m.source.doc))].filter((id) => refs.places.some((p) => p.docId === id));
}

/**
 * Reads the sources of mirrors from their own sheets. Only sheets in `places` (the ones the sender may open) are read:
 * a mirror of any other is left out, so neither its title nor its content is told. A source that was deleted is left
 * out too.
 */
export function resolveMirrors(docOf: (docId: string) => Y.Doc | null, mirrors: Extract<Block, { type: "mirror" }>[], places: PromptRefs["places"]): Map<string, ResolvedMirror> {
	const out = new Map<string, ResolvedMirror>();
	for (const mirror of mirrors) {
		const place = places.find((p) => p.docId === mirror.source.doc);
		const doc = place ? docOf(mirror.source.doc) : null;
		if (!place || !doc) continue;
		const block = getBlock(doc, mirror.source.block);
		// A mirror of a mirror is not followed: what is shown is always an original.
		if (!block || block.type === "mirror") continue;
		const text = (b: Block) => (b.type === "note" ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))) : null);
		const all = readBlocks(doc);
		const inside = new Set([block.id]);
		const members: { block: Block; noteText: string | null }[] = [];
		for (let grew = true; grew; ) {
			grew = false;
			for (const b of all) {
				if (b.parent && inside.has(b.parent) && !inside.has(b.id) && b.type !== "mirror") {
					inside.add(b.id);
					members.push({ block: b, noteText: text(b) });
					grew = true;
				}
			}
		}
		out.set(mirror.id, { block, noteText: text(block), members, prefix: place.prefix, sheet: place.name });
	}
	return out;
}

/** The prompt of a turn, and the context it named (what the person's message shows as its context). */
export function assemblePrompt(refs: PromptRefs, sources: PromptSources): { prompt: string; context: BuiltContext } {
	const doc = sources.doc(refs.docId);
	if (!doc) throw new Error(`document ${refs.docId} could not be read`);
	const ctr = refs.container;
	const mirrors = ctr ? new Map<string, ResolvedMirror>() : resolveMirrors(sources.doc, wantedMirrors(doc, refs.contextBlockIds), refs.places);
	const context = buildContext(doc, refs.contextBlockIds, (slug) => (ctr ? (refs.repos.some((r) => r.slug === slug) ? slug : null) : `repos/${slug}`), !!ctr, { prefix: refs.sheet?.dir ?? "", mirrors });
	const spec = ctr ? fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)) : "";
	const prompt = buildPrompt({
		mode: refs.mode as TurnMode,
		workspaceName: refs.workspaceName,
		container: ctr ? { slug: ctr.slug, title: ctr.title, status: ctr.status, instructions: sources.instructions, spec, autoPush: ctr.autoPush, autoOpenPr: ctr.autoPush && ctr.autoOpenPr } : undefined,
		repos: refs.repos,
		sheet: refs.sheet,
		context,
		attachments: refs.attachments,
		history: historyLines(sources.history),
		sender: refs.resumes ? "Yard" : refs.sender,
		message: refs.resumes ? RESUME_MESSAGE : sources.message,
	});
	return { prompt, context };
}
