/**
 * The prototype blocks of one canvas: starting one ("Prototype" on a selection, "Add" then "Prototype"), the gallery a
 * block draws, the review it opens into, comments on its screens, "Refine", "Create spec", "Start work", and its
 * screens as chat context.
 *
 * A prototype is made by an agent in a chat of the block's own (`BlockChats`): the block is put on the board at once,
 * with what was asked for (`request`), and the agent fills it by running `yard-canvas prototype`. Comments are kept on
 * the block, so everyone on the board sees them live. On a project's canvas there is no block chat: a prototype there
 * was made by the project's agent, and "Refine" writes to the project's chat (`host.askAgent`).
 */
import { uploadFile } from "#lib/uploads.ts";
import { SvelteMap } from "svelte/reactivity";
import { goto } from "$app/navigation";
import { newId } from "@yard/shared";
import {
	addBlock,
	commentState,
	connectBlocks,
	DEFAULT_WIDTH,
	getBlock,
	contextual,
	titleOfBlock,
	isKept,
	newestComment,
	pendingComments,
	placeNew,
	PROTOTYPE_MESSAGE_MAX,
	prototypeRefineComments,
	prototypeRefineMessage,
	prototypeRequestMessage,
	refinable,
	roundDir,
	ROUND_COMMENTS,
	screenChange,
	screenContextId,
	sendForRefine,
	specLinks,
	splitContextIds,
	updateBlock,
	usedFor,
	type Block,
	type BlockOf,
	type CommentAttachment,
	MAX_COMMENT_ATTACHMENTS,
	type PrototypeComment,
	type PrototypeScreen,
	type PrototypePrefs,
} from "@yard/shared/canvas";
import type { ContextEntity } from "@yard/shared/contract";
import type { PrototypeTile, RailRound } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { AgentChoice } from "#lib/chat/chat.svelte.ts";
import { sendContext } from "#lib/chat/send-context.ts";
import type { CanvasState } from "./canvas.svelte.ts";

/** What a prototype started from a doc's composer brings: the run's preferences, the docs and files it reads, where it was started. */
export interface PrototypeRun {
	prefs?: PrototypePrefs;
	/** Docs and blocks of any tab given as context beside the prototype (the composer's chips, a comment's attachments). */
	context?: ContextEntity[];
	attachments?: string[];
	docId?: string;
	/** The agent, model and effort its first round runs with; left out, the workspace's default. */
	choice?: AgentChoice;
	/** The prototype's own chat, once it has its first message. */
	onchat?: (chatId: string, blockId: string) => void;
}
import type { Point } from "./geometry.ts";

/** The room a new prototype block is given when it is placed: about what it takes with a first round of screens. */
const PROTOTYPE_HEIGHT = 420;

type PrototypeBlock = BlockOf<"prototype">;

/** "New prototype": what to mock, the page it starts from, and the blocks it is made from. */
export interface PrototypeFormState {
	at: Point | undefined;
	/** The blocks it is made from (a selection): they are its context and get connected to it. */
	links: string[];
	what: string;
	from: string;
	phone: boolean;
	busy: boolean;
	error: string | null;
}

/** What a prototype block draws (`PrototypeBlock`'s props). */
export interface PrototypeView {
	title: string;
	round: number;
	screens: PrototypeTile[];
	folder: string;
	comments: number;
	refine: number;
	working: { caption: string | null } | null;
	/** The agent asked something and waits: its questions. The block shows them with "Answer". */
	asking: { questions: string[] } | null;
	request: string;
	error: string | null;
	selected: ReadonlySet<string>;
	busy: "refine" | "spec" | "start" | null;
	rounds: RailRound[];
	/** The current round's change log, what it changed on purpose. */
	changed: string[];
	/** Open comments on the whole round. */
	roundComments: number;
}

/** Why the agent could not be asked, in words. */
function askError(err: unknown): string {
	const code = (err as { code?: string }).code;
	if (code === "agent_required" || code === "agent_unsupported" || code === "agent_not_connected") return "A prototype needs an agent account. Connect one under Account settings, Agents.";
	if (code === "runner_offline") return "The runner is offline, so the agent cannot work right now.";
	return (err as Error).message || "The agent could not be asked.";
}

