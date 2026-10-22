/**
 * A prototype's page (`…/prototypes/<block>`): its rounds, the grid of screens with what each round did to
 * them, Kept / Not kept, the comments of a screen (numbered, with replies, and pins on its picture when it is shown
 * large with `?screen=`), where it is used, and Refine from the composer. Built on the library's parts (`LibraryParts`):
 * the prototype is a block of the document that keeps the docs, so everything here is live for everyone there.
 */
import { goto } from "$app/navigation";
import { type Block, type BlockOf, type CommentAttachment, commentState, MAX_COMMENT_ATTACHMENTS, isKept, NO_CHANGES, type PrototypeChanges, type PrototypeComment, type PrototypeScreen, refinable, specLinks } from "@yard/shared/canvas";
import { refsOfDrop, type CommentAttachmentChip, type CommentItem, type ComposerAttachFind, type IconName, type PrototypeCard, type PrototypeProgressState, type PrototypeStage, type PrototypeUsedIn, type ScreenPin, type ScreenThumb, type WorkRef } from "@yard/shared/ui";
import { attachables } from "#lib/chat/attachables.ts";
import { uploadFile } from "#lib/uploads.ts";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { DocChatsState } from "#lib/library/doc-chats.svelte.ts";
import type { LibraryState } from "#lib/library/library.svelte.ts";
import type { LibraryParts } from "#lib/library/screen.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import { prototypeStage } from "./stage.ts";

type PrototypeBlock = BlockOf<"prototype">;

/**
 * Where a prototype's review is open: its own page in the library (the library and its chats column around it), or a
 * dialog over a board or in a project, where there is only the canvas the prototype is a block of.
 */
export interface PrototypeReviewPlace {
	canvas: CanvasState;
	/** The library around the prototype's page; null over a board or in a project. */
	library: LibraryState | null;
	/** The chats column beside the page; null: the prototype's chat opens as its log. */
	chats: DocChatsState | null;
}

