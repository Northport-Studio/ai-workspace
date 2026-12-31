/**
 * The base of a prototype's page (`PrototypePageState`): the block it shows, its rounds (the one looked at, the one
 * being made and how it stands), the screens of each with what the round did to them, and Kept / Not kept.
 * `prototype-comments.svelte.ts` adds the comments on top, `prototype-page.svelte.ts` the head and one screen large.
 */
import { type BlockOf, commentState, isKept, NO_CHANGES, type PrototypeChanges, type PrototypeComment, type PrototypeScreen } from "@yard/shared/canvas";
import type { PrototypeCard, PrototypeProgressState } from "@yard/shared/ui";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
import type { DocInsert } from "./doc-insert.svelte.ts";

export type PrototypeBlock = BlockOf<"prototype">;

export interface PrototypePageNav {
	/** The screen shown large (`?screen=`), or null for the grid. */
	screen: () => string | null;
	/** Shows a screen large, or the grid (null). */
	show: (screenId: string | null) => void;
}

export abstract class PrototypeRounds {
	/** The round looked at; null: the newest (the one being made, while one is). */
	round = $state<number | null>(null);

	constructor(
		readonly canvas: CanvasState,
		readonly session: ProjectContext,
		readonly blockId: string,
		readonly nav: PrototypePageNav,
		/** "Insert into a doc"; null where a doc's embed could not show the prototype (another sheet, a run's canvas). */
		readonly docInsert: DocInsert | null = null,
	) {}

	/** Closes every comment popover and field: another round or screen does not keep them. */
	abstract closePopovers(): void;

	/** The sheet the prototype's blocks are on, and what it is called. */
	protected get sheet(): { id: string | null; name: string } {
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
}
