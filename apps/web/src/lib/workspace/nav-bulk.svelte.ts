/*
 * What can be done to several selected rows of a sidebar section other than Work (that one is project-bulk): start
 * work with them, pin or unpin them, pause, resume, close or delete goals, archive, restore or delete docs, delete
 * prototypes and canvases. A goal row's ⋯ menu, and the goal's own page, close and delete one goal through the same
 * confirm. Each action takes only the selected rows it applies to; closing and deleting goals ask first, the rest run at
 * once, one row after the other. Deleting docs, prototypes and canvases asks nothing: the toast offers Undo for 10 s
 * (`undo-delete.svelte.ts`). Docs and prototypes go at once in their document and Undo restores them there; a canvas's
 * delete archives its files on the runner, which nothing takes back, so it waits for the window to end.
 */
import { archiveDoc, blocksScope, deleteBlocks, deleteDoc, docsScope } from "@yard/shared/canvas";
import type { NavDoc, NavKindSection } from "@yard/shared/ui";
import type { GoalDto } from "#lib/state/goals.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { NavItemActions } from "./nav-items.svelte.ts";
import type { SelectionAction } from "@yard/shared/ui";
import { undoDeletes, type DeletePart } from "#lib/state/undo-delete.svelte.ts";
import { bulkRun, bulkSummary, bulkToast, countedLabel, type BulkFailure } from "./bulk-run.ts";

/** A section whose rows are selected several at once here: every one but Work. */
export type BulkSection = Exclude<NavKindSection["id"], "projects">;
export type NavBulkActionId = "work" | "pin" | "unpin" | "pause" | "resume" | "close" | "archive" | "restore" | "delete";

/** What the bar needs to know of the person and the rows to offer an action. */
export interface BulkFacts {
	canEdit: boolean;
	/** The work composer can be opened. */
	canWork: boolean;
	goalState: (id: string) => GoalDto["state"] | undefined;
	pinned: (row: NavDoc) => boolean;
	pinnable: (row: NavDoc) => boolean;
}

/** The selected rows an action applies to, in the sidebar's order. */
export function navBulkTargets(section: BulkSection, rows: NavDoc[], id: NavBulkActionId, facts: BulkFacts): NavDoc[] {
	const { canEdit } = facts;
	switch (id) {
		// A goal is not a chip of the composer.
		case "work":
			return facts.canWork && section !== "goals" ? rows : [];
		case "pin":
			return section === "pinned" || section === "goals" ? [] : rows.filter((row) => facts.pinnable(row) && !facts.pinned(row));
		case "unpin":
			return section === "pinned" ? rows : rows.filter((row) => section !== "goals" && facts.pinned(row));
		case "pause":
			return canEdit && section === "goals" ? rows.filter((row) => ["running", "waiting", "error"].includes(facts.goalState(row.id) ?? "")) : [];
		case "resume":
			return canEdit && section === "goals" ? rows.filter((row) => facts.goalState(row.id) === "paused") : [];
		case "close":
			return canEdit && section === "goals" ? rows : [];
		case "archive":
			return canEdit && section === "docs" ? rows.filter((row) => !row.archived) : [];
		case "restore":
			return canEdit && section === "docs" ? rows.filter((row) => row.archived) : [];
		case "delete":
			return canEdit && (section === "docs" || section === "prototypes" || section === "canvases" || section === "goals") ? rows : [];
	}
}

/** The bar's buttons for this selection: every action that applies to at least one selected row. */
export function navBulkActions(section: BulkSection, rows: NavDoc[], facts: BulkFacts): SelectionAction[] {
	const n = (id: NavBulkActionId) => navBulkTargets(section, rows, id, facts).length;
	const counted = (id: NavBulkActionId, text: string) => countedLabel(text, n(id), rows.length);
	const actions: SelectionAction[] = [
		{ id: "work", label: "New project from them", count: n("work"), wide: true },
		{ id: "pause", label: counted("pause", "Pause"), count: n("pause") },
		{ id: "resume", label: counted("resume", "Resume"), count: n("resume") },
		{ id: "pin", label: counted("pin", "Pin"), count: n("pin") },
		{ id: "unpin", label: counted("unpin", "Unpin"), count: n("unpin") },
		{ id: "archive", label: counted("archive", "Archive"), count: n("archive") },
		{ id: "restore", label: counted("restore", "Restore"), count: n("restore") },
		{ id: "close", label: counted("close", "Close"), count: n("close"), danger: true },
		{ id: "delete", label: counted("delete", "Delete"), count: n("delete"), danger: true },
	];
	return actions.filter((action) => (action.count ?? 0) > 0);
}

