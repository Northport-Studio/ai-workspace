/**
 * Agents' edits to docs (`yard doc edit`). An edit the person asked for (made from the doc's own chat, or to a doc the
 * message that started the turn named) is applied at once (`direct`, state `applied`), with Undo. Any other edit, or
 * every edit when the workspace or the doc says "ask first", is a proposal: nothing changes until someone accepts.
 *
 * Edits of one turn to one doc are a batch (`<turn>:<doc>`), kept in the order the agent made them: an edit added at
 * the end lands after the batch's previous one that is in the doc, so accepting them one by one in any order still
 * puts them in the order they were made. "Accept all" applies a batch's proposals in that order, all or none.
 *
 * Text is matched against the page as the agent reads it in its file (embed lines labelled with their blocks'
 * titles), with the file's `# Title` line, Windows line endings and trailing blank space taken off what the agent
 * sent. The doc is edited through its room, so everyone with it open sees the change.
 */
import { RequestError } from "@yard/shared";
import { docPageText, pageFragment, readDocs, type DocMeta } from "@yard/shared/canvas";
import type { DocEdit } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { and, asc, desc, eq, inArray, max, sql } from "drizzle-orm";
import type * as Y from "yjs";
import { chat, chatMessage, docEdit, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { docHome } from "./sheets.ts";

type Row = typeof docEdit.$inferSelect;
type ChatRow = typeof chat.$inferSelect;
type Deps = Pick<AppDeps, "db" | "rooms">;

export const docEditDto = (row: Row, extra: { chatMessageId?: string | null; userName?: string | null } = {}): DocEdit => ({
	id: row.id,
	docId: row.docId,
	chatId: row.chatId,
	chatMessageId: extra.chatMessageId ?? null,
	batchId: row.batchId || row.id,
	position: row.position,
	mode: row.mode,
	agent: row.agent,
	userId: row.userId,
	userName: extra.userName ?? null,
	before: row.before,
	after: row.after,
	state: row.state,
	createdAt: row.createdAt.toISOString(),
});

/** The rows as the API gives them: each with the agent reply of its turn (when it is saved) and whose turn it was. */
export async function docEditDtos(deps: Pick<AppDeps, "db">, rows: Row[]): Promise<DocEdit[]> {
	const turns = [...new Set(rows.flatMap((r) => (r.turnId ? [r.turnId] : [])))];
	const chats = [...new Set(rows.map((r) => r.chatId))];
	const replies = turns.length
		? await deps.db
				.select({ id: chatMessage.id, turnId: sql<string>`${chatMessage.meta}->>'turnId'`, seq: chatMessage.seq })
				.from(chatMessage)
				.where(and(inArray(chatMessage.chatId, chats), eq(chatMessage.role, "agent"), inArray(sql`${chatMessage.meta}->>'turnId'`, turns)))
				.orderBy(asc(chatMessage.seq))
		: [];
	// A turn's last agent message is its reply (one cut in parts keeps the turn id on each).
	const replyOf = new Map(replies.map((r) => [r.turnId, r.id]));
	const people = [...new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])))];
	const names = new Map(people.length ? (await deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, people))).map((u) => [u.id, u.name]) : []);
	return rows.map((r) => docEditDto(r, { chatMessageId: r.turnId ? (replyOf.get(r.turnId) ?? null) : null, userName: r.userId ? (names.get(r.userId) ?? null) : null }));
}

const announce = (deps: Pick<AppDeps, "broker">, row: Row) => deps.broker.publish(`ws:${row.workspaceId}`, "doc_edit.changed", { workspaceId: row.workspaceId, id: row.id, docId: row.docId, chatId: row.chatId, state: row.state });

/** The doc's id from its id or title, the document that keeps it, and what it says of itself. */
async function findDoc(deps: Deps, workspaceId: string, runnerId: string, named: string): Promise<{ docId: string; store: string; meta: DocMeta | null }> {
	const direct = await docHome(deps.db, deps.rooms, runnerId, workspaceId, named);
	if (direct) {
		const meta = await deps.rooms.read(direct.docId, runnerId, (doc) => readDocs(doc).find((d) => d.id === named) ?? null).catch(() => null);
		return { docId: named, store: direct.docId, meta };
	}
	const titled = await deps.rooms.read(`ws:${workspaceId}`, runnerId, (doc) => readDocs(doc).filter((d) => d.title.toLowerCase() === named.toLowerCase())).catch(() => []);
	if (titled.length > 1) throw new RequestError(409, "doc_ambiguous", `Several docs are called ${named}: use its id (yard-canvas docs shows them).`);
	if (!titled[0]) throw new RequestError(404, "doc_not_found", `There is no doc ${named} (yard-canvas docs shows them).`);
	return { docId: titled[0].id, store: `ws:${workspaceId}`, meta: titled[0] };
}

