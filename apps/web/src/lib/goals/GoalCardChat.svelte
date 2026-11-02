<script lang="ts">
	/* Chat of a card beside the board: its project's chat to read, and a line to write in it. The project's page has the rest. */
	import { Button, EmptyState, Spinner } from "@yard/shared/ui";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import type { GoalBoardSystem } from "./board.svelte.ts";

	let { board, canEdit, online }: { board: GoalBoardSystem; canEdit: boolean; online: boolean } = $props();
	const chat = $derived(board.selectedChat);
	const messages = $derived((chat?.messages ?? []).filter((message) => message.role !== "system" && message.text.trim()).slice(-20));
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3" data-report-chat>
	{#if chat && !chat.loaded}
		<div class="flex items-center gap-2 text-small text-fg-muted"><Spinner size={14} />Reading its chat…</div>
	{:else if !messages.length}
		<EmptyState>Nothing said yet.</EmptyState>
	{:else}
		{#each messages as message (message.id)}
			<div class="flex min-w-0 flex-col gap-0.5 text-small" data-report-message={message.role}>
				<span class="font-medium text-fg-muted">{message.role === "agent" ? "Agent" : (message.author?.name ?? "You")}</span>
				<!-- eslint-disable-next-line svelte/no-at-html-tags -->
				<div class="min-w-0 text-fg [overflow-wrap:anywhere]">{@html renderMarkdown(message.text)}</div>
			</div>
		{/each}
	{/if}
	{#if canEdit}
		<form
			class="mt-auto flex min-w-0 flex-none items-center gap-2"
			onsubmit={(event) => {
				event.preventDefault();
				void board.sendInPanel();
			}}
		>
			<input class="h-9 min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-3 text-small text-fg outline-none focus:border-focus" aria-label="Write in this project's chat" placeholder="Write to its agent" disabled={!online} bind:value={board.chatText} />
			<Button variant="secondary" size="sm" disabled={!online || !board.chatText.trim()} onclick={() => void board.sendInPanel()}>Send</Button>
		</form>
	{/if}
</div>
