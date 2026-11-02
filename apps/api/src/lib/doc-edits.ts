/**
 * Doc edits an agent proposes (`yard doc edit`): nothing changes in the doc until someone accepts. Accepting replaces
 * `before` with `after` in the doc's Markdown; undoing an accepted edit puts `before` back, and undoing a proposed one
 * only declines it. The doc is edited through its room, so everyone with it open sees the change.
 */
import { RequestError } from "@yard/shared";
import { pageFragment, readDocs } from "@yard/shared/canvas";
import type { DocEdit } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { eq } from "drizzle-orm";
import { chat, docEdit } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { docHome } from "./sheets.ts";

type Row = typeof docEdit.$inferSelect;
type ChatRow = typeof chat.$inferSelect;

export const docEditDto = (row: Row): DocEdit => ({ id: row.id, docId: row.docId, chatId: row.chatId, before: row.before, after: row.after, state: row.state, createdAt: row.createdAt.toISOString() });

const announce = (deps: Pick<AppDeps, "broker">, row: Row) => deps.broker.publish(`ws:${row.workspaceId}`, "doc_edit.changed", { workspaceId: row.workspaceId, id: row.id, docId: row.docId, chatId: row.chatId, state: row.state });

/** The doc's id from its id or title, in the document that keeps it. */
async function findDoc(deps: Pick<AppDeps, "db" | "rooms">, workspaceId: string, runnerId: string, named: string): Promise<{ docId: string; store: string }> {
	const direct = await docHome(deps.db, deps.rooms, runnerId, workspaceId, named);
	if (direct) return { docId: named, store: direct.docId };
	const titled = await deps.rooms.read(`ws:${workspaceId}`, runnerId, (doc) => readDocs(doc).filter((d) => d.title.toLowerCase() === named.toLowerCase())).catch(() => []);
	if (titled.length > 1) throw new RequestError(409, "doc_ambiguous", `Several docs are called ${named}: use its id (yard-canvas docs shows them).`);
	if (!titled[0]) throw new RequestError(404, "doc_not_found", `There is no doc ${named} (yard-canvas docs shows them).`);
	return { docId: titled[0].id, store: `ws:${workspaceId}` };
}

export async function proposeDocEdit(deps: AppDeps, input: { workspaceId: string; runnerId: string; doc: string; chat: ChatRow; before: string; after: string }): Promise<Row> {
	const { db, rooms, chats } = deps;
	if (input.before === input.after) throw new RequestError(400, "no_change", "That edit changes nothing.");
	const found = await findDoc(deps, input.workspaceId, input.runnerId, input.doc);
	if (input.before) {
		const now = await rooms.read(found.store, input.runnerId, (doc) => fragmentToMarkdown(pageFragment(doc, found.docId)));
		if (!now.includes(input.before)) throw new RequestError(409, "text_not_found", "That text is not in the doc as it is now. Read it again and propose from what it says.");
	}
	const [row] = await db.insert(docEdit).values({ workspaceId: input.workspaceId, docId: found.docId, chatId: input.chat.id, before: input.before, after: input.after }).returning();
	announce(deps, row!);
	await chats.post(input.chat, { role: "system", text: "Proposed an edit to a doc." }).catch(() => {});
	return row!;
}

/** Replaces one text with another in the doc's Markdown: refused when the doc no longer says it, so nothing is overwritten. */
async function replaceIn(deps: Pick<AppDeps, "db" | "rooms">, row: Row, runnerId: string, from: string, to: string, append: boolean): Promise<void> {
	const home = await docHome(deps.db, deps.rooms, runnerId, row.workspaceId, row.docId);
	if (!home) throw new RequestError(404, "doc_not_found", "That doc is gone.");
	await deps.rooms.edit(home.docId, runnerId, (doc) => {
		const fragment = pageFragment(doc, row.docId);
		const now = fragmentToMarkdown(fragment);
		if (from ? !now.includes(from) : !append) throw new RequestError(409, "text_not_found", "The doc changed and no longer says that. Propose the edit again.");
		const next = from ? now.replace(from, () => to) : `${now.trimEnd()}\n\n${to}\n`;
		applyMarkdownToFragment(fragment, next, "doc-edit");
	});
}

export async function acceptDocEdit(deps: AppDeps, row: Row, runnerId: string): Promise<Row> {
	if (row.state !== "proposed") throw new RequestError(409, "not_proposed", "This edit was decided already.");
	await replaceIn(deps, row, runnerId, row.before, row.after, !row.before);
	const [next] = await deps.db.update(docEdit).set({ state: "accepted" }).where(eq(docEdit.id, row.id)).returning();
	announce(deps, next!);
	return next!;
}

export async function undoDocEdit(deps: AppDeps, row: Row, runnerId: string | null): Promise<Row> {
	if (row.state === "undone") return row;
	if (row.state === "accepted") {
		if (!runnerId) throw new RequestError(409, "runner_offline", "The workspace's runner is offline, so the doc cannot be changed.");
		// Added at the end: taking it back removes it.
		await replaceIn(deps, row, runnerId, row.after, row.before, false);
	}
	const [next] = await deps.db.update(docEdit).set({ state: "undone" }).where(eq(docEdit.id, row.id)).returning();
	announce(deps, next!);
	return next!;
}
