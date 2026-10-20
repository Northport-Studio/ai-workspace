<script lang="ts">
	/*
	 * A goal of the workspace on the board: where it stands, the question it waits on, Pause/Resume, the running stage's
	 * project ("Preview") and its page. Read from the API (`session.goals`) and kept live while the block is drawn.
	 */
	import type { BlockOf } from "@yard/shared/canvas";
	import { GoalBlock, type GoalBlockData, type StatusTone } from "@yard/shared/ui";
	import { errorText } from "#lib/state/nav.ts";
	import { goalStatus, type GoalDto } from "#lib/state/goals.svelte.ts";
	import { useSession, type WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"goal">;
		/** Drawn to be picked from (a dialog's copy of the board): nothing on it can be pressed. */
		preview?: boolean;
	}

	let { canvas, block, preview = false }: Props = $props();

	// The board is always drawn under the workspace layout; a copy of it drawn elsewhere shows the goal as gone.
	const session: WorkspaceSession | null = (() => {
		try {
			return useSession();
		} catch {
			return null;
		}
	})();
	const goals = $derived(session?.goals ?? null);

	/** Kept live while it is drawn. */
	$effect(() => {
		const id = block.goalId;
		return goals?.watch(id);
	});

	const goal = $derived(goals?.byId(block.goalId) ?? null);
	/** Not in the list (a closed goal is not) and not read in full: asked once more, to tell a closed goal from a gone one. */
	let missing = $state<string | null>(null);
	$effect(() => {
		const id = block.goalId;
		if (!goals?.loaded || goal || missing === id) return;
		void goals.read(id).then((found) => {
			if (!found) missing = id;
		});
	});
	const loading = $derived(!!goals && !goal && missing !== block.goalId);

	const TONE: Record<ReturnType<typeof goalStatus>["tone"], StatusTone> = { warning: "warn", info: "info", neutral: "neutral", success: "ok", danger: "danger" };

	/** The stage being built (or paused), else the next one planned. */
	const current = (g: GoalDto) => g.stages.find((s) => s.state === "building" || s.state === "paused") ?? g.stages.find((s) => s.state === "planned") ?? null;

	const data = $derived.by((): GoalBlockData | null => {
		if (!goal) return null;
		const status = goalStatus(goal);
		const stage = current(goal);
		const active = stage && (stage.state === "building" || stage.state === "paused") ? stage : null;
		return {
			title: goal.title,
			status: { label: status.label, tone: TONE[status.tone] },
			autonomy: goal.autonomy,
			iteration: goal.iteration?.index ?? null,
			stage: stage ? { index: stage.index, count: goal.stages.length } : null,
			criteria: { met: goal.criteria.met, total: goal.criteria.total, current: active ? Math.max(0, active.criteria.length - active.criteriaDone) : 0 },
			decisions: goal.decisions ? { decided: goal.decisions.decided, total: goal.decisions.total } : null,
			stages: goal.stages.map((s) => ({ title: s.title, state: s.state })),
			question: goal.openQuestion,
			paused: goal.state === "paused",
			done: goal.state === "done" || goal.phase === "met" || !!goal.closedAt,
		};
	});

	/** The running stage's project, for "Preview". */
	const running = $derived(goal ? (goal.stages.find((s) => (s.state === "building" || s.state === "paused") && s.containerSlug) ?? null) : null);

	let busy = $state(false);
	async function toggle(pause: boolean) {
		if (!goals || busy) return;
		busy = true;
		try {
			await (pause ? goals.pause(block.goalId) : goals.resume(block.goalId));
		} catch (err) {
			canvas.host.toast(errorText(err), "error");
		} finally {
			busy = false;
		}
	}
</script>

<GoalBlock
	goal={data}
	title={block.title}
	{loading}
	canEdit={!preview && !canvas.readOnly && !!session?.canEdit}
	{busy}
	onpause={() => void toggle(true)}
	onresume={() => void toggle(false)}
	onpreview={!preview && running?.containerId && running.containerSlug ? () => canvas.host.openContainer(running.containerId!, running.containerSlug!) : undefined}
	onopen={() => !preview && canvas.openGoal(block.goalId)}
	onmore={preview || canvas.readOnly
		? undefined
		: (anchor) => {
				canvas.select([block.id]);
				canvas.runAction(block.id, "more", anchor);
			}}
/>
