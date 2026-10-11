import { newId, RequestError } from "@yard/shared";
import { addBlock, archivedIds, type Block, connectBlocks, DEFAULT_WIDTH, docIds, emptySpot, isContextual, prototypeRequestMessage, readBlocks } from "@yard/shared/canvas";
import { CreateContainerBody, type ContinueInvestigationBody, type CreateInvestigationBody, type Investigation, type SheetInvestigation } from "@yard/shared/contract";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { canvasSheet, chatMessage, repo, user, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { monitorRefs } from "../monitors/context.ts";
import { ensureBoards, pinnedElsewhere, sheetPlace, sheetRoom, type SheetPlace } from "../sheets.ts";
import { type SheetRow, visibleSheets, type WorkspaceRow } from "../workspace-scope.ts";
import type { WorkspaceRole } from "@yard/shared";
import { byTab, pinnedOf, titleOf } from "./context.ts";
import { type ChatEngine, type ChatRow, isSheetChat, type TurnEnd } from "./engine.ts";
import type { PromptInvestigation } from "./prompt.ts";

type UserRef = { id: string; name: string; email: string };
type ContainerRow = Awaited<ReturnType<AppDeps["containers"]["create"]>>;

/** The room a new prototype block is given when it is placed (as the board gives it). */
const PROTOTYPE_HEIGHT = 420;
/** How long the runner may take to pick up notes the agent wrote into the tab's folder, before the tab is counted as empty. */
const SETTLE_MS = 2_000;
const NOTHING_POSTED = "The agent finished without posting anything to the tab.";
const STOPPED = "The investigation was stopped before it finished.";

/** A tab's name from the question: its first line, shortened at a word. */
export function investigationName(question: string): string {
	const line = (question.trim().split("\n")[0] ?? "").replace(/\s+/g, " ").trim();
	if (line.length <= 48) return line || "Investigation";
	const cut = line.slice(0, 47);
	const at = cut.lastIndexOf(" ");
	return `${(at > 24 ? cut.slice(0, at) : cut).replace(/[\s,;:.!?-]+$/, "")}…`;
}

/** What a sheet row says about its investigation (`Sheet.investigation`); null for an ordinary tab. */
export function sheetInvestigation(row: SheetRow): SheetInvestigation | null {
	if (row.kind !== "investigation") return null;
	return { question: row.question ?? "", chatId: row.chatId, state: row.state ?? "running", finishedAt: row.finishedAt?.toISOString() ?? null, error: row.error, blocksPosted: row.blocksPosted };
}

/** The blocks of a tab that count as posted: everything drawn on it that is not archived. */
const postedBlocks = (blocks: Block[]): Block[] => {
	const archived = archivedIds(blocks);
	return blocks.filter((b) => isContextual(b) && !archived.has(b.id));
};

/** What going on from an investigation asks for, in words: the chosen suggestion, what the person added, and where it comes from. */
export function continueInstructions(question: string, body: { suggestion?: string; text?: string }): string {
	const asked = [body.suggestion?.trim(), body.text?.trim()].filter((part): part is string => !!part);
	const from = `This follows the investigation “${question.trim().replace(/\s+/g, " ")}”. What it found is linked as context: the answer, the findings, the lines that prove them and the open questions.`;
	return [...(asked.length ? asked : [`Act on the investigation: ${question.trim()}`]), from].join("\n\n").slice(0, 20_000);
}

/**
 * Investigations: a question an agent answers by reading repositories, on a board tab of its own (`canvas_sheet.kind`
 * `investigation`) with a chat bound to that tab. The tab's state follows the chat's turns: `running` while one works,
 * `finished` when it ended with blocks on the tab, `failed` when it did not. Each change is told as `sheets.changed`.
 */
export class Investigations {
	constructor(
		private readonly deps: AppDeps,
		private readonly chats: ChatEngine,
	) {}

	install(): void {
		this.chats.turnEnded.push((end) => this.onTurnEnd(end));
		// A follow-up turn sets it back to running.
		this.chats.statusChanged.push(async (row, status) => {
			if (status === "running" && isSheetChat(row)) await this.set(row.sheetId!, { state: "running", error: null }, ["finished", "failed"]);
		});
	}

	private changed(workspaceId: string): void {
		this.deps.broker.publish(`ws:${workspaceId}`, "sheets.changed", { workspaceId });
	}

	/** Changes an investigation's row (only while it is in one of `from`, when given) and tells the workspace. */
	private async set(sheetId: string, patch: Partial<Pick<SheetRow, "state" | "error" | "finishedAt" | "blocksPosted">>, from?: NonNullable<SheetRow["state"]>[]): Promise<SheetRow | null> {
		const [row] = await this.deps.db
			.update(canvasSheet)
			.set(patch)
			.where(and(eq(canvasSheet.id, sheetId), eq(canvasSheet.kind, "investigation"), from ? inArray(canvasSheet.state, from) : undefined))
			.returning();
		if (row) this.changed(row.workspaceId);
		return row ?? null;
	}

	/** How many blocks the tab holds, as the API's replica has it; null when it cannot be read (the runner is away). */
	private async countBlocks(sheet: SheetRow): Promise<{ all: number; own: number } | null> {
		const [ws] = await this.deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, sheet.workspaceId));
		if (!ws?.runnerId || !this.deps.links.isOnline(ws.runnerId)) return null;
		return this.deps.rooms
			.read(docIds.sheet(sheet.workspaceId, sheet.id), ws.runnerId, (doc) => {
				const blocks = postedBlocks(readBlocks(doc));
				// The repository blocks are put there when the investigation is made: what the agent posted is the rest.
				return { all: blocks.length, own: blocks.filter((b) => b.type !== "repo").length };
			})
			.catch(() => null);
	}

	/**
	 * The end of a turn in an investigation's chat sets the tab's state: `finished` when it ended well with something
	 * posted, `failed` with what happened otherwise. A turn that carries on by itself (cut off, or held for usage), or
	 * that ended with a question to the person, leaves it `running`.
	 */
	private async onTurnEnd(end: TurnEnd): Promise<void> {
		if (!isSheetChat(end.chat) || end.continues || end.held) return;
		const [sheet] = await this.deps.db.select().from(canvasSheet).where(and(eq(canvasSheet.id, end.chat.sheetId!), eq(canvasSheet.kind, "investigation")));
		if (!sheet) return;
		if (end.ok && end.questions.length) return;
		const finishedAt = new Date();
		if (!end.ok) {
			const count = await this.countBlocks(sheet);
			await this.set(sheet.id, { state: "failed", error: end.cancelled ? STOPPED : (end.error?.message ?? "The agent stopped with an error."), finishedAt, ...(count ? { blocksPosted: count.all } : {}) });
			return;
		}
		let count = await this.countBlocks(sheet);
		// Notes written into the tab's folder become blocks at the runner's next look at the files: wait for that once.
		if (count && count.own === 0) {
			await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
			count = await this.countBlocks(sheet);
		}
		if (count && count.own === 0) await this.set(sheet.id, { state: "failed", error: NOTHING_POSTED, finishedAt, blocksPosted: count.all });
		else await this.set(sheet.id, { state: "finished", error: null, finishedAt, ...(count ? { blocksPosted: count.all } : {}) });
		// What was still being picked up when the turn ended is counted a moment later.
		if (count && count.own > 0) {
			const timer = setTimeout(() => {
				void this.countBlocks(sheet)
					.then((late) => (late && late.all !== count!.all ? this.set(sheet.id, { blocksPosted: late.all }, ["finished"]) : null))
					.catch(() => {});
			}, SETTLE_MS);
			timer.unref?.();
		}
	}

	/** What a turn of an investigation's chat is told about its investigation. */
	async promptFor(row: ChatRow, place: SheetPlace, docId: string, runnerId: string): Promise<PromptInvestigation | undefined> {
		const [sheet] = await this.deps.db.select().from(canvasSheet).where(eq(canvasSheet.id, place.sheetId!));
		if (!sheet || sheet.kind !== "investigation") return undefined;
		const repos = await this.deps.rooms.read(docId, runnerId, (doc) => postedBlocks(readBlocks(doc)).flatMap((b) => (b.type === "repo" ? [b.slug] : []))).catch(() => []);
		return { sheetId: sheet.id, name: sheet.name, question: sheet.question ?? row.blockTitle ?? "", repos: [...new Set(repos)], followUp: row.nextSeq > 1 };
	}

	private async names(ids: (string | null)[]): Promise<Map<string, { id: string; name: string }>> {
		const wanted = [...new Set(ids.filter((id): id is string => !!id))];
		const rows = wanted.length ? await this.deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted)) : [];
		return new Map(rows.map((r) => [r.id, r]));
	}

	private dto(row: SheetRow, boards: { id: string; name: string }[], people: Map<string, { id: string; name: string }>): Investigation {
		return {
			sheetId: row.id,
			name: row.name,
			boardId: row.boardId ?? "",
			boardName: boards.find((b) => b.id === row.boardId)?.name ?? "",
			chatId: row.chatId,
			question: row.question ?? "",
			state: row.state ?? "running",
			error: row.error,
			blocksPosted: row.blocksPosted,
			createdBy: row.createdBy ? (people.get(row.createdBy) ?? null) : null,
			createdAt: row.createdAt.toISOString(),
			finishedAt: row.finishedAt?.toISOString() ?? null,
		};
	}

	async describe(row: SheetRow): Promise<Investigation> {
		return this.dto(row, await ensureBoards(this.deps.db, row.workspaceId), await this.names([row.createdBy]));
	}

	/** The investigations of a workspace on tabs this person may open, newest first. */
	async list(workspaceId: string, viewer: { userId: string; role: WorkspaceRole }): Promise<Investigation[]> {
		const rows = (await visibleSheets(this.deps.db, viewer.userId, { workspaceId, role: viewer.role })).map((r) => r.sheet).filter((sheet) => sheet.kind === "investigation");
		const boards = await ensureBoards(this.deps.db, workspaceId);
		const people = await this.names(rows.map((r) => r.createdBy));
		return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1)).map((row) => this.dto(row, boards, people));
	}

	/**
	 * The repositories an investigation reads: the ones asked for; else the repository blocks among its context blocks;
	 * else the workspace's pinned repositories. Each must be mounted in the workspace.
	 */
	private async reposFor(ws: WorkspaceRow, runnerId: string, creator: UserRef, body: z.infer<typeof CreateInvestigationBody>, tabs: { place: SheetPlace; blockIds: string[] }[]) {
		const { db, rooms } = this.deps;
		const mounted = await db.select({ repo, branch: workspaceRepo.branch }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		const of = (ids: string[]) => [...new Set(ids)].flatMap((id) => mounted.find((m) => m.repo.id === id) ?? []);
		if (body.repos?.length) {
			for (const r of body.repos) if (!mounted.some((m) => m.repo.id === r.repoId)) throw new RequestError(404, "repo_not_found", "That repository is not mounted in this workspace.");
			return of(body.repos.map((r) => r.repoId));
		}
		const repoBlocks = (blocks: Block[], picked: Set<string>) => blocks.filter((b) => picked.has(b.id) || (!!b.parent && picked.has(b.parent))).flatMap((b) => (b.type === "repo" ? [b.repoId] : []));
		const fromContext: string[] = [];
		for (const tab of tabs) fromContext.push(...(await rooms.read(tab.place.docId, runnerId, (doc) => repoBlocks(readBlocks(doc), new Set(tab.blockIds))).catch(() => [])));
		if (of(fromContext).length) return of(fromContext);
		const left = new Set(body.excludedPins ?? []);
		const pinnedHere = await rooms
			.read(docIds.workspace(ws.id), runnerId, (doc) => pinnedOf(readBlocks(doc)).flatMap(({ block, members }) => (left.has(block.id) ? [] : [block, ...members])))
			.catch(() => [] as Block[]);
		const elsewhere = (await pinnedElsewhere(db, rooms, runnerId, creator.id, ws.id, docIds.workspace(ws.id)).catch(() => [])).flatMap((tab) => tab.pins.flatMap((pin) => (left.has(pin.block.id) ? [] : [pin.block, ...pin.members.map((m) => m.block)])));
		return of([...pinnedHere, ...elsewhere].flatMap((b) => (b.type === "repo" ? [b.repoId] : [])));
	}

	/**
	 * Makes an investigation: a tab of the board named from the question, a chat bound to that tab, the repositories to
	 * read as repository blocks on it, and the question as the chat's first message. The caller has checked that the
	 * person may edit the workspace and that its runner is live (`runnerId`).
	 */
	async create(ws: WorkspaceRow, runnerId: string, creator: UserRef, body: z.infer<typeof CreateInvestigationBody>): Promise<Investigation> {
		const { db, rooms, agents } = this.deps;
		// Told now, rather than as a failed turn on a tab that already exists.
		await agents.resolve(creator.id, body, await agents.defaultsFor(ws));
		const position = await sheetRoom(db, ws.id, runnerId);
		const boards = await ensureBoards(db, ws.id);
		const board = body.boardId ? boards.find((b) => b.id === body.boardId) : boards.find((b) => b.first);
		if (!board) throw new RequestError(404, "board_not_found");
		// Context blocks are read from their own tabs, which the person must be able to open.
		const tabs: { place: SheetPlace; blockIds: string[] }[] = [];
		// (No tab is "this" one yet, so every block is grouped under its own.)
		for (const tab of byTab("-", [], body.blocks ?? []).others) {
			const place = await sheetPlace(db, creator.id, ws.id, tab.sheetId);
			if (!place) throw new RequestError(404, "sheet_not_found", "One of the blocks is on a tab that is gone, or that you may not open.");
			tabs.push({ place, blockIds: tab.blockIds });
		}
		const monitorIds = [...new Set(body.monitorIds ?? [])];
		if (monitorIds.length && (await monitorRefs(this.deps, ws.id, monitorIds)).length !== monitorIds.length) throw new RequestError(404, "monitor_not_found", "One of the monitors given as context is not in this workspace.");
		const repos = await this.reposFor(ws, runnerId, creator, body, tabs);

		const question = body.question.trim();
		const [made] = await db.insert(canvasSheet).values({ workspaceId: ws.id, boardId: board.id, name: investigationName(question), position, createdBy: creator.id, kind: "investigation", question, state: "running" }).returning();
		const chatRow = await this.chats.ensureSheet(ws.id, made!.id, creator.id, question);
		const [sheet] = await db.update(canvasSheet).set({ chatId: chatRow.id }).where(eq(canvasSheet.id, made!.id)).returning();
		this.changed(ws.id);

		// The repositories it reads are on the tab from the start: the excerpts the agent extracts hang off them.
		if (repos.length) {
			await rooms
				.edit(docIds.sheet(ws.id, sheet!.id), runnerId, (doc) => {
					for (const { repo: r, branch } of repos) {
						const spot = emptySpot(readBlocks(doc), DEFAULT_WIDTH.repo, 200);
						addBlock(doc, { type: "repo", x: spot.x, y: spot.y, title: r.fullName, repoId: r.id, slug: r.slug, branch: branch ?? r.defaultBranch, highlights: [], by: creator.name, byId: creator.id });
					}
				})
				.catch((err) => console.error(JSON.stringify({ tag: "investigation_repos_failed", sheetId: sheet!.id, error: String(err) })));
		}
		try {
			await this.chats.send(chatRow, creator, {
				text: question,
				contextBlocks: tabs.flatMap((tab) => tab.blockIds.map((blockId) => ({ sheetId: tab.place.sheetId, blockId }))),
				excludedPins: body.excludedPins ?? [],
				attachments: body.attachments ?? [],
				monitorIds,
				provider: body.provider,
				model: body.model,
				effort: body.effort,
			});
		} catch (err) {
			// The question never reached the agent: the tab says so, and "Ask again" sends it.
			await this.set(sheet!.id, { state: "failed", error: err instanceof Error ? err.message : "The question could not be sent to the agent.", finishedAt: new Date() });
		}
		const [fresh] = await db.select().from(canvasSheet).where(eq(canvasSheet.id, sheet!.id));
		return this.describe(fresh ?? sheet!);
	}

	/** The `next` card a suggestion's title names, in the investigation's chat: the newest one, as `fromChat` takes it. */
	private async nextCard(chatId: string | null, suggestion: string | undefined): Promise<{ chatId: string; messageId: string; index: number } | undefined> {
		const title = suggestion?.trim();
		if (!chatId || !title) return undefined;
		const rows = await this.deps.db.select({ id: chatMessage.id, meta: chatMessage.meta }).from(chatMessage).where(and(eq(chatMessage.chatId, chatId), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(20);
		for (const row of rows) {
			const index = (row.meta?.actions ?? []).findIndex((action) => action.kind === "next" && action.title === title);
			if (index >= 0) return { chatId, messageId: row.id, index };
		}
		return undefined;
	}

	/**
	 * Goes on from an investigation with every block of its tab as context. `work` and `spec` make a project the way
	 * `POST /v1/workspaces/{ws}/containers` does (flow `direct` or `spec`); `prototype` puts a prototype block on the
	 * tab, connected to the blocks it is made from, and asks its own chat for the first round, as the board does.
	 */
	async continue(sheet: SheetRow, ws: WorkspaceRow, runnerId: string, actor: UserRef, body: z.infer<typeof ContinueInvestigationBody>): Promise<{ kind: "project"; container: ContainerRow } | { kind: "prototype"; sheetId: string; blockId: string; chatId: string }> {
		const { rooms, containers } = this.deps;
		const docId = docIds.sheet(ws.id, sheet.id);
		const question = sheet.question ?? sheet.name;
		const blocks = await rooms.read(docId, runnerId, (doc) => postedBlocks(readBlocks(doc)).filter((b) => !b.parent));
		const choice = { provider: body.provider, model: body.model, effort: body.effort };
		if (body.as !== "prototype") {
			const fromChat = await this.nextCard(sheet.chatId, body.suggestion);
			const create = CreateContainerBody.parse({ instructions: continueInstructions(question, body), flow: body.as === "work" ? "direct" : "spec", blockIds: blocks.slice(0, 100).map((b) => b.id), sheetId: sheet.id, ...(fromChat ? { fromChat } : {}), ...choice });
			return { kind: "project", container: await containers.create(ws, actor, create) };
		}
		// Told now, rather than as a block that never gets its first round.
		await this.deps.agents.resolve(actor.id, choice, await this.deps.agents.defaultsFor(ws));
		const what = ([body.suggestion?.trim(), body.text?.trim()].filter(Boolean).join("\n\n") || question).slice(0, 2000);
		const title = (what.split("\n")[0] ?? "").replace(/[.:]\s*$/, "").slice(0, 80);
		const links = blocks.filter((b) => b.type !== "prototype");
		const blockId = newId("blk");
		await rooms.edit(docId, runnerId, (doc) => {
			const spot = emptySpot(readBlocks(doc), DEFAULT_WIDTH.prototype, PROTOTYPE_HEIGHT);
			addBlock(doc, { type: "prototype", id: blockId, x: spot.x, y: spot.y, title, request: { what }, by: actor.name, byId: actor.id });
			// From the prototype, so the lines are drawn thin: "this is about that".
			for (const other of links) connectBlocks(doc, blockId, other.id, { by: actor.name, byId: actor.id });
		});
		const chatRow = await this.chats.ensureBlock(ws.id, sheet.id, blockId, actor.id, title);
		await this.chats.send(chatRow, actor, { text: prototypeRequestMessage({ what, blocks: links.map((b) => titleOf(b) || "Untitled") }), contextBlockIds: links.map((b) => b.id), sheetId: sheet.id, attachments: [], ...choice });
		return { kind: "prototype", sheetId: sheet.id, blockId, chatId: chatRow.id };
	}
}
