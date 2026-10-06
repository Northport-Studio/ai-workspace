<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import StatusDot from "../StatusDot.svelte";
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
	<header class="flex flex-none items-center gap-[8px] border-b border-line px-[10px] py-[8px]">
		<button
			type="button"
			class="flex flex-none cursor-pointer items-center gap-[4px] rounded-[6px] border-none bg-transparent px-[6px] py-[4px] text-[12px] text-fg-3 transition-colors duration-100 hover:bg-white/4 hover:text-fg"
			title="Back to the chat (Esc)"
			data-subagent-back
			onclick={onback}><Icon name="arrow-left" size={12} />Chat</button
		>
		<div class="flex min-w-0 flex-1 flex-col">
			<span class="min-w-0 truncate text-[12.5px] font-medium text-fg">{subagent.description}</span>
			<span class="flex min-w-0 flex-wrap items-center gap-x-[6px] font-mono text-[10.5px] text-fg-4">
				{#if running}<Spinner size={8} />{:else}<StatusDot tone={status.tone} size={6} />{/if}
				<span data-subagent-state>{stopping ? "stopping…" : status.label}</span>
				<span aria-hidden="true">·</span>
				<span class="tabular-nums" data-subagent-duration>{subagentDuration(subagent, now)}</span>
				{#if subagent.agentType}<span aria-hidden="true">·</span><span>{subagent.agentType}</span>{/if}
				{#if subagent.background}<span aria-hidden="true">·</span><span>background</span>{/if}
			</span>
		</div>
		{#if onstop && subagent.canStop}
			<button
				type="button"
				class="flex flex-none cursor-pointer items-center gap-[4px] rounded-[6px] border border-line-soft bg-transparent px-[8px] py-[3px] text-[11.5px] text-fg-3 transition-colors duration-100 hover:border-line-2 hover:text-fg disabled:cursor-default disabled:opacity-60"
				disabled={stopping}
				title="Stop this subagent only; the agent carries on"
				data-subagent-stop
				onclick={onstop}><Icon name="stop" size={10} />Stop</button
			>
		{/if}
	</header>

	<div class="flex min-h-0 flex-1 flex-col gap-[11px] overflow-auto p-[14px]">
		{#if subagent.prompt}
			<details class="group/prompt min-w-0" data-subagent-prompt>
				<summary class="flex cursor-pointer list-none items-center gap-[6px] rounded-[6px] px-[6px] py-[4px] text-[12px] text-fg-3 transition-colors duration-100 hover:bg-white/4 hover:text-fg-2 [&::-webkit-details-marker]:hidden">
					<Icon name="chevron-right" size={11} class="flex-none text-fg-5 transition-transform duration-100 group-open/prompt:rotate-90" />
					What it was asked
				</summary>
				<div class="mt-[4px] ml-[10px] max-h-[260px] overflow-auto whitespace-pre-wrap border-l border-line pl-[12px] text-[12px] leading-[1.5] [overflow-wrap:anywhere] text-fg-3">{subagent.prompt}</div>
			</details>
		{/if}

		{#if steps.length > 0 || running}
			<div data-subagent-steps><ChatActivity {steps} {running} open={stepsOpen} ontoggle={onsteps} summary={running ? subagent.lastStep : undefined} /></div>
		{/if}

		{#if reply}
			<div data-subagent-reply>{@render reply()}</div>
		{:else if subagent.summary}
			<div class="whitespace-pre-wrap break-words text-[12.5px] leading-[1.55] text-fg-2" data-subagent-reply>{subagent.summary}</div>
		{:else if running}
			<div class="flex items-center gap-[8px] text-[12px] text-fg-4"><Spinner size={10} />Working…</div>
		{:else}
			<div class="text-[12px] text-fg-4">It wrote nothing back.</div>
		{/if}
	</div>
</div>