export class PrototypeBlocks {
	/** "New prototype" is open. */
	form = $state.raw<PrototypeFormState | null>(null);
	/** The prototype whose review is open. */
	openId = $state<string | null>(null);
	/** The screen shown large in the review; null: its grid. */
	screenId = $state<string | null>(null);
	/** Screens picked as chat context, by block. */
	readonly picked = new SvelteMap<string, ReadonlySet<string>>();
	/** Blocks with an action under way. */
	readonly busy = new SvelteMap<string, "refine" | "spec" | "start">();
	/** Why the agent could not be asked for a block, until the next try. */
	readonly failed = new SvelteMap<string, string>();

	constructor(private readonly canvas: CanvasState) {}

	get #board(): boolean {
		return !this.canvas.host.container;
	}

	get canEdit(): boolean {
		return !this.canvas.readOnly;
	}

	/** The prototype blocks of this canvas, in the order they were made. */
	get list(): PrototypeBlock[] {
		return this.canvas.blocks.filter((block): block is PrototypeBlock => block.type === "prototype" && !block.archived);
	}

	#of(id: string | null): PrototypeBlock | null {
		const block = id ? this.canvas.byId.get(id) : undefined;
		return block?.type === "prototype" ? block : null;
	}

	/** The block's agent is at work on a round. */
	working(block: PrototypeBlock): { caption: string | null } | null {
		if (this.#board) return this.canvas.blockChats.working(block.id) ? { caption: this.canvas.blockChats.caption(block.id) } : null;
		// In a project the round is made by the project's agent: it works on this prototype while comments wait for a round.
		return this.canvas.host.agentWorking && block.comments.some((comment) => commentState(comment) === "sent") ? { caption: null } : null;
	}

	/** The block's agent asked a question and waits for the answer (a board's block only: a project's agent asks in the project's chat). */
	asking(block: PrototypeBlock): { questions: string[] } | null {
		return this.#board ? this.canvas.blockChats.asking(block.id) : null;
	}

	/** Why the round asked for was not made: the request failed, or the agent's turn stopped with an error before it was in. */
	stopped(block: PrototypeBlock): string | null {
		const failed = this.failed.get(block.id);
		if (failed) return failed;
		if (this.working(block) || (this.#board ? this.canvas.blockChats.of(block.id)?.status : undefined) !== "error") return null;
		return block.screens.length === 0 || refinable(block.comments).some((c) => commentState(c) === "sent") ? "The agent stopped with an error. Open its log to see why." : null;
	}

	titleOf(block: PrototypeBlock): string {
		return titleOfBlock(block);
	}

	#tile(block: PrototypeBlock, screen: PrototypeScreen): PrototypeTile {
		const newest = newestComment(block.comments, screen.id);
		return { id: screen.id, name: screen.name, src: this.canvas.host.fileUrl(screen.image), comments: pendingComments(block.comments, screen.id).length, newest: newest?.text.replace(/\s+/g, " ").slice(0, 120), capture: screen.capture, change: this.changeOf(block, block.round, screen.id) };
	}

	/** What round `round` did to a screen, against the round before it. */
	changeOf(block: PrototypeBlock, round: number, screenId: string) {
		const entry = round === block.round ? { screens: block.screens, changes: block.changes } : block.rounds.find((r) => r.round === round);
		if (!entry) return null;
		const previous = round > 1 ? (block.rounds.find((r) => r.round === round - 1)?.screens ?? null) : null;
		return screenChange({ round, screens: entry.screens, changes: entry.changes, previous }, screenId);
	}

	/** Every made round, oldest first, with what it holds and what it was made from. */
	rail(block: PrototypeBlock): RailRound[] {
		if (block.round < 1) return [];
		const entries = [...block.rounds.filter((r) => r.round < block.round), { round: block.round, screens: block.screens }].sort((a, b) => a.round - b.round);
		return entries.map((entry) => {
			const n = entry.screens.filter((screen) => !screen.capture).length;
			const used = usedFor(block.comments, entry.round).filter((c) => !c.replyTo && !c.agent).length;
			const from = entry.round === entries[0]!.round ? ", from the request" : used ? `, from ${used} ${used === 1 ? "comment" : "comments"}` : "";
			return { round: entry.round, detail: `${n} ${n === 1 ? "screen" : "screens"}${from}` };
		});
	}

	view(block: PrototypeBlock): PrototypeView {
		const working = this.working(block);
		return {
			title: this.titleOf(block),
			round: block.round,
			screens: block.screens.map((screen) => this.#tile(block, screen)),
			folder: block.dir && block.round > 0 ? roundDir(block.dir, block.round) : "",
			comments: pendingComments(block.comments).length,
			refine: working ? 0 : refinable(block.comments).length,
			working,
			asking: this.asking(block),
			request: block.request?.what ?? "",
			error: this.stopped(block),
			selected: this.picked.get(block.id) ?? new Set<string>(),
			busy: this.busy.get(block.id) ?? null,
			rounds: this.rail(block),
			changed: block.changes.changed.map((c) => c.what.replace(/[.\s]+$/, "")),
			roundComments: pendingComments(block.comments, ROUND_COMMENTS).length,
		};
	}

	// ── Starting one ───────────────────────────────────────────────────────

	/** "Prototype" on a selection: the form, with those blocks as what it is made from. */
	start(blockIds: string[]): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		const links = blockIds.flatMap((id) => this.canvas.byId.get(id) ?? []).filter((block) => contextual(block) && block.type !== "prototype");
		this.form = { at: undefined, links: links.map((block) => block.id), what: "", from: "", phone: false, busy: false, error: null };
	}

	/** "Add", then "Prototype". */
	add(at?: Point): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		this.form = { at, links: [], what: "", from: "", phone: false, busy: false, error: null };
	}

	setForm(change: Partial<Pick<PrototypeFormState, "what" | "from" | "phone">>): void {
		if (this.form) this.form = { ...this.form, ...change, error: null };
	}

	closeForm(): void {
		if (!this.form?.busy) this.form = null;
	}

	/** The titles of the blocks the form's prototype is made from. */
	get formBlocks(): string[] {
		return (this.form?.links ?? []).flatMap((id) => this.canvas.byId.get(id) ?? []).map((block) => this.canvas.titleOf(block) || "Untitled");
	}

	/** The request field's "Build prototype": the same as filling the form and pressing "Make the prototype". */
	async request(what: string, blockIds: string[], run?: PrototypeRun): Promise<{ id: string; title: string } | null> {
		if (this.canvas.readOnly) return (this.canvas.refused(), null);
		const links = blockIds.flatMap((id) => this.canvas.byId.get(id) ?? []).filter((block) => contextual(block) && block.type !== "prototype");
		this.form = { at: undefined, links: links.map((block) => block.id), what, from: "", phone: false, busy: false, error: null };
		return this.submit(run);
	}

	/**
	 * "Make the prototype": the block appears at once, working, connected by thin lines to what it is made from; then
	 * its own chat gets the request as its first message.
	 */
	async submit(run?: PrototypeRun): Promise<{ id: string; title: string } | null> {
		const form = this.form;
		const canvas = this.canvas;
		if (!form || form.busy) return null;
		const what = form.what.trim();
		if (what.length < 3) return null;
		const links = form.links.flatMap((id) => canvas.byId.get(id) ?? []);
		const w = DEFAULT_WIDTH.prototype;
		const measure = (block: Block) => canvas.rectOf(block).h;
		const boxes = links.map((block) => canvas.rectOf(block));
		const near = boxes.length ? { x: Math.max(...boxes.map((box) => box.x + box.w)) + 60, y: Math.min(...boxes.map((box) => box.y)) } : undefined;
		const view = canvas.view;
		const spot = form.at ?? placeNew(canvas.blocks, w, PROTOTYPE_HEIGHT, near ? "free" : canvas.layout, { near: near ?? (canvas.layout === "free" ? { x: view.x + (view.w - w) / 2, y: view.y + (view.h - PROTOTYPE_HEIGHT) / 2 - 20 } : undefined), measure, gap: 20 });
		const id = newId("blk");
		const from = form.from.trim();
		const title = what.split("\n")[0]!.replace(/[.:]\s*$/, "").slice(0, 80);
		const request = { what: what.slice(0, 2000), ...(from ? { from: from.slice(0, 500) } : {}), ...(form.phone ? { phone: true } : {}) };
		let made: Block | null = null;
		canvas.editNotes(({ doc, origin, by, byId }) => {
			made = addBlock(doc, { type: "prototype", id, x: spot.x, y: spot.y, title, request, by, byId }, origin);
			// From the prototype, so the lines are drawn thin: "this is about that".
			for (const other of links) connectBlocks(doc, id, other.id, { by, byId }, origin);
		}, "add prototype");
		if (!made) return null;
		this.form = null;
		canvas.select([id]);
		canvas.revealBlock(id);
		const text = prototypeRequestMessage({ what, from, phone: form.phone, blocks: links.map((block) => canvas.titleOf(block) || "Untitled"), attachments: (run?.attachments?.length ?? 0) + (run?.context?.filter((ref) => ref.kind === "doc").length ?? 0) }, run?.prefs);
		await this.#ask(made, text, links.map((block) => block.id), run);
		return { id, title };
	}

	/** What comments sent to the agent have attached, read with them: files as attachments, docs and blocks as context. */
	#attached(block: Block, comments: readonly PrototypeComment[], files: readonly string[] = []): Pick<PrototypeRun, "attachments" | "context"> {
		const attached = comments.flatMap((c) => c.attachments ?? []);
		const paths = [...new Set([...files, ...attached.flatMap((a) => (a.kind === "file" ? [a.path] : []))])];
		const { context } = sendContext(attached.flatMap((a) => (a.kind === "doc" ? [{ kind: "doc", id: a.id }] : a.kind === "block" && a.id !== block.id ? [{ kind: "block", id: a.id, sheetId: a.sheetId }] : [])));
		return { ...(paths.length ? { attachments: paths } : {}), ...(context.length ? { context } : {}) };
	}

	/** "Ask again" on a prototype whose first round never arrived: the same request, sent again. */
	async retry(block: PrototypeBlock): Promise<void> {
		if (this.canvas.readOnly) return this.canvas.refused();
		if (!block.request?.what) return this.openLog(block);
		const links = specLinks(this.canvas.connectors, block.id).flatMap((id) => this.canvas.byId.get(id) ?? []);
		await this.#ask(block, prototypeRequestMessage({ what: block.request.what, from: block.request.from, phone: block.request.phone, blocks: links.map((other) => this.canvas.titleOf(other) || "Untitled") }), links.map((other) => other.id));
	}

	/**
	 * Writes one message to the agent that makes this prototype: on a board the block's own chat (made on first use), in
	 * a project the project's chat. The block shows Working at once. False when the agent could not be asked.
	 */
	async #ask(block: Block, text: string, blockIds: string[], run?: PrototypeRun): Promise<boolean> {
		const canvas = this.canvas;
		const host = canvas.host;
		this.failed.delete(block.id);
		if (!this.#board) {
			const sent = host.askAgent ? await host.askAgent(text, blockIds) : false;
			if (!sent) this.failed.set(block.id, "The project's agent could not be asked. Write to it in the chat.");
			return sent;
		}
		const chats = canvas.blockChats;
		chats.expect(block.id);
		try {
			const sheetId = chats.sheetId;
			const title = (block.type === "prototype" ? this.titleOf(block) : canvas.titleOf(block)).slice(0, 200);
			const chat = await unwrap(api.POST("/v1/workspaces/{ws}/block-chats", { params: { path: { ws: host.workspaceId } }, body: { blockId: block.id, sheetId, title } }));
			await unwrap(api.POST("/v1/chats/{id}/messages", { params: { path: { id: chat.id } }, body: { text, context: [...sendContext(blockIds.map((id) => ({ kind: "block", id }))).context, ...(run?.context ?? [])], sheetId, attachments: run?.attachments ?? [], ...(run?.docId ? { docId: run.docId } : {}), ...(run?.choice?.provider ? { provider: run.choice.provider, model: run.choice.model || undefined, effort: run.choice.effort || undefined } : {}) } }));
			run?.onchat?.(chat.id, block.id);
			return true;
		} catch (err) {
			chats.unexpect(block.id);
			this.failed.set(block.id, askError(err));
			host.toast(askError(err), "error");
			return false;
		}
	}

	// ── The review ─────────────────────────────────────────────────────────

	/**
	 * Opens the prototype's review (the same as its page in the library, in a dialog over the canvas): its grid of
	 * screens, or one screen large.
	 */
	open(id: string, screenId?: string): void {
		const block = this.#of(id);
		if (!block) return;
		// One thing open over the board at a time.
		if (this.canvas.expandedId) this.canvas.collapse();
		this.canvas.specs.close();
		this.openId = id;
		this.screenId = screenId && block.screens.some((screen) => screen.id === screenId) ? screenId : null;
	}

	close(): void {
		this.openId = null;
		this.screenId = null;
	}

	/** The block whose review is open, while it is still on the canvas. */
	get opened(): PrototypeBlock | null {
		return this.#of(this.openId);
	}

	/** One screen large in the open review, or its grid (null). */
	showScreen(id: string | null): void {
		this.screenId = id;
	}

	// ── Comments ───────────────────────────────────────────────────────────

	/** One change to a block's comments, read from the document as it is now so someone else's comment is not lost. */
	#comments(blockId: string, change: (comments: PrototypeComment[]) => PrototypeComment[], label: string): boolean {
		return this.canvas.editEdges((doc, origin) => {
			const block = getBlock(doc, blockId);
			if (block?.type !== "prototype") return;
			updateBlock(doc, blockId, { comments: change(block.comments).slice(-500) } as Partial<Block>, origin);
		}, label);
	}

	/** A comment (or reply) may be changed by its author only, and only while it is open: a sent comment is what the agent was asked. */
	#mine(comment: PrototypeComment): boolean {
		return !comment.agent && comment.authorId === this.canvas.host.user.id && commentState(comment) === "open";
	}

	/** Edit: the author's own open comment or reply gets new text. */
	editComment(blockId: string, commentId: string, text: string): boolean {
		const trimmed = text.trim();
		if (!trimmed) return false;
		if (this.canvas.readOnly) return (this.canvas.refused(), false);
		return this.#comments(blockId, (comments) => comments.map((c) => (c.id === commentId && this.#mine(c) ? { ...c, text: trimmed.slice(0, 4000) } : c)), "edit comment");
	}

	/** Delete: the author's own open comment or reply goes, with the replies under it. */
	removeComment(blockId: string, commentId: string): boolean {
		if (this.canvas.readOnly) return (this.canvas.refused(), false);
		return this.#comments(
			blockId,
			(comments) => {
				const target = comments.find((c) => c.id === commentId);
				if (!target || !this.#mine(target)) return comments;
				return comments.filter((c) => c.id !== commentId && c.replyTo !== commentId);
			},
			"delete comment",
		);
	}

	// ── The block's own actions ────────────────────────────────────────────

	/**
	 * "Refine with N comments": every open comment is marked as sent for the next round and goes to the agent in one
	 * message, each under the screen and page it is about. The round shown stays until the new one is in; the comments
	 * become its history then (`yard-canvas prototype` does that, on the runner).
	 */
	async refine(block: PrototypeBlock): Promise<void> {
		if (this.canvas.readOnly) return this.canvas.refused();
		if (this.busy.has(block.id) || this.working(block)) return;
		const { sent } = sendForRefine(block.comments, block.round);
		if (sent.length === 0) return;
		this.busy.set(block.id, "refine");
		try {
			const made = await this.#refineMessage(block, { comments: sent });
			if (!made || !this.#markSent(block, sent)) return;
			const run = this.#attached(block, sent, made.files);
			await this.#ask(block, made.text, [block.id], run);
		} finally {
			this.busy.delete(block.id);
		}
	}

	/**
	 * The message of a refine and the files that go with it. Comments too long for a message are written to a file the
	 * message names. Null, said in words, when it cannot be sent: nothing has been marked as sent then.
	 */
	async #refineMessage(block: PrototypeBlock, input: { comments: readonly PrototypeComment[]; overall?: string; attachments?: string[] }): Promise<{ text: string; files: string[] } | null> {
		const facts = { title: this.titleOf(block), dir: block.dir, round: block.round, screens: block.screens, comments: input.comments, changes: block.changes, overall: input.overall, attachments: input.attachments };
		const composed = input.attachments ?? [];
		const text = prototypeRefineMessage(facts);
		if (text.length <= PROTOTYPE_MESSAGE_MAX) return { text, files: composed };
		const host = this.canvas.host;
		try {
			const file = new File([prototypeRefineComments(facts)], `refine-round-${block.round + 1}-comments.md`, { type: "text/markdown" });
			const { path } = await uploadFile(host.workspaceId, file, { container: host.container ?? undefined, purpose: "attachments" });
			const named = prototypeRefineMessage({ ...facts, commentsFile: path });
			if (named.length <= PROTOTYPE_MESSAGE_MAX) return { text: named, files: [...composed, path] };
			this.#refused(block, `This prototype has too many screens to refine in one message (${named.length.toLocaleString("en")} of ${PROTOTYPE_MESSAGE_MAX.toLocaleString("en")} characters).`);
		} catch (err) {
			this.#refused(block, `The comments could not be written to a file for the agent: ${(err as Error).message}`);
		}
		return null;
	}

	#refused(block: PrototypeBlock, message: string): void {
		this.failed.set(block.id, message);
		this.canvas.host.toast(message, "error");
	}

	/** Marks exactly the comments the message holds as sent for the next round. */
	#markSent(block: PrototypeBlock, sent: readonly PrototypeComment[]): boolean {
		const ids = new Set(sent.map((c) => c.id));
		return this.#comments(block.id, (comments) => comments.map((c) => (ids.has(c.id) ? { ...c, sentForRound: block.round + 1 } : c)), "refine");
	}

	/**
	 * Refine from a prototype's page: the open comments of the kept screens are sent for the next round, with the
	 * overall comment and the sketches attached in the composer, in one message to the prototype's own chat. Screens
	 * that are not kept are left out of the round. False when there was nothing to send or the agent could not be asked.
	 */
	async refineKept(block: PrototypeBlock, input: { overall: string; attachments: string[]; run?: Pick<PrototypeRun, "docId" | "onchat"> }): Promise<boolean> {
		if (this.canvas.readOnly) return (this.canvas.refused(), false);
		if (this.busy.has(block.id)) return false;
		if (this.working(block)) {
			this.canvas.host.toast("A round is being made already. Comment on, and refine again when it is in.");
			return false;
		}
		const kept = new Set([...block.screens.filter(isKept).map((screen) => screen.id), ROUND_COMMENTS]);
		const overall = input.overall.trim();
		if (!refinable(block.comments).some((c) => kept.has(c.screen) && !c.agent) && !overall && !input.attachments.length) {
			this.canvas.host.toast("Nothing to refine yet: comment on a kept screen, or write an overall comment.");
			return false;
		}
		const sent = refinable(block.comments).filter((c) => kept.has(c.screen) && !c.agent);
		// The agent's replies go along under what they answer, so it knows what it said it would do.
		const sentIds = new Set(sent.map((c) => c.id));
		const replies = block.comments.filter((c) => c.agent && c.replyTo && sentIds.has(c.replyTo));
		this.busy.set(block.id, "refine");
		try {
			const made = await this.#refineMessage(block, { comments: [...sent, ...replies], overall, attachments: input.attachments });
			if (!made || !this.#markSent(block, sent)) return false;
			return await this.#ask(block, made.text, [block.id], { ...this.#attached(block, [...sent, ...replies], made.files), ...input.run });
		} finally {
			this.busy.delete(block.id);
		}
	}

	/** A comment on one screen of the current round from its page: on the whole screen, at a pin (`x`, `y`, 0–1), or a reply. Returns its id. */
	addComment(blockId: string, input: { screen: string; text: string; x?: number; y?: number; w?: number; h?: number; quote?: string; replyTo?: string; attachments?: CommentAttachment[] }): string | null {
		const text = input.text.trim();
		const attachments = (input.attachments ?? []).slice(0, MAX_COMMENT_ATTACHMENTS);
		if (!text && !attachments.length) return null;
		if (this.canvas.readOnly) return (this.canvas.refused(), null);
		const user = this.canvas.host.user;
		const clamp = (n: number) => Math.min(1, Math.max(0, n));
		const added: PrototypeComment = {
			id: newId("cmt"),
			screen: input.screen,
			text: text.slice(0, 4000),
			author: user.name.slice(0, 120),
			authorId: user.id,
			at: new Date().toISOString(),
			...(attachments.length ? { attachments } : {}),
			...(input.replyTo ? { replyTo: input.replyTo } : input.x !== undefined && input.y !== undefined ? { x: clamp(input.x), y: clamp(input.y), ...(input.w && input.h ? { w: clamp(input.w), h: clamp(input.h) } : {}) } : {}),
			...(input.quote?.trim() && !input.replyTo ? { quote: input.quote.trim().slice(0, 1000) } : {}),
		};
		return this.#comments(blockId, (comments) => [...comments, added], input.replyTo ? "reply" : "comment") ? added.id : null;
	}

	/**
	 * "Create spec": a project that writes its spec from the prototype (the new-project dialog, spec flow). The spec lives
	 * in that project, not on the board; the prototype's pages are copied in and its open comments are in its instructions.
	 */
	createSpec(block: PrototypeBlock): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		this.close();
		this.canvas.host.createSpec([block], "spec");
	}

	/** "Start work": a project with the prototype as context. Its pages are copied in, and its open comments are the first instructions. */
	startWork(block: PrototypeBlock): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		this.close();
		this.canvas.host.createSpec([block], "direct");
	}

	openLog(block: PrototypeBlock): void {
		this.canvas.blockChats.openLog(block);
	}

	/** The folder of a round, in Files. */
	openFolder(block: PrototypeBlock, round = block.round): void {
		const href = block.dir && round > 0 ? this.canvas.host.fileHref?.(roundDir(block.dir, round), true) : undefined;
		if (href) void goto(href);
	}

	/** "Kept" / "Not kept" on a screen of the current round: a screen not kept is left out of the next round, a doc's embed and a spec. */
	setKept(blockId: string, screenId: string, kept: boolean): void {
		this.canvas.editLibrary((doc, origin) => {
			const block = getBlock(doc, blockId);
			if (block?.type !== "prototype") return;
			const screens = block.screens.map((screen) => (screen.id === screenId ? { ...screen, kept: kept ? undefined : false } : screen));
			updateBlock(doc, blockId, { screens } as Partial<Block>, origin);
		}, kept ? "keep screen" : "don't keep screen");
	}

	// ── Screens as chat context ────────────────────────────────────────────

	/** A screen in the gallery was pressed: it is picked as context (the block is selected with it), or let go. */
	toggleScreen(block: PrototypeBlock, screenId: string): void {
		const next = new Set(this.picked.get(block.id) ?? []);
		if (!next.delete(screenId)) next.add(screenId);
		if (next.size) this.picked.set(block.id, next);
		else this.picked.delete(block.id);
		if (!this.canvas.selection.has(block.id)) this.canvas.select([...this.canvas.selection, block.id]);
		else this.canvas.announceSelection();
	}

	/**
	 * The ids a selection was asked for (`CanvasState.select`), with screens picked apart: `<block>#<screen>` ids (a
	 * context chip of a screen that stayed) set that block's screens. Blocks that are no longer selected let theirs go.
	 */
	adopt(ids: Iterable<string>): string[] {
		const split = splitContextIds([...ids]);
		for (const [blockId, screens] of split.screens) this.picked.set(blockId, screens);
		const kept = new Set(split.ids);
		for (const blockId of [...this.picked.keys()]) if (!kept.has(blockId)) this.picked.delete(blockId);
		return split.ids;
	}

	/**
	 * The selection as the chat takes it as context: a prototype with screens picked stands as those screens (one entry
	 * each, `<block>#<screen>`, called by the screen's name), any other block as itself.
	 */
	contextBlocks(blocks: Block[]): Block[] {
		if (this.picked.size === 0) return blocks;
		return blocks.flatMap((block) => {
			const screens = block.type === "prototype" ? this.picked.get(block.id) : undefined;
			if (block.type !== "prototype" || !screens?.size) return [block];
			const shown = block.screens.filter((screen) => screens.has(screen.id));
			return shown.length ? shown.map((screen) => ({ ...block, id: screenContextId(block.id, screen.id), title: `${screen.name} (${this.titleOf(block)})` })) : [block];
		});
	}
}
