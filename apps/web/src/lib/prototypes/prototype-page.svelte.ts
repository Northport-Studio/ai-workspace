/**
 * A prototype's page (`…/prototypes/<block>`): its rounds, the grid of screens with what each round did to
 * them, Kept / Not kept, the comments of a screen (numbered, with replies, and pins on its picture when it is shown
 * large with `?screen=`), where it is used, and Refine from the composer. Built on the canvas the prototype is a
 * block of, so everything here is live for everyone there.
 */
import { goto } from "$app/navigation";
import { type Block, type BlockOf, type CommentAttachment, commentState, isKept, NO_CHANGES, PROTOTYPE_COMMENT_MAX, type PrototypeChanges, type PrototypeComment, type PrototypeScreen, refinable, ROUND_COMMENTS, specLinks } from "@yard/shared/canvas";
import { type CommentAttachmentChip, type CommentItem, type ComposerAttachFind, type PrototypeCard, type PrototypeProgressState, type PrototypeStage, type PrototypeUsedIn, type ProjectContextChip, type ScreenPin, type ScreenThumb, type WorkRef } from "@yard/shared/ui";
import { attachmentChips, attachmentName, CommentAttachments, type DraftAttachment } from "#lib/comments/comment-attachments.svelte.ts";
import { attachables } from "#lib/chat/attachables.ts";
import { pasteTextRule } from "#lib/chat/paste-text.ts";
import { plural, type PasteTextRule } from "@yard/shared";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { blockContextChip } from "#lib/library/block-chip.ts";
import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import type { CanvasProject } from "#lib/canvas/host.ts";
import { contextEntityOf } from "@yard/shared/contract";
import { entityOfFlat } from "@yard/shared/entity";
import type { DocChoice, DocInsert } from "./doc-insert.svelte.ts";
import { wordsOfPage } from "./page-words.ts";
import { prototypeProjects } from "./projects.ts";
import { prototypeStage } from "./stage.ts";

type PrototypeBlock = BlockOf<"prototype">;

export interface PrototypePageNav {
	/** The screen shown large (`?screen=`), or null for the grid. */
	screen: () => string | null;
	/** Shows a screen large, or the grid (null). */
	show: (screenId: string | null) => void;
}

