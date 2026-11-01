<script lang="ts">
	import { GoalBlock, type GoalBlockData } from "@yard/shared/ui";

	interface Props {
		state: "needs-you" | "working" | "paused" | "met" | "loading" | "gone";
		autonomy: "ask" | "autopilot";
		question: boolean;
		canEdit: boolean;
		busy: boolean;
	}

	let { state, autonomy, question, canEdit, busy }: Props = $props();

	const STATUS = { "needs-you": { label: "Needs you", tone: "warn" }, working: { label: "Working", tone: "info" }, paused: { label: "Paused", tone: "neutral" }, met: { label: "Goal met", tone: "ok" } } as const;

	const goal = $derived.by((): GoalBlockData | null => {
		if (state === "loading" || state === "gone") return null;
		const met = state === "met";
		return {
			title: "Build my own Discord",
			status: STATUS[state],
			autonomy,
			projects: { total: 7, running: met ? 0 : state === "paused" ? 0 : 2, review: met ? 0 : 1, done: met ? 7 : 2 },
			criteria: { met: met ? 61 : 23, total: 61 },
			decisions: { decided: met ? 58 : 41, total: 58 },
			question: question && state === "needs-you" ? "Where do uploaded files go? S3-compatible storage is recommended." : null,
			paused: state === "paused",
			done: met,
		};
	});
	const noop = () => {};
</script>

<div class="w-[400px]">
	<GoalBlock {goal} title="Build my own Discord" loading={state === "loading"} {canEdit} {busy} onpause={noop} onresume={noop} onopen={noop} onmore={noop} />
</div>
