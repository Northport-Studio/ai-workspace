<script lang="ts">
	import { GoalBlock, type GoalBlockData } from "@yard/shared/ui";

	interface Props {
		state: "needs-you" | "working" | "paused" | "met" | "loading" | "gone";
		autonomy: "ask" | "autopilot";
		question: boolean;
		preview: boolean;
		canEdit: boolean;
		busy: boolean;
	}

	let { state, autonomy, question, preview, canEdit, busy }: Props = $props();

	const STAGES = ["Foundation", "Text chat", "Voice", "Phone app", "Moderation", "Scale", "Open up"];
	const STATUS = { "needs-you": { label: "Needs you", tone: "warn" }, working: { label: "Working", tone: "info" }, paused: { label: "Paused", tone: "neutral" }, met: { label: "Goal met", tone: "ok" } } as const;

	const goal = $derived.by((): GoalBlockData | null => {
		if (state === "loading" || state === "gone") return null;
		const met = state === "met";
		return {
			title: "Build my own Discord",
			status: STATUS[state],
			autonomy,
			stage: { index: met ? 7 : 2, count: 7 },
			criteria: { met: met ? 61 : 23, total: 61, current: met ? 0 : 6 },
			decisions: { decided: met ? 58 : 41, total: 58 },
			stages: STAGES.map((title, i) => ({ title, state: met || i === 0 ? "done" : i === 1 ? (state === "paused" ? "paused" : "building") : "planned" })),
			question: question && state === "needs-you" ? "Where do uploaded files go? S3-compatible storage is recommended." : null,
			paused: state === "paused",
			done: met,
		};
	});
	const noop = () => {};
</script>

<div class="w-[400px]">
	<GoalBlock {goal} title="Build my own Discord" loading={state === "loading"} {canEdit} {busy} onpause={noop} onresume={noop} onpreview={preview ? noop : undefined} onopen={noop} onmore={noop} />
</div>
