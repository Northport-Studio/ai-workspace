<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import ChatActivity, { type ActivityStep } from "./ChatActivity.svelte";
	import { subagentDuration, subagentStatus, type SubagentRow } from "./SubagentList.svelte";

	interface Props {
		subagent: SubagentRow & { prompt?: string; summary?: string; background?: boolean };
		/** Its own steps. */
		steps: ActivityStep[];
		now: number;
		/** Its step list is open. */
		stepsOpen: boolean;
		onsteps: () => void;
		/** Asked to stop, status not changed yet. */
		stopping?: boolean;
		/** Back to the chat. */
		onback: () => void;
		/** Absent: no Stop button (a finished turn). */
		onstop?: () => void;
		/** What it wrote, rendered by the app (Markdown). Absent: its summary as plain text. */
		reply?: Snippet;
	}

	let { subagent, steps, now, stepsOpen, onsteps, stopping = false, onback, onstop, reply }: Props = $props();

	const status = $derived(subagentStatus(subagent.status));
	const running = $derived(subagent.status === "running");
</script>

<div class="flex min-h-0 flex-1 flex-col" data-subagent-thread={subagent.id}>
	<header class="flex flex-none items-center gap-2 border-b border-line px-2.5 py-2">
		<button
			type="button"
			class="flex h-8 flex-none cursor-pointer items-center gap-1 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg"
			title="Back to the chat (Esc)"
			data-subagent-back
			onclick={onback}><Icon name="chevron-left" size={16} />Chat</button
		>
		<div class="flex min-w-0 flex-1 flex-col">
			<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-medium text-fg">{subagent.description}</span>
			<span class="flex min-w-0 flex-wrap items-center gap-x-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
				<span data-subagent-state><Status variant="plain" tone={stopping ? "neutral" : status.tone} label={stopping ? "Stopping…" : status.label} /></span>
				<span class="tabular-nums" data-subagent-duration>{subagentDuration(subagent, now)}</span>
				{#if subagent.agentType}<span>{subagent.agentType}</span>{/if}
				{#if subagent.background}<span>In background</span>{/if}
			</span>
		</div>
		{#if onstop && subagent.canStop}
			<button
				type="button"
				class="flex h-8 flex-none cursor-pointer items-center gap-1.5 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) disabled:cursor-default disabled:opacity-60"
				disabled={stopping}
				title="Stop this subagent only; the agent carries on"
				data-subagent-stop
				onclick={onstop}><Icon name="square" size={16} />Stop</button
			>
		{/if}
	</header>

	<div class="flex min-h-0 flex-1 flex-col gap-[11px] overflow-auto p-[14px]">
		{#if subagent.prompt}
			<details class="group/prompt min-w-0" data-subagent-prompt>
				<summary class="flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-(--r-2) px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg [&::-webkit-details-marker]:hidden">
					<Icon name="chevron-right" size={16} class="flex-none text-(--text-2) group-open/prompt:rotate-90" />
					What it was asked
				</summary>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div tabindex="0" role="region" aria-label="What it was asked" class="mt-[4px] ml-[10px] max-h-[260px] overflow-auto whitespace-pre-wrap border-l border-line pl-3 text-(length:--text-md)/(--lh) [overflow-wrap:anywhere] text-(--text-2)">{subagent.prompt}</div>
			</details>
		{/if}

		{#if steps.length > 0 || running}
			<div data-subagent-steps><ChatActivity {steps} {running} open={stepsOpen} ontoggle={onsteps} summary={running ? subagent.lastStep : undefined} /></div>
		{/if}

		{#if reply}
			<div data-subagent-reply>{@render reply()}</div>
		{:else if subagent.summary}
			<div class="whitespace-pre-wrap break-words text-(length:--text-md)/(--lh) text-fg" data-subagent-reply>{subagent.summary}</div>
		{:else if running}
			<div class="flex items-center gap-2 text-(length:--text-md)/(--lh) text-(--text-2)"><Spinner size={16} />Working…</div>
		{:else}
			<div class="text-(length:--text-md)/(--lh) text-(--text-2)">It wrote nothing back.</div>
		{/if}
	</div>
</div>