// ── Matching text as the agent reads it ──

/** What an agent sent, as the page says it: LF line endings, without the file's `# Title` line. */
export function normaliseEditText(text: string, title: string | null): string {
	let out = text.replace(/\r\n?/g, "\n");
	const heading = /^# (.*)\n?/.exec(out);
	if (heading && title !== null && heading[1]!.trim() === (title.trim() || "Untitled")) out = out.slice(heading[0].length).replace(/^\n/, "");
	return out;
}

/** The forms of a page to match in: as its file has it (embeds labelled), then as the doc keeps it. */
function pageForms(doc: Y.Doc, docId: string): string[] {
	const raw = fragmentToMarkdown(pageFragment(doc, docId));
	const file = docPageText(doc, docId);
	return file === raw ? [raw] : [file, raw];
}

/** Where `text` is in `page`: as it is, or without its trailing blank space; the whole page when it is all of it. */
function locate(page: string, text: string): { from: number; to: number } | null {
	if (text.trim() && text.trim() === page.trim()) return { from: 0, to: page.length };
	for (const candidate of [text, text.trimEnd()]) {
		if (!candidate) continue;
		const at = page.indexOf(candidate);
		if (at >= 0) return { from: at, to: at + candidate.length };
	}
	return null;
}

/** The first line of `text` the page does not say: what the agent should look at. */
function firstMissingLine(pages: string[], text: string): string | null {
	const lines = new Set(pages.flatMap((page) => page.split("\n").map((line) => line.trimEnd())));
	return text.split("\n").find((line) => line.trim() && !lines.has(line.trimEnd())) ?? null;
}

function notFound(pages: string[], text: string, message: string): RequestError {
	const line = firstMissingLine(pages, text);
	return new RequestError(409, "text_not_found", line ? `${message} This line is not in it: ${JSON.stringify(line.slice(0, 200))}` : message);
}

type Sibling = Pick<Row, "position" | "before" | "after" | "state">;

/**
 * The page after one edit: `from` replaced with `to`, or, with no `from`, `to` added: after the batch's nearest earlier
 * addition that is in the doc, else before its nearest later one, else at the end (a replacement stays where it is, so
 * it places nothing). Throws when the page does not say `from`.
 */
function applyTo(pages: string[], from: string, to: string, position: number, siblings: Sibling[], message: string): string {
	if (from) {
		for (const page of pages) {
			const at = locate(page, from);
			if (at) return `${page.slice(0, at.from)}${to}${page.slice(at.to)}`;
		}
		throw notFound(pages, from, message);
	}
	const page = pages[0]!;
	const landed = siblings.filter((s) => !s.before && (s.state === "applied" || s.state === "accepted") && s.after.trim());
	const earlier = landed.filter((s) => s.position < position).sort((a, b) => b.position - a.position);
	const later = landed.filter((s) => s.position > position).sort((a, b) => a.position - b.position);
	for (const s of earlier) {
		const at = locate(page, s.after);
		if (at) return `${page.slice(0, at.to).trimEnd()}\n\n${to.trim()}\n\n${page.slice(at.to).replace(/^\n+/, "")}`.replace(/\n+$/, "\n");
	}
	for (const s of later) {
		const at = locate(page, s.after);
		if (at) return `${page.slice(0, at.from).replace(/\n+$/, "")}${at.from ? "\n\n" : ""}${to.trim()}\n\n${page.slice(at.from)}`;
	}
	return `${page.trimEnd()}${page.trim() ? "\n\n" : ""}${to.trim()}\n`;
}

