/**
 * "Add", then "Goal" on a canvas: the work composer opens in Goal mode with the canvas pinned as context, and the next
 * goal this person sets from it gets a block on that canvas.
 *
 * `pendingGoalPlacement` remembers the canvas until a goal is made. The composer's side calls
 * `pendingGoalPlacement.placed(goal.id, goal.title)` once `POST …/goals` answered; without that call, the first new goal
 * of this person that shows in the workspace's list (`session.goals.items`) is placed instead. Either way it happens
 * once: the request is gone as soon as one goal took it. The block goes on the canvas's document whether or not the
 * canvas is still on screen (the composer opens the goal's page): the document is joined just long enough to add it.
 */
import { untrack } from "svelte";
import * as Y from "yjs";
import { addBlock, DEFAULT_WIDTH, heightOf, placeNew, readBlocks, readSettings, type Block } from "@yard/shared/canvas";
import { DocProvider } from "@yard/shared/realtime";
import type { WorkRef } from "@yard/shared/ui";
import { hub } from "#lib/realtime/hub.ts";
import type { GoalDto, GoalsState } from "#lib/state/goals.svelte.ts";
import { tabName } from "#lib/state/sheets.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/** A request waits this long for its goal; a composer left open longer places nothing. */
const WAIT_MS = 2 * 3600_000;

const firstName = (name: string): string => name.trim().split(/\s+/)[0] || "You";

export interface GoalPlacementRequest {
	/** The canvas's document (`ws:…`, `sheet:…:…`). */
	docId: string;
	/** Who asked: only their goal is placed, and the block is theirs. */
	user: { id: string; name: string };
	/** When it was asked (ms). */
	at: number;
}

class PendingGoalPlacement {
	/** The canvas the next goal goes on; null when no "Add → Goal" waits. */
	request = $state.raw<GoalPlacementRequest | null>(null);
	#stop: (() => void) | null = null;

	/**
	 * Remembers the canvas. With `goals`, the list is watched as well: the first goal of this person that was not in it
	 * when this was asked is placed, for a composer that does not call `placed`.
	 */
	ask(request: Omit<GoalPlacementRequest, "at">, goals?: GoalsState | null): void {
		this.#unwatch();
		const asked: GoalPlacementRequest = { ...request, at: Date.now() };
		this.request = asked;
		if (!goals) return;
		const before = goals.loaded ? new Set(goals.items.map((goal) => goal.id)) : null;
		const isNew = (goal: GoalDto) => goal.createdBy?.id === asked.user.id && (before ? !before.has(goal.id) : Date.parse(goal.createdAt) >= asked.at - 60_000);
		this.#stop = $effect.root(() => {
			$effect(() => {
				const made = goals.items.find(isNew);
				if (made) untrack(() => void this.placed(made.id, made.title));
			});
		});
	}

	/** Forgets the canvas: nothing is placed. */
	cancel(): void {
		this.#unwatch();
		this.request = null;
	}

	/**
	 * A goal was set (from the composer the request opened): it gets its block on the canvas, unless that canvas shows
	 * it already. Resolves to the block's id, or null when nothing waited (or the canvas could not be changed). Safe to
	 * call for every goal made: only the first one after a request is placed.
	 */
	async placed(goalId: string, title = ""): Promise<string | null> {
		const request = this.request;
		if (!request) return null;
		this.cancel();
		if (Date.now() - request.at > WAIT_MS) return null;
		return placeGoalBlock(request, goalId, title);
	}

	#unwatch(): void {
		this.#stop?.();
		this.#stop = null;
	}
}

export const pendingGoalPlacement = new PendingGoalPlacement();

/** Joins the canvas's document, adds the goal's block in the next free place (or finds the one there), and leaves. */
async function placeGoalBlock(request: GoalPlacementRequest, goalId: string, title: string): Promise<string | null> {
	const doc = new Y.Doc();
	const provider = new DocProvider(hub, request.docId, doc);
	try {
		await provider.whenSynced();
		const blocks = readBlocks(doc);
		const there = blocks.find((block) => block.type === "goal" && block.goalId === goalId);
		if (there) return there.id;
		const w = DEFAULT_WIDTH.goal;
		const spot = placeNew(blocks, w, heightOf({ type: "goal", x: 0, y: 0, w } as Block), readSettings(doc).layout);
		const block = addBlock(doc, { type: "goal", x: spot.x, y: spot.y, w, goalId, title: title.slice(0, 200), by: firstName(request.user.name), byId: request.user.id }, "goal-placement");
		return block.id;
	} catch {
		return null;
	} finally {
		// The update went out as it was made; leaving the room does not take it back.
		provider.destroy();
		doc.destroy();
	}
}

/**
 * "Add", then "Goal" on the canvas on screen: the composer opens in Goal mode with this canvas as context (a tab of
 * its own; the workspace's first tab is the board itself and needs no chip), and the goal set from it is placed here.
 */
export function startGoalOnCanvas(session: WorkspaceSession, docId: string): void {
	const work = session.work;
	if (!work) return;
	const sheetId = session.sheetId;
	const sheet = sheetId ? session.sheets?.byId(sheetId) : undefined;
	const refs: WorkRef[] = sheet?.id ? [{ kind: "canvas", id: sheet.id, label: tabName(sheet), boardId: sheet.boardId ?? null }] : [];
	pendingGoalPlacement.ask({ docId, user: { id: session.user.id, name: session.user.name } }, session.goals);
	work.start({ mode: "goal", refs });
}
