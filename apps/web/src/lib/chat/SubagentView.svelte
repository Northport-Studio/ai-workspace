<script lang="ts">
	import { SubagentThread } from "@yard/shared/ui";
	import AgentReply from "./AgentReply.svelte";
	import type { ChatController } from "./chat.svelte.ts";
	import { linkSteps } from "./feed.ts";
	import type { RenderOptions } from "./markdown.ts";

	interface Props {
		chat: ChatController;
		/** The subagent shown: of the live turn, or of a finished message (read-only). */
		id: string;
		/** The person may stop it, as they may stop the turn. */
		canStop: boolean;
		fileHref?: (text: string) => string | null;
		fileSrc?: (path: string) => string | null;
		githubPill?: RenderOptions["githubPill"];
		referencePill?: RenderOptions["referencePill"];
	}

	let { chat, id, canStop, fileHref, fileSrc, githubPill, referencePill }: Props = $props();

	const found = $derived(chat.subagent(id));
	const running = $derived(found?.subagent.status === "running");
	let stepsOpen = $state(true); // ui-state: the steps are open

	let now = $state(Date.now()); // ui-state: a clock tick for the times shown
	$effect(() => {
		if (!running) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});

	// Gone from the chat (it was cleared, or the message is no longer loaded): back to the feed.
	$effect(() => {
		if (!found) chat.openSubagent = null;
	});

	const back = () => (chat.openSubagent = null);
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key !== "Escape" || event.defaultPrevented) return;
		const target = event.target as HTMLElement | null;
		// Esc in the composer belongs to the composer (its suggestions); elsewhere it closes the thread.
		if (target?.closest("textarea, input, [role=dialog]")) return;
		back();
	}}
/>

{#if found}
	{@const { subagent } = found}
	<SubagentThread
		{subagent}
		steps={linkSteps(found.steps, fileHref, fileSrc)}
		{now}
		{stepsOpen}
		onsteps={() => (stepsOpen = !stepsOpen)}
		stopping={chat.stoppingSubagents.includes(subagent.id)}
		onback={back}
		onstop={found.live && canStop ? () => void chat.stopSubagent(subagent.id) : undefined}
	>
		{#snippet reply()}
			{#if subagent.text}
				<AgentReply text={subagent.text} {fileHref} {fileSrc} {githubPill} {referencePill} version={subagent.id} />
			{:else if subagent.summary}
				<AgentReply text={subagent.summary} {fileHref} {fileSrc} {githubPill} {referencePill} version={subagent.id} />
			{:else if running}
				<span class="text-small text-fg-muted">Working…</span>
			{:else}
				<span class="text-small text-fg-muted">It wrote nothing back.</span>
			{/if}
		{/snippet}
	</SubagentThread>
{/if}