/** Runs `change` on the doc's current page forms and writes what it returns, in one change of its room. */
async function editPage(deps: Deps, workspaceId: string, docId: string, runnerId: string, change: (pages: string[]) => string): Promise<void> {
	const home = await docHome(deps.db, deps.rooms, runnerId, workspaceId, docId);
	if (!home) throw new RequestError(404, "doc_not_found", "That doc is gone.");
	await deps.rooms.edit(home.docId, runnerId, (doc) => {
		const next = change(pageForms(doc, docId));
		applyMarkdownToFragment(pageFragment(doc, docId), next, "doc-edit");
	});
}

const batchOf = async (deps: Pick<AppDeps, "db">, batchId: string): Promise<Row[]> => deps.db.select().from(docEdit).where(eq(docEdit.batchId, batchId)).orderBy(asc(docEdit.position));

// ── Direct or proposed ──

/** The person's message that started this turn: the chat's last message of theirs. */
async function askingMessage(deps: Pick<AppDeps, "db">, chatId: string) {
	const [row] = await deps.db.select({ text: chatMessage.text, meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.chatId, chatId), eq(chatMessage.role, "user"))).orderBy(desc(chatMessage.seq)).limit(1);
	return row ?? null;
}

/** Whether a message names a doc: a reference to it, the doc given as context, or its title. */
export function namesDoc(message: { text: string; meta?: { contextDocs?: { docId: string }[] } | null } | null, docId: string, title: string | null): boolean {
	if (!message) return false;
	if (message.meta?.contextDocs?.some((d) => d.docId === docId)) return true;
	if (message.text.includes(`[[doc:${docId}]]`) || message.text.includes(docId)) return true;
	const name = title?.trim().toLowerCase();
	if (!name || name.length < 3 || name === "untitled") return false;
	const text = message.text.toLowerCase();
	const at = text.indexOf(name);
	if (at < 0) return false;
	const word = /[\p{L}\p{N}]/u;
	return !word.test(text[at - 1] ?? "") && !word.test(text[at + name.length] ?? "");
}

/**
 * How an agent's edit lands. Asked first (the doc says so, or it follows a workspace that does): a proposal. Else
 * applied at once when the person asked for it, in the doc's own chat or by naming the doc; any other doc: a proposal.
 */
export function editMode(input: { docSetting: DocMeta["agentEdits"]; workspaceAsks: boolean; fromDocChat: boolean; named: boolean }): "direct" | "proposed" {
	if (input.docSetting === "ask") return "proposed";
	if (input.docSetting !== "direct" && input.workspaceAsks) return "proposed";
	return input.fromDocChat || input.named ? "direct" : "proposed";
}

export async function makeDocEdit(
	deps: AppDeps,
	input: { workspaceId: string; runnerId: string; doc: string; chat: ChatRow; turnId: string | null; agent: string | null; userId: string | null; before: string; after: string },
): Promise<Row> {
	const { db, chats } = deps;
	const found = await findDoc(deps, input.workspaceId, input.runnerId, input.doc);
	const title = found.meta?.title ?? null;
	const before = normaliseEditText(input.before, title);
	const after = normaliseEditText(input.after, title);
	if (before === after) throw new RequestError(400, "no_change", "That edit changes nothing.");
	const [ws] = await db.select({ asks: workspace.askBeforeAgentDocEdits }).from(workspace).where(eq(workspace.id, input.workspaceId));
	const fromDocChat = input.chat.docId === found.docId;
	const mode = editMode({ docSetting: found.meta?.agentEdits, workspaceAsks: !!ws?.asks, fromDocChat, named: !fromDocChat && namesDoc(await askingMessage(deps, input.chat.id), found.docId, title) });
	const batchId = input.turnId ? `${input.turnId}:${found.docId}` : "";
	const [last] = batchId ? await db.select({ n: max(docEdit.position) }).from(docEdit).where(eq(docEdit.batchId, batchId)) : [];
	const position = last?.n === null || last?.n === undefined ? 0 : last.n + 1;

	if (mode === "direct") {
		const siblings = batchId ? await batchOf(deps, batchId) : [];
		await editPage(deps, input.workspaceId, found.docId, input.runnerId, (pages) => applyTo(pages, before, after, position, siblings, "That text is not in the doc as it is now. Read its file again and edit from what it says."));
	} else if (before) {
		const pages = await deps.rooms.read(found.store, input.runnerId, (doc) => pageForms(doc, found.docId));
		if (!pages.some((page) => locate(page, before))) throw notFound(pages, before, "That text is not in the doc as it is now. Read its file again and propose from what it says.");
	}

	const [inserted] = await db
		.insert(docEdit)
		.values({ workspaceId: input.workspaceId, docId: found.docId, chatId: input.chat.id, turnId: input.turnId, batchId, position, mode, agent: input.agent, userId: input.userId, before, after, state: mode === "direct" ? "applied" : "proposed" })
		.returning();
	// A turnless edit is a batch of its own.
	const row = batchId ? inserted! : ((await db.update(docEdit).set({ batchId: inserted!.id }).where(eq(docEdit.id, inserted!.id)).returning())[0] ?? inserted!);
	announce(deps, row);
	const name = title || "a doc";
	await chats.post(input.chat, { role: "system", text: mode === "direct" ? `Edited ${name}.` : `Proposed an edit to ${name}.` }).catch(() => {});
	return row;
}

