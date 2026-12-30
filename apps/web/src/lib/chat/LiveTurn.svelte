<script lang="ts">
	/* The turn going on, at the end of the feed: where it waits in the computer's queue, the reply so far, the plan, the subagents and the steps. */
	import { Banner, Button, ChatActivity, ChatMessage, Icon, Spinner, Status, SubagentList } from "@yard/shared/ui";
	import AgentReply from "./AgentReply.svelte";
	import type { ChatController } from "./chat.svelte.ts";
	import { activityLines, completedAgents, mainSteps, subagentsTitle } from "./feed.ts";
	import type { RenderOptions } from "./markdown.ts";
	import { currentTime, everySecond } from "#lib/workspace/clock.svelte.ts";

	interface Props {
		chat: ChatController;
		/** The person may start a turn that waits in the runner's queue right away, over the runner's limit. */
		canStartNow: boolean;
		/** Where the runner's limit is changed, for someone who may change it. */
		limitHref: string | null;
		/** The person may stop a running subagent. */
		canStopSubagents: boolean;
		/** Its steps are expanded. */
		open: boolean;
		ontoggle: () => void;
		fileHref?: (text: string) => string | null;
		fileSrc?: (path: string) => string | null;
		githubPill?: RenderOptions["githubPill"];
		referencePill?: RenderOptions["referencePill"];
		referenceChip?: RenderOptions["referenceChip"];
	}

	let { chat, canStartNow, limitHref, canStopSubagents, open, ontoggle, fileHref, fileSrc, githubPill, referencePill, referenceChip }: Props = $props();

	const live = $derived(chat.live);
	/** "CPU 94%, memory 61%": what the runner was at when it held the turn. */
	const loadText = $derived.by(() => {
		const load = live?.load;
		if (!load) return "";
		return [load.cpuPercent !== null ? `CPU ${Math.round(load.cpuPercent)}%` : null, load.memPercent !== null ? `memory ${Math.round(load.memPercent)}%` : null].filter(Boolean).join(", ");
	});
	/** Running subagents count their time in seconds. */
	const now = $derived(currentTime());
	$effect(() => (live?.subagents.some((s) => s.status === "running") ? everySecond() : undefined));
	const openSubagent = (id: string) => (chat.openSubagent = id);
	const steps = $derived(live ? mainSteps(live.activity, live.subagents, fileHref, fileSrc) : []);
</script>

<!-- A cancelled turn drops `live` before this block is torn down, and its components still read their props once: hence `live?.`. -->
{#if live}
	<div class="flex flex-col gap-[11px]" data-chat-live>
		{#if live.queuedPosition !== null}
			<div class="flex flex-wrap items-baseline gap-x-[10px] gap-y-[3px]" data-chat-waiting={live.queuedReason ?? "concurrency"}>
				{#if live.queuedReason === "load"}<Status label="Computer busy" tone="warn" />{/if}
				<ChatMessage role="log" tone="accent" text="Queued: position {live?.queuedPosition} on the computer{live?.queuedReason === 'load' && loadText ? `, ${loadText}` : ''}" />
				{#if canStartNow && !(chat.confirmingStart && live.queuedReason === "load")}
					<button type="button" class="min-h-6 cursor-pointer border-0 bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg disabled:cursor-default disabled:opacity-60" disabled={chat.startingNow} title="Do not wait: run this turn now, on top of what the computer is already running" data-chat-start-now onclick={() => void chat.startNow()}>{chat.startingNow ? "Starting…" : "Start now"}</button>
				{/if}
				{#if limitHref}
					<a class="inline-flex min-h-6 items-center text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg" href={limitHref} title="How many agents this computer runs at once, and when they wait for its load" data-chat-limit>Change limit</a>
				{/if}
			</div>
			{#if canStartNow && chat.confirmingStart && live.queuedReason === "load"}
				<div data-chat-start-warning>
					<Banner tone="amber">
						The computer is overloaded{loadText ? ` (${loadText})` : ""}. Starting now may slow down other workspaces. Start anyway?
						{#snippet action()}
							<Button size="sm" variant="ghost" onclick={() => (chat.confirmingStart = false)}>Keep waiting</Button>
							<span data-chat-start-confirm><Button size="sm" variant="secondary" loading={chat.startingNow} onclick={() => void chat.startNow(true)}>Start anyway</Button></span>
						{/snippet}
					</Banner>
				</div>
			{/if}
		{/if}
		{#if live.text}
			<div data-chat-streaming><AgentReply text={live?.text ?? ""} streaming {fileHref} {fileSrc} {githubPill} {referencePill} {referenceChip} version={live?.turnId} /></div>
		{/if}
		{#if live.todos.length > 0}
			<ul class="m-0 flex list-none flex-col gap-[3px] p-0 text-(length:--text-sm)/(--lh)" aria-label="The agent's plan">
				{#each live.todos as todo, i (i)}
					<li class="flex items-center gap-[7px] {todo.status === 'completed' ? 'text-(--text-2)' : todo.status === 'in_progress' ? 'text-fg' : 'text-(--text-2)'}">
						<span class="flex flex-none {todo.status === 'completed' ? 'text-ok-text' : todo.status === 'in_progress' ? 'text-accent-text' : 'text-(--text-2)'}" aria-hidden="true"
							><Icon name={todo.status === "completed" ? "check" : todo.status === "in_progress" ? "chevron-right" : "dot"} size={14} /></span
						>
						<span class="min-w-0 break-words">{todo.text}</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if live.subagents.length > 0}
			<div data-chat-subagents="live">
				<SubagentList
					subagents={live.subagents.filter((s) => s.status === "running")}
					{now}
					title={subagentsTitle(live.subagents)}
					stopping={chat.stoppingSubagents}
					completed={completedAgents(live.subagents)}
					oncompleted={() => (chat.completedOpen = true)}
					onopen={openSubagent}
					onstop={canStopSubagents ? (id) => void chat.stopSubagent(id) : undefined}
				/>
			</div>
		{/if}
		{#if live.activity.length > 0}
			<div data-chat-activity="live"><ChatActivity {steps} lines={live ? activityLines(steps) : null} running {open} {ontoggle} onopen={openSubagent} /></div>
		{:else if !live.text && live.queuedPosition === null && (!chat.inTerminal || chat.terminalBusy)}
			<div class="flex items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={10} />{chat.stopping ? "Stopping…" : "Working…"}</div>
		{/if}
	</div>
{/if}
