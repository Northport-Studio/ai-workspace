/** A goal block's system: reads the goal from the API (`session.goals`) and keeps it live while the block is drawn. Call while the component starts. */
import type { BlockOf } from "@yard/shared/canvas";
import type { GoalBlockData, StatusTone } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import { goalStatus } from "#lib/format/goals.ts";
import { useSession, type WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { CanvasState } from "../canvas.svelte.ts";

const TONE: Record<ReturnType<typeof goalStatus>["tone"], StatusTone> = { warning: "warn", info: "info", neutral: "neutral", success: "ok", danger: "danger" };

export function goalBlock(props: () => { canvas: CanvasState; block: BlockOf<"goal"> }) {
	// The board is always drawn under the workspace layout; a copy of it drawn elsewhere shows the goal as gone.
	const session: WorkspaceSession | null = (() => {
		try {
			return useSession();
		} catch {
			return null;
		}
	})();
	const goals = $derived(session?.goals ?? null);
	const goalId = $derived(props().block.goalId);

	/** Kept live while it is drawn. */
	$effect(() => {
		const id = goalId;
		return goals?.watch(id);
	});

	const goal = $derived(goals?.byId(goalId) ?? null);
	/** Not in the list (a closed goal is not) and not read in full: asked once more, to tell a closed goal from a gone one. */
	let missing = $state<string | null>(null);
	$effect(() => {
		const id = goalId;
		if (!goals?.loaded || goal || missing === id) return;
		void goals.read(id).then((found) => {
			if (!found) missing = id;
		});
	});
	const loading = $derived(!!goals && !goal && missing !== goalId);

	const data = $derived.by((): GoalBlockData | null => {
		if (!goal) return null;
		const status = goalStatus(goal);
		return {
			title: goal.title,
			status: { label: status.label, tone: TONE[status.tone] },
			autonomy: goal.autonomy,
			iteration: goal.iteration?.index ?? null,
			projects: goal.projects,
			criteria: goal.criteria,
			decisions: goal.decisions ? { decided: goal.decisions.decided, total: goal.decisions.total } : null,
			question: goal.openQuestion,
			paused: goal.state === "paused",
			done: goal.state === "done" || goal.waitingFor === "met" || !!goal.closedAt,
		};
	});

	let busy = $state(false);
	async function toggle(pause: boolean) {
		if (!goals || busy) return;
		busy = true;
		try {
			await (pause ? goals.pause(goalId) : goals.resume(goalId));
		} catch (err) {
			props().canvas.host.toast(errorText(err), "error");
		} finally {
			busy = false;
		}
	}

	return {
		get data() { return data; },
		get loading() { return loading; },
		get busy() { return busy; },
		get canEdit() { return !!session?.canEdit; },
		toggle,
	};
}