export async function acceptDocEdit(deps: AppDeps, row: Row, runnerId: string): Promise<Row> {
	if (row.state !== "proposed") throw new RequestError(409, "not_proposed", "This edit was decided already.");
	const siblings = await batchOf(deps, row.batchId);
	await editPage(deps, row.workspaceId, row.docId, runnerId, (pages) => applyTo(pages, row.before, row.after, row.position, siblings, "The doc changed and no longer says that. Propose the edit again."));
	const [next] = await deps.db.update(docEdit).set({ state: "accepted" }).where(eq(docEdit.id, row.id)).returning();
	announce(deps, next!);
	return next!;
}

/** Applies a batch's proposals in the order they were made, in one change of the doc: all of them, or none when one no longer fits. */
export async function acceptDocEditBatch(deps: AppDeps, workspaceId: string, batchId: string, runnerId: string): Promise<Row[]> {
	const rows = await batchOf(deps, batchId);
	const open = rows.filter((r) => r.state === "proposed" && r.workspaceId === workspaceId);
	if (!open.length) throw new RequestError(409, "not_proposed", "Nothing in these edits waits for Accept.");
	const docId = open[0]!.docId;
	await editPage(deps, workspaceId, docId, runnerId, (pages) => {
		let forms = pages;
		const landed: Sibling[] = rows.map((r) => ({ position: r.position, before: r.before, after: r.after, state: r.state }));
		for (const r of open) {
			const page = applyTo(forms, r.before, r.after, r.position, landed, "The doc changed and no longer says what one of these edits replaces. Propose them again.");
			forms = [page];
			landed.find((s) => s.position === r.position)!.state = "accepted";
		}
		return forms[0]!;
	});
	const ids = open.map((r) => r.id);
	const next = await deps.db.update(docEdit).set({ state: "accepted" }).where(inArray(docEdit.id, ids)).returning();
	for (const r of next) announce(deps, r);
	return next.sort((a, b) => a.position - b.position);
}

export async function undoDocEdit(deps: AppDeps, row: Row, runnerId: string | null): Promise<Row> {
	if (row.state === "undone") return row;
	if (row.state === "accepted" || row.state === "applied") {
		if (!runnerId) throw new RequestError(409, "runner_offline", "The workspace's computer is offline, so the doc cannot be changed.");
		await editPage(deps, row.workspaceId, row.docId, runnerId, (pages) => {
			// Added at the end: taking it back removes it, and the blank lines around it.
			if (!row.before) {
				for (const page of pages) {
					const at = locate(page, row.after);
					if (at) return `${page.slice(0, at.from).replace(/\n+$/, "")}${at.from && at.to < page.length ? "\n\n" : ""}${page.slice(at.to).replace(/^\n+/, "")}`;
				}
				throw notFound(pages, row.after, "The doc changed and no longer says what this edit added, so it cannot be taken back.");
			}
			if (!row.after) throw new RequestError(409, "cannot_undo", "This edit took text out, and where it was is not known any more: put it back by hand.");
			return applyTo(pages, row.after, row.before, row.position, [], "The doc changed and no longer says what this edit wrote, so it cannot be taken back.");
		});
	}
	const [next] = await deps.db.update(docEdit).set({ state: "undone" }).where(eq(docEdit.id, row.id)).returning();
	announce(deps, next!);
	return next!;
}
