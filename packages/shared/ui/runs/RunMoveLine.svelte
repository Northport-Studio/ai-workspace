<script lang="ts">
	// A run moved between machines (W43): from → to, why, how it went and when, in one line. On the run's page, one
	// per move, in order.
	import Icon from "../Icon.svelte";

	interface Props {
		from: string;
		to: string;
		/** "done", "failed", "moving". */
		state: string;
		/** "manual", "machine offline". */
		reason?: string;
		/** "11:04". */
		at?: string;
		class?: string;
	}

	let { from, to, state, reason, at, class: klass = "" }: Props = $props();
	const REASON: Record<string, string> = { manual: "moved by hand", offline: "its machine went offline", machine_offline: "its machine went offline", idle: "moved when idle" };
</script>

<div class={["y-move", klass]} data-move-state={state}>
	<Icon name="arrow-right-left" class="p-i sm" />
	<span>Moved from <b>{from}</b> to <b>{to}</b></span>
	{#if reason}<span class="p-c3">{REASON[reason] ?? reason}</span>{/if}
	<span class={["y-state", state === "failed" && "fail"]}>{state === "done" ? "Moved" : state === "failed" ? "Move failed" : "Moving"}</span>
	{#if at}<span class="p-c3 p-num y-at">{at}</span>{/if}
</div>

<style>
	.y-move {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.y-state.fail {
		color: var(--danger-text);
	}
	.y-at {
		margin-left: auto;
	}
</style>