export interface PrototypePageNav {
	/** The screen shown large (`?screen=`), or null for the grid. */
	screen: () => string | null;
	/** Shows a screen large, or the grid (null). */
	show: (screenId: string | null) => void;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "Launch, Pricing and 3 images". */
function listed(parts: string[]): string {
	if (parts.length <= 1) return parts[0] ?? "";
	return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** A file, doc or block in the comments field, before the comment is saved: `value` once a file's upload is in. */
interface DraftAttachment extends CommentAttachmentChip {
	value?: CommentAttachment;
}

/** Which field an attachment goes to: the popover's (a pin, a reply) or the one under a screen shown large. */
type AttachTarget = "pin" | "screen";

const ATTACHMENT_ICON: Record<CommentAttachment["kind"], IconName> = { file: "paperclip", doc: "file-text", block: "square-dashed" };

/** "10 min ago", as a comment says it. */
const age = (iso: string): string => relativeTime(iso).replace(/^(\d+)m ago$/, "$1 min ago").replace(/^(\d+)h ago$/, "$1 h ago");

export class PrototypePageState {
	/** The round looked at; null: the newest (the one being made, while one is). */
	round = $state<number | null>(null);
	/** The screen whose comments popover is open. */
	commentsOf = $state<string | null>(null);
	/** The pin open on the screen shown large (a comment id). */
	pin = $state<string | null>(null);
	/** A pin being placed: where it goes, before its comment is saved. */
	newPin = $state.raw<{ x: number; y: number } | null>(null);
	/** The text in the comments field. */
	draft = $state("");
	/** The text in the field under a screen shown large: a comment on the whole screen. */
	screenDraft = $state("");
	/** The comment "Reply" was pressed on. */
	replyTo = $state<string | null>(null);
	/** What the comments field attaches to the comment it saves. */
	attached = $state.raw<DraftAttachment[]>([]);
	/** What the field under a screen shown large attaches to its comment on the whole screen. */
	screenAttached = $state.raw<DraftAttachment[]>([]);
	#attachSeq = 0;

	readonly place: PrototypeReviewPlace;

	constructor(
		parts: LibraryParts | PrototypeReviewPlace,
		readonly session: WorkspaceSession,
		readonly blockId: string,
		readonly nav: PrototypePageNav,
	) {
		this.place = "page" in parts ? { canvas: parts.library.canvas, library: parts.library, chats: parts.chats } : parts;
	}

	/** The library around the page; null in a dialog over a board or in a project. */
	get library(): LibraryState | null {
		return this.place.library;
	}

	get canvas(): CanvasState {
		return this.place.canvas;
	}

	/** Its own page in the library, rather than a dialog over a board or in a project. */
	get onPage(): boolean {
		return !!this.place.library;
	}

	/** The sheet the prototype's blocks are on, and what it is called. */
	get #sheet(): { id: string | null; name: string } {
		const library = this.library;
		if (library) return { id: library.host.homeId(), name: library.host.homeName() };
		const id = this.canvas.blockChats.sheetId;
		return { id, name: (id ? this.session.sheets?.byId(id)?.name : undefined) ?? "This board" };
	}

	get block(): PrototypeBlock | null {
		const block = this.canvas.byId.get(this.blockId);
		return block?.type === "prototype" ? block : null;
	}

	/** The document is not in yet, so whether the prototype is there is not known. */
	get loading(): boolean {
		return !this.block && this.canvas.sync !== "synced" && !this.canvas.showingSnapshot;
	}

	get canEdit(): boolean {
		return !this.canvas.readOnly;
	}

	get title(): string {
		const block = this.block;
		return block ? this.canvas.prototypes.titleOf(block) : "Prototype";
	}

	// ── Rounds ────────────────────────────────────────────────────────────

	/** The round being made after a refine: the agent works on it, or comments were sent for it (and it did not stop). */
	get making(): number | null {
		const block = this.block;
		if (!block || block.round < 1) return null;
		if (this.canvas.prototypes.working(block)) return block.round + 1;
		const chat = this.canvas.blockChats.of(block.id);
		if (chat?.status === "error") return null;
		return block.comments.some((c) => commentState(c) === "sent" && c.sentForRound === block.round + 1) ? block.round + 1 : null;
	}

	get rounds(): number[] {
		const block = this.block;
		if (!block || block.round < 1) return [];
		const all = new Set([...block.rounds.map((entry) => entry.round), block.round]);
		const making = this.making;
		if (making) all.add(making);
		return [...all].sort((a, b) => a - b);
	}

	/**
	 * How the round being made stands: its agent at work, waiting for answers, or stopped with an error. Null when no
	 * round is being made. The first round shows "waiting" until its agent says a word.
	 */
	get progress(): PrototypeProgressState | null {
		const block = this.block;
		if (!block) return null;
		const prototypes = this.canvas.prototypes;
		const next = block.round < 1 ? 1 : block.round + 1;
		const working = prototypes.working(block);
		if (working) return { kind: "working", round: next, caption: working.caption };
		const asking = prototypes.asking(block);
		if (asking) return { kind: "asking", round: next, questions: asking.questions };
		const error = prototypes.stopped(block);
		if (error) return { kind: "stopped", round: next, error };
		if (block.round < 1) return { kind: "waiting", round: 1 };
		return this.making ? { kind: "working", round: this.making, caption: null } : null;
	}

	/** "Answer" and "Open its log": the prototype's own chat, beside the page, where the question form is. */
	showChat(): void {
		const chatId = this.canvas.blockChats.of(this.blockId)?.chatId ?? null;
		const chats = this.place.chats;
		if (chats) chats.show({ kind: "block", id: this.blockId, chatId });
		else if (this.block) this.canvas.prototypes.openLog(this.block);
	}

	/** The round on screen. */
	get shown(): number {
		const block = this.block;
		if (!block) return 0;
		const rounds = this.rounds;
		if (this.round !== null && rounds.includes(this.round)) return this.round;
		return this.making ?? block.round;
	}

	showRound(round: number): void {
		const block = this.block;
		this.round = block && round === (this.making ?? block.round) ? null : round;
		this.closePopovers();
	}

	/** The screens of a round. The one being made is the kept screens of the newest round, reworked or carried over. */
	screensOf(round: number): PrototypeScreen[] {
		const block = this.block;
		if (!block) return [];
		if (round === this.making) return block.screens.filter(isKept);
		if (round === block.round) return block.screens;
		return block.rounds.find((entry) => entry.round === round)?.screens ?? [];
	}

	/** The change log of the round shown: what was changed and why, and what was left untouched. Empty for a round without one. */
	get changes(): PrototypeChanges {
		const block = this.block;
		if (!block) return NO_CHANGES;
		const round = this.shown === this.making ? block.round : this.shown;
		if (round === block.round) return block.changes ?? NO_CHANGES;
		return block.rounds.find((entry) => entry.round === round)?.changes ?? NO_CHANGES;
	}

	/** The round whose pictures and comments a screen shown large has: the one being made has no pictures yet. */
	get pictureRound(): number {
		const block = this.block;
		return block && this.shown === this.making ? block.round : this.shown;
	}

	/** The comments of the round that are not replies, oldest first: open ones on the newest round, the ones a later round was made from on an earlier one. */
	threads(screenId: string, round = this.pictureRound): PrototypeComment[] {
		const block = this.block;
		if (!block) return [];
		const of = (c: PrototypeComment) => c.screen === screenId && !c.replyTo && !c.agent;
		if (round === block.round) return block.comments.filter((c) => of(c) && commentState(c) !== "used");
		return block.comments.filter((c) => of(c) && c.usedInRound === round + 1);
	}

	#replies(commentId: string): PrototypeComment[] {
		return this.block?.comments.filter((c) => c.replyTo === commentId) ?? [];
	}