const NOUN: Record<BulkSection, [string, string]> = {
	workspace: ["item", "items"],
	quiet: ["project", "projects"],
	active: ["project", "projects"],
	runs: ["item", "items"],
	needs_you: ["item", "items"],
	uploads: ["upload", "uploads"],
	earlier: ["project", "projects"],
	recent: ["item", "items"],
	library: ["item", "items"],
	working: ["project", "projects"],
	ready: ["project", "projects"],
	drafts: ["project", "projects"],
	monitors: ["monitor", "monitors"],
	apps: ["app", "apps"],
	insights: ["insight board", "insight boards"],
	outline: ["block", "blocks"],
	unread: ["chat", "chats"],
	chats: ["chat", "chats"],
	files: ["file", "files"],
	sources: ["view", "views"],
	states: ["view", "views"],
	pinned: ["item", "items"],
	goals: ["goal", "goals"],
	docs: ["doc", "docs"],
	prototypes: ["prototype", "prototypes"],
	repos: ["repository", "repositories"],
	canvases: ["canvas", "canvases"],
	research: ["research project", "research projects"],
};
/** "3 canvases": how many rows of a section, in words. */
export const counting = (section: BulkSection, count: number) => `${count} ${NOUN[section][count === 1 ? 0 : 1]}`;

/** Takes one document's part of a delete back (false when it no longer can), and how many rows it holds. */
interface Undo {
	run: () => boolean;
	count: number;
}

/** Why a doc or prototype could not be brought back. */
const LOST_WHY = "the canvas that kept them is no longer open here. Its history has them.";

/** The sections whose rows are deleted without a confirm, with Undo on the toast. */
export const UNDOABLE_DELETE: readonly BulkSection[] = ["docs", "prototypes", "canvases"];

/** What the confirm of a close or a delete says. The goal's page asks with it too. */
export function navBulkConfirm(id: "close" | "delete", section: BulkSection, rows: Pick<NavDoc, "title">[]): Pick<BulkConfirm, "title" | "body" | "confirmLabel"> {
	const one = rows.length === 1;
	const what = one ? `“${rows[0]!.title}”` : counting(section, rows.length);
	const body =
		id === "close"
			? `${one ? "It is" : "They are"} paused and leave${one ? "s" : ""} the sidebar. ${one ? "Its" : "Their"} projects and goal.md stay.`
			: section === "goals"
				? `${one ? "It is" : "They are"} deleted for everyone, with ${one ? "its" : "their"} goal.md, block on the Main canvas and chat. ${one ? "Its" : "Their"} projects stay.`
				: section === "canvases"
					? `${one ? "It is" : "They are"} deleted for everyone, with every block on ${one ? "it" : "them"}.`
					: `${one ? "It is" : "They are"} deleted for everyone.`;
	return { title: `${id === "close" ? "Close" : "Delete"} ${what}?`, body, confirmLabel: `${id === "close" ? "Close" : "Delete"} ${one ? NOUN[section][0] : counting(section, rows.length)}` };
}

/** The confirm a close or a delete waits on. */
export interface BulkConfirm {
	id: "close" | "delete";
	section: BulkSection;
	rows: NavDoc[];
	title: string;
	body: string;
	confirmLabel: string;
}

/** The bulk actions of the sidebar's other sections: the confirm they wait on, and running them. */
export class NavBulk {
	confirming = $state.raw<BulkConfirm | null>(null);
	/** The action going through the selected rows now. */
	running = $state<NavBulkActionId | null>(null);

	#session: WorkspaceSession;
	#items: NavItemActions;
	#clear: () => void;

	constructor(session: WorkspaceSession, items: NavItemActions, clear: () => void) {
		this.#session = session;
		this.#items = items;
		this.#clear = clear;
	}

