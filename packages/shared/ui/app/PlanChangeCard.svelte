<script lang="ts">
	/*
	 * A change a goal's agent made to the plan from a note in the chat: its lines (+ added, − removed, → changed), why it
	 * was applied, and Undo. Under the agent's message in the goal's chat, and in the goal's Activity.
	 */
	import { cx } from "../cx.ts";

	interface Props {
		/** "Plan change". */
		title?: string;
		lines: { op: "+" | "-" | "~"; text: string }[];
		/** Why it was applied without asking. */
		note?: string;
		/** Taken back: drawn struck through, without Undo. */
		undone?: boolean;
		busy?: boolean;
		/** Left out: no Undo (a viewer). */
		onundo?: () => void;
	}

	let { title = "Plan change", lines, note = "Applied, as it stays inside the goal and its limits.", undone = false, busy = false, onundo }: Props = $props();

	const SIGN = { "+": "+", "-": "−", "~": "→" } as const;
</script>

<div class="flex flex-col gap-1.5 rounded-panel border border-line-strong bg-surface p-3" data-plan-change={undone ? "undone" : "applied"}>
	<span class="text-body font-semibold text-fg">{title}</span>
	<ul class="m-0 flex list-none flex-col gap-1 p-0">
		{#each lines as line, i (i)}
			<li
				class={cx(
					"rounded-control px-2 py-1 text-small",
					line.op === "+" ? "bg-ok-bg text-ok-text" : line.op === "-" ? "bg-danger-bg text-danger-text" : "bg-bg-subtle text-fg-muted",
					undone && "line-through opacity-70",
				)}
			>
				{SIGN[line.op]} {line.text}
			</li>
		{/each}
	</ul>
	<div class="flex items-start gap-3 pt-0.5 text-small text-fg-muted">
		<span class="min-w-0 flex-1">{undone ? "Undone: the plan before it is back." : note}</span>
		{#if onundo && !undone}
			<button type="button" class="flex-none border-none bg-transparent p-0 text-small font-medium text-fg underline underline-offset-2 disabled:opacity-60" disabled={busy} onclick={onundo} data-plan-change-undo>Undo</button>
		{/if}
	</div>
</div>