/** "Launch, Pricing and 3 images". */
function listed(parts: string[]): string {
	if (parts.length <= 1) return parts[0] ?? "";
	return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** Which field an attachment goes to: the popover's (a pin, a reply) or the one under a screen shown large. */
type AttachTarget = "pin" | "screen";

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
	newPin = $state.raw<{ x: number; y: number; w?: number; h?: number } | null>(null);
	/** Words of the screen a comment being written is about. */
	quote = $state<string | null>(null);
	/** The words of the page of the screen on show. */
	words = $state.raw<string[]>([]);
	/** The text in the comments field. */
	draft = $state("");
	/** The text in the field under a screen shown large: a comment on the whole screen. */
	screenDraft = $state("");
	/** The comment "Reply" was pressed on. */
	replyTo = $state<string | null>(null);
	/** The viewer's own comment or reply being edited, with its text as it is being changed. */
	editing = $state.raw<{ id: string; text: string } | null>(null);
	/** What the comments field attaches to the comment it saves. */
	readonly #pinFiles = new CommentAttachments({ workspaceId: () => this.session.project?.id, toast: (text) => this.session.toast(text), self: () => this.blockId, sheetId: () => this.#sheet.id });
	/** What the field under a screen shown large attaches to its comment on the whole screen. */
	readonly #screenFiles = new CommentAttachments({ workspaceId: () => this.session.project?.id, toast: (text) => this.session.toast(text), self: () => this.blockId, sheetId: () => this.#sheet.id });

	get attached(): DraftAttachment[] {
		return this.#pinFiles.items;
	}

	get screenAttached(): DraftAttachment[] {
		return this.#screenFiles.items;
	}

	constructor(
		readonly canvas: CanvasState,
		readonly session: ProjectContext,
		readonly blockId: string,
		readonly nav: PrototypePageNav,
		/** "Insert into a doc"; null where a doc's embed could not show the prototype (another sheet, a run's canvas). */
		readonly docInsert: DocInsert | null = null,
	) {}

	/** The sheet the prototype's blocks are on, and what it is called. */
	get #sheet(): { id: string | null; name: string } {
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
		if (this.block) this.canvas.prototypes.openLog(this.block);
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

	/** The viewer wrote it and it is still open: Edit and Delete. */
	#mine(c: PrototypeComment): boolean {
		return this.canComment && !c.agent && !!c.authorId && c.authorId === this.canvas.host.user.id && commentState(c) === "open";
	}

	/** A comment as the page lists it, numbered as its pin, with its replies under it. */
	#item(c: PrototypeComment, n?: number): CommentItem {
		return {
			id: c.id,
			pin: n,
			author: c.author,
			when: age(c.at),
			text: c.quote ? `“${c.quote}” ${c.text}` : c.text,
			agent: c.agent,
			state: commentState(c),
			editable: this.#mine(c),
			removable: this.#mine(c),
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
		if (a.kind === "file") return attachmentName(a, a.path);
		if (a.kind === "doc") return a.name || "Doc";
		const block = this.canvas.byId.get(a.id);
		return a.name || (block ? this.canvas.titleOf(block) : "") || "Block";
	}

	/** A comment's attachments as its chips: a file opens from Files, a doc on its page. */
	#shown(list: readonly CommentAttachment[] | undefined): CommentAttachmentChip[] {
		return attachmentChips(list, (a) => this.#label(a), (a) => (a.kind === "file" ? this.canvas.host.fileUrl(a.path) : undefined));
	}

	pins(screenId: string): ScreenPin[] {
		return this.threads(screenId).flatMap((c, i) => (c.x !== undefined && c.y !== undefined ? [{ id: c.id, n: i + 1, x: c.x, y: c.y, ...(c.w && c.h ? { w: c.w, h: c.h } : {}) }] : []));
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
				src: this.canvas.host.fileUrl(screen.image),
				badge: making ? (sent ? null : "Carried over") : this.#badge(block, screen, round),
				capture: !!screen.capture,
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

	/**
	 * The Context row under the head, as on a doc: what its rounds were made from (the manifest's sources: blocks,
	 * repository files, addresses) and the blocks linked to it. Read-only: the agent writes the sources with each round,
	 * and a prototype keeps no context list a person edits (that needs a field for it).
	 */
	/** A phone: the chips are open under "Context, N items". */
	contextOpen = $state(false);

	get contextChips(): ProjectContextChip[] {
		const block = this.block;
		if (!block) return [];
		const sheetId = this.#sheet.id;
		const ids = [...new Set([...block.sources.filter((s) => s.startsWith("block:")).map((s) => s.slice(6)), ...specLinks(this.canvas.connectors, block.id)])];
		const blocks = ids.flatMap((id) => this.canvas.byId.get(id) ?? []).filter((b) => b.id !== block.id && b.type !== "container");
		const chips = blocks.map((b) => blockContextChip(b, this.canvas.titleOf(b), sheetId, false));
		for (const source of block.sources) {
			if (source.startsWith("block:")) continue;
			if (/^https?:/i.test(source)) {
				let label = source;
				try {
					const url = new URL(source);
					label = `${url.host}${url.pathname === "/" ? "" : url.pathname}`;
				} catch {
					// Not an address after all: its text is its name.
				}
				chips.push({ id: source, label, kind: "page", icon: "link", href: source });
				continue;
			}
			const repo = /^repos\/([^/]+)\//.exec(source)?.[1];
			const image = /\.(png|jpe?g|webp|gif|svg)$/i.test(source);
			chips.push({ id: source, label: source.split("/").pop() || source, kind: repo ?? (image ? "upload" : "file"), icon: repo ? "code" : image ? "image" : "file", href: repo ? undefined : this.canvas.host.fileUrl(source) });
		}
		return chips;
	}

	/** A chip of the Context row: a block opens on the canvas (a file or a page opens by its link). */
	openContext(id: string): void {
		if (this.canvas.byId.has(id)) this.canvas.activate(id);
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

	/** The comments the next Refine sends: open ones on kept screens and on the whole round. */
	get refineCount(): number {
		const block = this.block;
		if (!block) return 0;
		const kept = new Set([...block.screens.filter(isKept).map((s) => s.id), ROUND_COMMENTS]);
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

	/** The projects it is in, open first, then done (`prototypeProjects`): the strip over its header, the breadcrumb, where it stands. */
	get projects(): CanvasProject[] {
		return this.block ? prototypeProjects(this.canvas, this.blockId) : [];
	}

	get usedIn(): PrototypeUsedIn[] {
		const block = this.block;
		if (!block) return [];
		const specs = specLinks(this.canvas.connectors, block.id).flatMap((id) => this.canvas.byId.get(id) ?? []).filter((b): b is BlockOf<"spec"> => b.type === "spec");
		// A project's chip is tinted in its tone (a neutral one, a draft, as info), so it reads apart from a doc.
		const projects = this.projects.map((p) => ({ id: `project:${p.slug}`, kind: "project" as const, label: p.title || "Project", tone: p.tone && p.tone !== "neutral" ? p.tone : ("info" as const) }));
		return [...specs.map((s) => ({ id: `spec:${s.id}`, kind: "spec" as const, label: this.canvas.titleOf(s as Block) || "Spec" })), ...projects];
	}

	/**
	 * Where it stands ("In review", "Making round 4", "Spec written", "In a project", "Done"): the projects that link it,
	 * or were made from a spec or project block linked to it, decide first.
	 */
	get stage(): PrototypeStage | null {
		const block = this.block;
		if (!block) return null;
		const specs = specLinks(this.canvas.connectors, block.id).flatMap((id) => this.canvas.byId.get(id) ?? []).filter((b): b is BlockOf<"spec"> => b.type === "spec");
		const projects = this.projects;
		const made = new Set(projects.map((p) => p.id));
		const progress = this.progress;
		return prototypeStage({ round: block.round, making: this.making, asking: progress?.kind === "asking" ? progress.questions.length : null, stopped: progress?.kind === "stopped", comments: this.refineCount, specs: specs.filter((s) => !s.containerId || !made.has(s.containerId)).length, projects });
	}

	openUsed(id: string): void {
		const at = id.indexOf(":");
		const kind = id.slice(0, at);
		const target = id.slice(at + 1);
		if (kind === "spec") this.canvas.specs.open(target);
		else if (kind === "project") void goto(`/${this.session.orgSlug}/w/${this.session.project!.slug}/c/${target}`);
	}

	/** The open projects it could be linked to: every one of the workspace it is not in yet. */
	get linkable(): { id: string; title: string }[] {
		const ids = new Set(this.projects.map((p) => p.id));
		return this.session.runs.filter((c) => !ids.has(c.id)).map((c) => ({ id: c.id, title: c.title || c.slug }));
	}

	/**
	 * "Link to a project": the prototype goes into the project's context with everything it depends on, as when it
	 * is dropped on the project's row; Undo takes exactly that out again.
	 */
	async linkTo(target: { id: string; title: string }): Promise<void> {
		const { session } = this;
		const state = session.runState;
		const project = session.runs.find((c) => c.id === target.id);
		if (!state || !project) return;
		const label = this.title || "Prototype";
		const entity = entityOfFlat({ kind: "block", blockType: "prototype", id: this.blockId, label, sheetId: this.#sheet.id });
		if (!entity) return void session.toast(`${label} cannot be attached to a project`, "error");
		const before = new Set(project.links ?? []);
		const given = new Set((project.context ?? []).map((entry) => entry.key));
		if (!(await state.linkThings(project.id, [contextEntityOf(entity)]))) return void session.toast("Could not attach to the project", "error");
		await state.refresh(project.id);
		const now = session.runs.find((c) => c.id === project.id);
		const added = (now?.links ?? []).filter((id) => !before.has(id));
		const keys = (now?.context ?? []).map((entry) => entry.key).filter((key) => !given.has(key));
		const undo = async () => {
			for (const id of added) await state.unlink(project.id, id);
			if (keys.length) await state.forget(project.id, keys);
			await state.refresh(project.id);
		};
		session.toast(`${label} added to the context of ${target.title}.`, "default", added.length || keys.length ? { label: "Undo", run: () => void undo() } : undefined);
	}

	/** The doc "Insert into a doc" places it in without asking: the one last opened in the project, when known. */
	get insertDoc(): DocChoice | null {
		return this.docInsert?.last ?? null;
	}

	/** "Insert into a doc": at the end of the last doc opened, else of the one picked (`docInsert.picking`). */
	insert(): void {
		if (this.docInsert) void this.docInsert.start();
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
		const ok = await this.canvas.prototypes.refineKept(block, { overall, attachments });
		if (!ok) return false;
		this.round = null;
		this.closePopovers();
		return true;
	}

	// ── Comments ──────────────────────────────────────────────────────────

	closePopovers(): void {
		this.commentsOf = null;
		this.pin = null;
		this.newPin = null;
		this.quote = null;
		this.replyTo = null;
		this.draft = "";
		this.#pinFiles.clear();
		this.editing = null;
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
		const found = attachables({ kind: "project", id: null }, {
			docs: [],
			blocks: { entries: this.canvas.blocks.filter((b) => b.id !== this.blockId).map((block) => ({ block, title: this.canvas.titleOf(block) })), sheetId: sheet.id, sheetName: sheet.name },
			projects: [],
		});
		return { place: "In this workspace", items: found.items, onpick: (id) => this.attachRefs([found.refOf(id)].filter((ref): ref is WorkRef => !!ref), to) };
	}

	#files(to: AttachTarget): CommentAttachments {
		return to === "screen" ? this.#screenFiles : this.#pinFiles;
	}

	/** Long pasted text goes in as a file: at the person's threshold, or past what a comment may hold. */
	get pasteText(): PasteTextRule {
		return pasteTextRule(PROTOTYPE_COMMENT_MAX);
	}

	/** Files picked, pasted or dropped: uploaded into the workspace's attachments, then saved with the comment. */
	attachFiles(files: File[], to: AttachTarget = "pin"): void {
		if (this.canComment) this.#files(to).addFiles(files);
	}

	/** Rows dragged from the sidebar or Files, or picked in the paperclip's search: files, docs and blocks attach. */
	attachRefs(refs: WorkRef[], to: AttachTarget = "pin"): void {
		if (this.canComment) this.#files(to).addRefs(refs);
	}

	attachDrop(data: DataTransfer, to: AttachTarget = "pin"): void {
		if (this.canComment) this.#files(to).drop(data);
	}

	unattach(id: string, to: AttachTarget = "pin"): void {
		this.#files(to).remove(id);
	}

	/** The attachments to save, once every upload is in; null while one is still on its way or failed. */
	#ready(to: AttachTarget = "pin"): CommentAttachment[] | null {
		return this.#files(to).ready();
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

	/** The picture was dragged over: a comment on that area. */
	placeArea(x: number, y: number, w: number, h: number): void {
		if (!this.canComment) return;
		this.closePopovers();
		this.newPin = { x, y, w, h };
	}

	/** Words of the screen were selected: a comment on them. */
	placeQuote(screenId: string, quote: string): void {
		if (!this.canComment) return;
		this.closePopovers();
		this.quote = quote.slice(0, 1000);
		this.commentsOf = screenId;
	}

	/** The words of a screen's page, read to be selected. No page, or one that cannot be read: there are none to select. */
	async readWords(screen: { page?: string | null } | null): Promise<void> {
		this.words = [];
		if (!screen?.page) return;
		try {
			const res = await fetch(this.canvas.host.fileUrl(screen.page), { credentials: "include" });
			if (res.ok) this.words = wordsOfPage(await res.text());
		} catch {
			// Pins and areas still work.
		}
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
			const id = prototypes.addComment(this.blockId, { screen: screenId, text, x: pin.x, y: pin.y, ...(pin.w && pin.h ? { w: pin.w, h: pin.h } : {}), attachments });
			if (!id) return;
			this.newPin = null;
			this.pin = id;
			this.replyTo = id;
			this.draft = "";
			this.#pinFiles.clear();
			return;
		}
		const replyTo = this.replyTo ?? undefined;
		const quote = this.quote ?? undefined;
		if (prototypes.addComment(this.blockId, { screen: screenId, text, replyTo, quote, attachments })) {
			this.quote = null;
			this.draft = "";
			this.#pinFiles.clear();
			if (!this.pin) this.replyTo = null;
		}
	}

	/** "Edit" on one of the viewer's own comments or replies (null: stop editing). */
	edit(commentId: string | null): void {
		const comment = commentId ? this.block?.comments.find((c) => c.id === commentId) : undefined;
		this.editing = comment && this.#mine(comment) ? { id: comment.id, text: comment.text } : null;
	}

	setEditing(text: string): void {
		if (this.editing) this.editing = { ...this.editing, text };
	}

	saveEdit(): void {
		const editing = this.editing;
		if (editing && this.canvas.prototypes.editComment(this.blockId, editing.id, editing.text)) this.editing = null;
	}

	/** "Delete" on one of the viewer's own: it goes with its replies, and a pin it was closes. */
	deleteComment(commentId: string): void {
		if (!this.canvas.prototypes.removeComment(this.blockId, commentId)) return;
		if (this.editing?.id === commentId) this.editing = null;
		if (this.replyTo === commentId) this.replyTo = null;
		if (this.pin === commentId) this.closePopovers();
	}

	/** Saves the field under the screen shown large: a comment on the whole screen, without a pin. */
	commentOnScreen(screenId: string): void {
		const text = this.screenDraft.trim();
		const attachments = this.#ready("screen");
		if (!attachments || (!text && !attachments.length) || !this.canComment) return;
		if (this.canvas.prototypes.addComment(this.blockId, { screen: screenId, text, attachments })) {
			this.screenDraft = "";
			this.#screenFiles.clear();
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
		return this.screensOf(this.pictureRound).map((s) => ({ id: s.id, name: s.name, src: this.canvas.host.fileUrl(s.image), kept: isKept(s) }));
	}

	openScreen(screenId: string | null): void {
		this.closePopovers();
		// A comment written for one screen does not follow to the next.
		this.screenDraft = "";
		this.#screenFiles.clear();
		// Back on the grid the comparison ends; from screen to screen it stays.
		if (!screenId) this.comparing = false;
		this.nav.show(screenId);
	}

	// ── Compare with today ────────────────────────────────────────────────

	/** The screen shown large is shown with the capture of the page as it is today (beside it; on a phone, instead of it). */
	comparing = $state(false);

	/** The capture of the page as it is today in the round on show (the agent captures it before it mocks). */
	get todayScreen(): PrototypeScreen | null {
		return this.screensOf(this.pictureRound).find((s) => s.capture) ?? null;
	}

	/** Its picture, while a screen other than the capture is shown and compared. */
	get todaySrc(): string | null {
		const today = this.todayScreen;
		return today ? this.canvas.host.fileUrl(today.image) : null;
	}

	/** "Compare with today": offered when the round has a capture and the screen on show (if one is) is not it. */
	get canCompare(): boolean {
		const today = this.todayScreen;
		return !!today && this.screen?.id !== today.id && this.screensOf(this.pictureRound).some((s) => !s.capture);
	}

	/** On a screen: turns the comparison on or off. On the grid: opens the first screen that is not the capture, compared. */
	toggleCompare(): void {
		if (this.screen) {
			this.comparing = !this.comparing;
			return;
		}
		const first = this.screensOf(this.pictureRound).find((s) => !s.capture);
		if (!first) return;
		this.openScreen(first.id);
		this.comparing = true;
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
		return screen.page ? this.canvas.host.fileUrl(screen.page) : undefined;
	}
}