	facts(): BulkFacts {
		const session = this.#session;
		return {
			canEdit: session.canEdit,
			canWork: session.canEdit && !!session.work,
			goalState: (id) => session.goals?.byId(id)?.state,
			pinned: (row) => !!row.pinned,
			pinnable: (row) => session.pins.canPin(this.#items.ref(row)),
		};
	}

	actions(section: BulkSection, rows: NavDoc[]): SelectionAction[] {
		return navBulkActions(section, rows, this.facts());
	}

	/** A press on the bar: the confirm for closing goals and deleting them, the action itself for the rest (a delete with Undo). */
	ask(action: string, section: BulkSection, rows: NavDoc[]): void {
		const id = action as NavBulkActionId;
		const targets = navBulkTargets(section, rows, id, this.facts());
		if (!targets.length) return;
		if (id === "delete" && UNDOABLE_DELETE.includes(section)) return void this.#deleteWithUndo(section, targets);
		if (id === "close" || id === "delete") {
			this.confirming = { id, section, rows: targets, ...navBulkConfirm(id, section, targets) };
			return;
		}
		void this.#run(id, section, targets);
	}

	async confirm(): Promise<void> {
		const ask = this.confirming;
		if (!ask) return;
		await this.#run(ask.id, ask.section, ask.rows);
		this.confirming = null;
	}

	/** Runs an action at once, without its confirm: the Files page asked once for a selection of several kinds. */
	async run(action: NavBulkActionId, section: BulkSection, rows: NavDoc[]): Promise<void> {
		const targets = navBulkTargets(section, rows, action, this.facts());
		if (targets.length) await this.#run(action, section, targets);
	}

	/**
	 * Deletes docs, prototypes or canvases without asking: what Undo takes back, and what failed. Docs and prototypes go
	 * now, in their document; canvases are only left out of the lists here until the window ends (`commit`).
	 */
	async deleteParts(section: BulkSection, rows: NavDoc[]): Promise<{ parts: DeletePart[]; failed: BulkFailure[] }> {
		const session = this.#session;
		const targets = navBulkTargets(section, rows, "delete", this.facts());
		if (!targets.length || !UNDOABLE_DELETE.includes(section)) return { parts: [], failed: [] };
		if (section === "canvases") {
			const commit = async ({ keepalive }: { keepalive: boolean }) => {
				// All at once: a tab that is closing sends every request before it goes.
				const settled = await Promise.allSettled(targets.map((row) => session.sheets?.remove(row.id, { keepalive })));
				return settled.flatMap((result, i) => (result.status === "rejected" ? [{ title: targets[i]!.title, reason: result.reason instanceof Error && result.reason.message ? result.reason.message : "it did not go through" }] : []));
			};
			return { parts: [{ count: targets.length, hides: targets.map((row) => `sheet:${row.id}`), commit }], failed: [] };
		}
		const undos: Undo[] = [];
		const done = await this.#library("delete", section, targets, undos);
		const parts: DeletePart[] = undos.map((undo) => ({
			count: undo.count,
			lostWhy: LOST_WHY,
			undo: () => {
				const back = undo.run();
				if (back && section === "prototypes") void session.sheets?.loadLibrary();
				return back;
			},
		}));
		// Deleted with no way back (they were gone already): counted, with nothing to restore.
		const kept = undos.reduce((all, undo) => all + undo.count, 0);
		if (done > kept) parts.push({ count: done - kept, undo: () => false, lostWhy: "they were gone already" });
		const failed = done < targets.length ? [{ title: counting(section, targets.length - done), reason: "their canvas could not be opened here" }] : [];
		return { parts, failed };
	}

	/** Delete on the bar: gone at once, and the toast offers Undo. */
	async #deleteWithUndo(section: BulkSection, targets: NavDoc[]): Promise<void> {
		if (this.running) return;
		const session = this.#session;
		this.running = "delete";
		let result: Awaited<ReturnType<NavBulk["deleteParts"]>>;
		try {
			result = await this.deleteParts(section, targets);
		} finally {
			this.running = null;
		}
		const count = result.parts.reduce((all, part) => all + part.count, 0);
		if (count) this.#clear();
		undoDeletes.offer({ text: `${counting(section, count)} deleted`, noun: (n) => counting(section, n), parts: result.parts, scope: this.#items.base });
		if (result.failed.length) session.toast(bulkSummary(count, result.failed, "Deleted", (n) => counting(section, n)), "error");
	}

	async #run(id: NavBulkActionId, section: BulkSection, targets: NavDoc[]): Promise<void> {
		if (id === "delete" && UNDOABLE_DELETE.includes(section)) return this.#deleteWithUndo(section, targets);
		if (this.running) return;
		const session = this.#session;
		this.running = id;
		let done = 0;
		const failed: BulkFailure[] = [];
		const each = async (act: (row: NavDoc) => Promise<unknown> | unknown) => {
			const result = await bulkRun(targets, async (row) => (await act(row), true), (row) => row.title);
			done += result.done.length;
			failed.push(...result.failed);
		};
		try {
			if (id === "work") {
				session.work?.open(targets.map((row) => this.#items.ref(row)));
				done = targets.length;
			} else if (id === "pin") await each((row) => session.pins.pin(this.#items.ref(row)));
			else if (id === "unpin") await each((row) => this.#unpin(row));
			else if (id === "pause" || id === "resume" || id === "close") {
				const goals = session.goals;
				if (goals) await each((row) => (id === "pause" ? goals.pause(row.id) : id === "resume" ? goals.resume(row.id) : goals.close(row.id)));
			} else if (id === "delete" && section === "goals") {
				const goals = session.goals;
				if (goals) await each((row) => goals.delete(row.id));
			} else done = await this.#library(id, section, targets, []);
		} finally {
			this.running = null;
		}
		if (done) this.#clear();
		// The goal on screen is gone: Home instead of a page that no longer finds it.
		if (id === "delete" && section === "goals" && targets.some((row) => row.current && !session.goals?.byId(row.id))) void this.#items.navigate(this.#items.base);
		const verb = { work: "Started work with", pin: "Pinned", unpin: "Unpinned", pause: "Paused", resume: "Resumed", close: "Closed", archive: "Archived", restore: "Restored", delete: "Deleted" }[id];
		// The composer opening is answer enough.
		if (id === "work") return;
		if (!done && !failed.length) return session.toast(`The ${NOUN[section][1]} could not be changed`, "error");
		bulkToast((text, tone, action) => session.toast(text, tone, action), { done, failed }, verb, (n) => counting(section, n));
	}

	/** A pin of the person's own: the only pins the sidebar lists. */
	#unpin(row: NavDoc): void {
		const session = this.#session;
		const ref = this.#items.ref(row);
		if (!session.pins.isPinned(ref)) throw new Error("it is not pinned");
		session.pins.unpin(ref);
	}

	/**
	 * Archives, restores or deletes docs and prototypes, in one change per document that keeps them: how many it did.
	 * A delete puts what takes each change back into `undos`.
	 */
	async #library(id: NavBulkActionId, section: BulkSection, targets: NavDoc[], undos: Undo[]): Promise<number> {
		const homes = new Map<string | null, NavDoc[]>();
		for (const row of targets) homes.set(row.sheetId ?? null, [...(homes.get(row.sheetId ?? null) ?? []), row]);
		let done = 0;
		for (const [home, rows] of homes) {
			const screen = await this.#items.editable(home, rows[0]!.href);
			if (!screen) continue;
			const { library } = screen;
			const ids = rows.map((row) => row.id);
			if (section === "prototypes") {
				const undo = library.canvas.editLibraryUndoable((doc, origin) => deleteBlocks(doc, ids, origin).length > 0, "delete", blocksScope);
				// Null: they were gone already.
				if (undo) undos.push({ run: undo, count: rows.length });
				for (const blockId of ids) this.#session.sheets?.forgetPrototype(blockId);
				if (screen.prototypeId && ids.includes(screen.prototypeId)) library.overview();
			} else if (id === "delete") {
				const undo = library.canvas.editLibraryUndoable((doc, origin) => ids.map((docId) => deleteDoc(doc, docId, origin)).some(Boolean), "delete docs", (doc) => docsScope(doc, ids));
				if (undo) undos.push({ run: undo, count: rows.length });
				if (library.docId && ids.includes(library.docId)) library.overview();
			} else {
				const changed = library.canvas.editLibrary((doc, origin) => {
					for (const docId of ids) archiveDoc(doc, docId, id === "archive", origin);
				}, `${id} docs`);
				if (!changed) continue;
				if (id === "archive" && library.docId && ids.includes(library.docId)) library.overview();
			}
			done += rows.length;
		}
		return done;
	}
}