	/** A comment as the page lists it, numbered as its pin, with its replies under it. */
	#item(c: PrototypeComment, n?: number): CommentItem {
		return {
			id: c.id,
			pin: n,
			author: c.author,
			when: age(c.at),
			text: c.text,
			agent: c.agent,
			state: commentState(c),
			attachments: this.#shown(c.attachments),
			replies: n === undefined ? [] : this.#replies(c.id).map((r) => this.#item(r)),
		};
	}

	commentItems(screenId: string, only?: string): CommentItem[] {
		return this.threads(screenId)
			.map((c, i) => ({ c, n: i + 1 }))
			.filter(({ c }) => !only || c.id === only)
			.map(({ c, n }) => this.#item(c, n));
	}

	#label(a: CommentAttachment): string {
		if (a.kind === "file") return a.name || a.path.split("/").pop() || a.path;
		if (a.kind === "doc") return a.name || this.library?.docs.find((d) => d.id === a.id)?.title || "Doc";
		const block = this.canvas.byId.get(a.id);
		return a.name || (block ? this.canvas.titleOf(block) : "") || "Block";
	}

	/** A comment's attachments as its chips: a file opens from Files, a doc on its page. */
	#shown(list: readonly CommentAttachment[] | undefined): CommentAttachmentChip[] {
		if (!list?.length) return [];
		return list.map((a, i) => ({
			id: `${i}:${a.kind}:${a.kind === "file" ? a.path : a.id}`,
			label: this.#label(a),
			icon: a.kind === "block" && a.blockType === "prototype" ? "monitor" : ATTACHMENT_ICON[a.kind],
			href: a.kind === "file" ? this.session.fileUrl(a.path) : a.kind === "doc" ? this.library?.host.href({ doc: a.id }) : undefined,
		}));
	}

	pins(screenId: string): ScreenPin[] {
		return this.threads(screenId).flatMap((c, i) => (c.x !== undefined && c.y !== undefined ? [{ id: c.id, n: i + 1, x: c.x, y: c.y }] : []));
	}

	/** What a round did to a screen, compared with the round before it. */
	#badge(block: PrototypeBlock, screen: PrototypeScreen, round: number): PrototypeCard["badge"] {
		const before = round - 1 === block.round ? block.screens : block.rounds.find((entry) => entry.round === round - 1)?.screens;
		if (!before) return null;
		if (block.comments.some((c) => c.screen === screen.id && c.usedInRound === round)) return "Reworked";
		return before.some((s) => s.id === screen.id) ? "Carried over" : "New";
	}

	get cards(): PrototypeCard[] {
		const block = this.block;
		if (!block) return [];
		const round = this.shown;
		const making = round === this.making;
		return this.screensOf(round).map((screen) => {
			const sent = making ? block.comments.filter((c) => c.screen === screen.id && c.sentForRound === round && !c.replyTo && !c.agent).length : 0;
			return {
				id: screen.id,
				name: screen.name,
				src: this.session.fileUrl(screen.image),
				badge: making ? (sent ? null : "Carried over") : this.#badge(block, screen, round),
				reworking: sent ? sent : null,
				comments: making ? 0 : this.threads(screen.id, round).length,
				kept: isKept(screen),
			};
		});
	}

	/** Kept can be changed on the newest round's screens (and on what the round being made carries over). */
	get canKeep(): boolean {
		const block = this.block;
		return this.canEdit && !!block && (this.shown === block.round || this.shown === this.making);
	}

	/** Comments are written on the newest round. */
	get canComment(): boolean {
		const block = this.block;
		return this.canEdit && !!block && this.pictureRound === block.round;
	}

	setKept(screenId: string, kept: boolean): void {
		if (!this.canKeep) return;
		this.canvas.prototypes.setKept(this.blockId, screenId, kept);
	}

	// ── The head ──────────────────────────────────────────────────────────

	/** "Launch and 3 images": the blocks it was made from by name, the rest counted. */
	get madeFrom(): string {
		const block = this.block;
		if (!block) return "";
		const ids = new Set([...block.sources.filter((s) => s.startsWith("block:")).map((s) => s.slice(6)), ...specLinks(this.canvas.connectors, block.id)]);
		const blocks = [...ids].flatMap((id) => this.canvas.byId.get(id) ?? []).filter((b) => b.type !== "spec" && b.type !== "container" && b.type !== "prototype");
		const images = blocks.filter((b) => b.type === "image").length + block.sources.filter((s) => /\.(png|jpe?g|webp|gif|svg)$/i.test(s)).length;
		const named = blocks.filter((b) => b.type !== "image").map((b) => this.canvas.titleOf(b));
		const pages = block.sources.filter((s) => /^https?:/i.test(s)).length;
		const files = block.sources.filter((s) => !s.startsWith("block:") && !/^https?:/i.test(s) && !/\.(png|jpe?g|webp|gif|svg)$/i.test(s)).length;
		const parts = [...named.slice(0, 2), ...(named.length > 2 ? [plural(named.length - 2, "more block")] : []), ...(images ? [plural(images, "image")] : []), ...(pages ? [plural(pages, "page")] : []), ...(files ? [plural(files, "file")] : [])];
		return listed(parts);
	}

	get subtitle(): string {
		const block = this.block;
		if (!block) return "Prototype";
		const from = this.madeFrom;
		const tail = from ? ` · made from ${from}` : "";
		const progress = this.progress;
		if (block.round < 1) return `Prototype · ${progress?.kind === "asking" ? "waiting for your answers before the first round" : progress?.kind === "stopped" ? "the first round was not made" : "the first round is being made"}${tail}`;
		const making = this.making;
		if (making && this.shown === making) return `Prototype · round ${making} in the making${tail}`;
		if (this.shown !== block.round) return `Prototype · round ${this.shown} · ${plural(this.screensOf(this.shown).length, "screen")}${tail}`;
		const kept = block.screens.filter(isKept).length;
		return `Prototype · ${kept} of ${plural(block.screens.length, "screen")} kept${tail}`;
	}

	/** The comments the next Refine sends: open ones on kept screens. */
	get refineCount(): number {
		const block = this.block;
		if (!block) return 0;
		const kept = new Set(block.screens.filter(isKept).map((s) => s.id));
		return refinable(block.comments, !!this.making).filter((c) => kept.has(c.screen) && !c.agent && !c.replyTo).length;
	}

	/** The composer's chip: "Round 24 · 4 comments". */
	get roundChip(): string | undefined {
		const block = this.block;
		if (!block || block.round < 1) return undefined;
		return `Round ${block.round} · ${plural(this.refineCount, "comment")}`;
	}

	/** On a phone: "4 of 6 kept · 4 comments". */
	get short(): string {
		const block = this.block;
		if (!block) return "";
		if (this.making && this.shown === this.making) return `round ${this.making} in the making`;
		return `${block.screens.filter(isKept).length} of ${block.screens.length} kept · ${plural(this.refineCount, "comment")}`;
	}

	get usedIn(): PrototypeUsedIn[] {
		const block = this.block;
		if (!block) return [];
		const docs = (this.library?.placedIn(block.id) ?? []).map((doc) => ({ id: `doc:${doc.id}`, kind: "doc" as const, label: doc.title || "Untitled" }));
		const linked = specLinks(this.canvas.connectors, block.id).flatMap((id) => this.canvas.byId.get(id) ?? []);
		const specs = linked.filter((b): b is BlockOf<"spec"> => b.type === "spec");
		const projectIds = new Set([...specs.flatMap((s) => (s.containerId ? [s.containerId] : [])), ...linked.flatMap((b) => (b.type === "container" ? [b.containerId] : []))]);
		const projects = [...projectIds].flatMap((id) => this.session.containers.find((c) => c.id === id) ?? []);
		return [...docs, ...specs.map((s) => ({ id: `spec:${s.id}`, kind: "spec" as const, label: this.canvas.titleOf(s as Block) || "Spec" })), ...projects.map((p) => ({ id: `project:${p.slug}`, kind: "project" as const, label: p.title || "Project" }))];
	}

	/**
	 * Where it stands ("In review", "Making round 4", "Spec written", "In a project", "Done"): the projects that link it,
	 * or were made from a spec or project block linked to it, decide first.
	 */
	get stage(): PrototypeStage | null {
		const block = this.block;
		if (!block) return null;
		const linked = specLinks(this.canvas.connectors, block.id).flatMap((id) => this.canvas.byId.get(id) ?? []);
		const specs = linked.filter((b): b is BlockOf<"spec"> => b.type === "spec");
		const ids = new Set([...specs.flatMap((s) => (s.containerId ? [s.containerId] : [])), ...linked.flatMap((b) => (b.type === "container" ? [b.containerId] : []))]);
		const projects = this.canvas.projects.filter((p) => ids.has(p.id) || p.links.includes(block.id));
		const made = new Set(projects.map((p) => p.id));
		const progress = this.progress;
		return prototypeStage({ round: block.round, making: this.making, asking: progress?.kind === "asking" ? progress.questions.length : null, stopped: progress?.kind === "stopped", comments: this.refineCount, specs: specs.filter((s) => !s.containerId || !made.has(s.containerId)).length, projects });
	}

	openUsed(id: string): void {
		const at = id.indexOf(":");
		const kind = id.slice(0, at);
		const target = id.slice(at + 1);
		const library = this.library;
		if (kind === "doc" && library) void goto(library.host.href({ doc: target }));
		else if (kind === "spec") {
			if (library) library.openFile(target);
			else this.canvas.specs.open(target);
		}
		else if (kind === "project") void goto(`/${this.session.orgSlug}/w/${this.session.workspace!.slug}/c/${target}`);
	}

	/** The doc "Insert into a doc" places it in: the last open doc. */
	get insertDoc(): { id: string; title: string } | null {
		const library = this.library;
		const doc = library ? (library.current ?? library.docs[0]) : undefined;
		return doc ? { id: doc.id, title: doc.title || "Untitled" } : null;
	}

	insert(): void {
		const doc = this.insertDoc;
		if (!doc) return this.session.toast("This library has no doc to put it in yet.");
		const library = this.library;
		if (!library) return;
		if (library.placedIn(this.blockId).some((d) => d.id === doc.id)) return this.session.toast(`It is in ${doc.title} already.`);
		if (library.place([this.blockId], "end", doc.id)) this.session.toast(`Placed ${this.title} at the end of ${doc.title}.`);
	}

	/** "Files": the folder of the round shown, in Files; null where Files cannot be opened. */
	get onfiles(): (() => void) | null {
		const block = this.block;
		if (!block?.dir || block.round < 1 || !this.canvas.host.fileHref) return null;
		return () => this.canvas.prototypes.openFolder(block, this.pictureRound);
	}

	/** A refine is being sent from the review's own button. */
	get refining(): boolean {
		return this.canvas.prototypes.busy.get(this.blockId) === "refine";
	}

	/** "Refine with N comments" in a review over a board or in a project: the next round from the open comments of the kept screens. */
	refineNow(): void {
		void this.refine("", []);
	}

	startWork(): void {
		const block = this.block;
		if (block) this.canvas.prototypes.startWork(block);
	}

	/** "Write spec": a new project that writes its spec from this prototype; the spec is made there, not in the library. */
	writeSpec(): void {
		const block = this.block;
		if (block) this.canvas.prototypes.createSpec(block);
	}

	/**
	 * The composer's Send in Refine mode: the open comments of the kept screens, the overall comment and the sketches
	 * attached go to the prototype's own chat, and round N+1 starts at once (the page shows it in the making).
	 */
	async refine(overall: string, attachments: string[]): Promise<boolean> {
		const block = this.block;
		if (!block) return false;
		if (block.round < 1) {
			this.session.toast("The first round is not in yet. Refine once its screens are here.");
			return false;
		}
		const chats = this.place.chats;
		const ok = await this.canvas.prototypes.refineKept(block, { overall, attachments, run: chats ? { onchat: (chatId) => chats.show({ kind: "block", id: block.id, chatId }) } : undefined });
		if (!ok) return false;
		this.round = null;
		this.closePopovers();
		chats?.show({ kind: "block", id: block.id, chatId: null });
		return true;
	}

	// ── Comments ──────────────────────────────────────────────────────────

	closePopovers(): void {
		this.commentsOf = null;
		this.pin = null;
		this.newPin = null;
		this.replyTo = null;
		this.draft = "";
		this.attached = [];
	}

	// ── Attachments of the comment being written ──────────────────────────

	/** The paperclip's search: the docs of the library and the blocks of its document. */
	get attachFind(): ComposerAttachFind {
		return this.#find("pin");
	}

	/** The same search for the field under a screen shown large. */
	get screenAttachFind(): ComposerAttachFind {
		return this.#find("screen");
	}

	#find(to: AttachTarget): ComposerAttachFind {
		const sheet = this.#sheet;
		const found = attachables({ kind: "workspace", id: null }, {
			docs: this.library?.docs ?? [],
			blocks: { entries: this.canvas.blocks.filter((b) => b.id !== this.blockId).map((block) => ({ block, title: this.canvas.titleOf(block) })), sheetId: sheet.id, sheetName: sheet.name },
			canvases: [],
			goals: [],
			projects: [],
		});
		return { place: "In this workspace", items: found.items, onpick: (id) => this.attachRefs([found.refOf(id)].filter((ref): ref is WorkRef => !!ref), to) };
	}

	#list(to: AttachTarget): DraftAttachment[] {
		return to === "screen" ? this.screenAttached : this.attached;
	}

	#set(to: AttachTarget, list: DraftAttachment[]): void {
		if (to === "screen") this.screenAttached = list;
		else this.attached = list;
	}

	#room(more: number, to: AttachTarget): boolean {
		if (this.#list(to).length + more <= MAX_COMMENT_ATTACHMENTS) return true;
		this.session.toast(`A comment takes at most ${MAX_COMMENT_ATTACHMENTS} attachments.`);
		return false;
	}

	#add(value: CommentAttachment, label: string, to: AttachTarget): void {
		const key = (a: CommentAttachment) => `${a.kind}:${a.kind === "file" ? a.path : a.id}`;
		if (this.#list(to).some((item) => item.value && key(item.value) === key(value))) return;
		if (!this.#room(1, to)) return;
		this.#set(to, [...this.#list(to), { id: `att${++this.#attachSeq}`, label, icon: value.kind === "block" && value.blockType === "prototype" ? "monitor" : ATTACHMENT_ICON[value.kind], value }]);
	}

	/** Files picked, pasted or dropped: uploaded into the workspace's attachments, then saved with the comment. */
	attachFiles(files: File[], to: AttachTarget = "pin"): void {
		const ws = this.session.workspace?.id;
		if (!ws || !this.canComment || !this.#room(files.length, to)) return;
		for (const file of files) {
			const id = `att${++this.#attachSeq}`;
			const name = (file.name || "file").slice(0, 200);
			this.#set(to, [...this.#list(to), { id, label: name, icon: "paperclip", progress: 0 }]);
			const set = (patch: Partial<DraftAttachment>) => this.#set(to, this.#list(to).map((item) => (item.id === id ? { ...item, ...patch } : item)));
			uploadFile(ws, file, { purpose: "attachments", onProgress: (progress) => set({ progress: Math.min(progress, 0.99) }) }).then(
				(result) => set({ progress: undefined, value: { kind: "file", path: result.path, name } }),
				(err) => set({ progress: undefined, error: `Upload stopped${(err as Error)?.message ? `: ${(err as Error).message}` : ""}` }),
			);
		}
	}

	/** Rows dragged from the sidebar or Files, or picked in the paperclip's search: files, docs and blocks attach. */
	attachRefs(refs: WorkRef[], to: AttachTarget = "pin"): void {
		if (!this.canComment) return;
		let refused = 0;
		for (const ref of refs) {
			if (ref.kind === "doc") this.#add({ kind: "doc", id: ref.id, name: ref.label.slice(0, 200) }, ref.label || "Doc", to);
			else if ((ref.kind === "block" || ref.kind === "prototype") && ref.id !== this.blockId) this.#add({ kind: "block", id: ref.id, sheetId: ref.sheetId ?? this.#sheet.id, blockType: ref.kind === "prototype" ? "prototype" : ref.blockType, name: ref.label.slice(0, 200) }, ref.label || "Block", to);
			else if (ref.kind === "file" && ref.path && !ref.repoId) this.#add({ kind: "file", path: ref.path, name: ref.label.slice(0, 200) }, ref.label || ref.path, to);
			else refused += 1;
		}
		if (refused) this.session.toast("Only files, docs and blocks can be attached to a comment.");
	}

	attachDrop(data: DataTransfer, to: AttachTarget = "pin"): void {
		this.attachRefs(refsOfDrop(data), to);
	}

	unattach(id: string, to: AttachTarget = "pin"): void {
		this.#set(to, this.#list(to).filter((item) => item.id !== id));
	}

	/** The attachments to save, once every upload is in; null while one is still on its way or failed. */
	#ready(to: AttachTarget = "pin"): CommentAttachment[] | null {
		const list = this.#list(to);
		if (list.some((item) => !item.value)) return null;
		return list.flatMap((item) => (item.value ? [item.value] : []));
	}

	/** The comment count of a screen was pressed: its comments, or closed again. */
	toggleComments(screenId: string): void {
		const open = this.commentsOf === screenId;
		this.closePopovers();
		if (!open) this.commentsOf = screenId;
	}

	openPin(commentId: string): void {
		const open = this.pin === commentId;
		this.closePopovers();
		if (!open) {
			this.pin = commentId;
			this.replyTo = commentId;
		}
	}

	/** The picture was clicked: a new pin there, with its comment field. */
	placePin(x: number, y: number): void {
		if (!this.canComment) return;
		this.closePopovers();
		this.newPin = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
	}

	reply(commentId: string | null): void {
		this.replyTo = commentId;
	}

	/** Saves the field: the new pin's comment, a reply to the comment answered, or a comment on the whole screen. */
	submit(screenId: string): void {
		const text = this.draft.trim();
		const attachments = this.#ready();
		if (!attachments || (!text && !attachments.length) || !this.canComment) return;
		const prototypes = this.canvas.prototypes;
		const pin = this.newPin;
		if (pin) {
			const id = prototypes.addComment(this.blockId, { screen: screenId, text, x: pin.x, y: pin.y, attachments });
			if (!id) return;
			this.newPin = null;
			this.pin = id;
			this.replyTo = id;
			this.draft = "";
			this.attached = [];
			return;
		}
		const replyTo = this.replyTo ?? undefined;
		if (prototypes.addComment(this.blockId, { screen: screenId, text, replyTo, attachments })) {
			this.draft = "";
			this.attached = [];
			if (!this.pin) this.replyTo = null;
		}
	}

	/** Saves the field under the screen shown large: a comment on the whole screen, without a pin. */
	commentOnScreen(screenId: string): void {
		const text = this.screenDraft.trim();
		const attachments = this.#ready("screen");
		if (!attachments || (!text && !attachments.length) || !this.canComment) return;
		if (this.canvas.prototypes.addComment(this.blockId, { screen: screenId, text, attachments })) {
			this.screenDraft = "";
			this.screenAttached = [];
		}
	}

	/** Who the field answers, for "Reply to Henrik". */
	get replyingTo(): { id: string; author: string } | null {
		const id = this.replyTo;
		const comment = id ? this.block?.comments.find((c) => c.id === id) : undefined;
		return comment ? { id: comment.id, author: comment.agent ? "Agent" : comment.author || "Someone" } : null;
	}

	// ── One screen large ──────────────────────────────────────────────────

	get screenId(): string | null {
		const id = this.nav.screen();
		return id && this.screensOf(this.pictureRound).some((s) => s.id === id) ? id : null;
	}

	get screen(): PrototypeScreen | null {
		const id = this.screenId;
		return id ? (this.screensOf(this.pictureRound).find((s) => s.id === id) ?? null) : null;
	}

	get thumbs(): ScreenThumb[] {
		return this.screensOf(this.pictureRound).map((s) => ({ id: s.id, name: s.name, src: this.session.fileUrl(s.image), kept: isKept(s) }));
	}

	openScreen(screenId: string | null): void {
		this.closePopovers();
		// A comment written for one screen does not follow to the next.
		this.screenDraft = "";
		this.screenAttached = [];
		this.nav.show(screenId);
	}

	/** The pin open, or the new one: where its popover goes. */
	get openPinView(): ScreenPin | null {
		const screen = this.screenId;
		if (!screen) return null;
		if (this.newPin) return { id: "new", n: this.threads(screen).length + 1, ...this.newPin };
		return this.pin ? (this.pins(screen).find((p) => p.id === this.pin) ?? null) : null;
	}

	/** The static page of a screen, from Files. */
	pageHref(screen: PrototypeScreen): string | undefined {
		return screen.page ? this.session.fileUrl(screen.page) : undefined;
	}
}
