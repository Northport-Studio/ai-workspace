<script lang="ts">
	/*
	 * The bottom bar under the page (40px, the full width of the content column): the tabs of the open board on the
	 * left and, while the chat is minimised, one chat button at the right end. The button says what the agent is doing
	 * and how much is unread, and opens the chat. While a floating chat panel is open the bar holds no chat items: the
	 * chats are tabs inside the panel (`ChatTabs`), and the bar only keeps the panel's width free. Away from a board,
	 * with the chat open, there is nothing to show and the bar is not drawn.
	 * On a phone the chat is a field instead of a button: a full-width row under the tabs, right above the places.
	 */
	import type { Snippet } from "svelte";
	import { untrack } from "svelte";
	import { Icon } from "@yard/shared/ui";
	import { formatKeys } from "#lib/hotkeys.svelte.ts";
	import type { WorkspaceLayout } from "#lib/state/layout.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		layout: WorkspaceLayout;
		/** The open board's tabs, on the left; left out away from a board. They scroll sideways when they do not fit; the chat button never does. */
		boards?: Snippet;
		/** How much of the bar's right end the open chat panel stands on (its width and margins), 0 while it is minimised or docked beside the page. */
		cover: number;
		/** What a phone's chat field invites: "Ask about what is pinned". */
		prompt?: string;
	}

	let { session, layout, boards, cover, prompt = "Ask, or tell the agent what to do" }: Props = $props();

	const tabs = $derived(session.chatTabs);
	const open = $derived(layout.chat !== "minimised");
	const shortcut = formatKeys("Mod+Shift+J");
	const agentName = $derived(session.chatScope ? "Project agent" : "Workspace agent");
	const running = $derived(!!session.chat?.running);
	/** What the agent of the chat shown is doing: the word on the button, and how its name says it. */
	const doing = $derived(!session.chat ? null : session.chat.openQuestions ? { word: "Waiting for your answer", said: "is waiting for your answer" } : running ? { word: "Working", said: "is working" } : { word: "Ready", said: "is ready" });
	/** Unread messages in every chat here, not only the one shown. */
	const unread = $derived(tabs.ordered.reduce((sum, entry) => sum + tabs.unread(entry.id), 0));

	$effect(() => {
		const current = tabs;
		untrack(() => {
			if (!current.loaded) void current.load();
		});
	});

	// What is on screen is read.
	$effect(() => {
		const id = tabs.selectedId;
		if (!open || !id) return;
		void tabs.chats.find((chat) => chat.id === id)?.messages;
		untrack(() => tabs.markSeen(id));
	});
</script>

{#if viewport.phone}
	<!-- A phone: the tabs (on a board), then the chat as a field across the width. The places are right under it. -->
	{#if boards}
		<div class="relative flex h-10 flex-none items-stretch border-t border-line bg-bg" data-canvas-dock>
			<div class="flex min-w-0 flex-1 items-stretch overflow-x-auto" data-dock-boards>{@render boards()}</div>
		</div>
	{/if}
	<div class="flex flex-none items-stretch border-t border-line bg-bg px-3 py-1.5" data-chat-window={open ? undefined : "minimised"} data-chat-bar-phone>
		<div class="flex min-w-0 flex-1 items-stretch" data-chat-bar data-chat-status={session.chat?.status} data-chat-id={tabs.selectedId ?? undefined}>
			<button
				type="button"
				aria-label={`Open chat: ${agentName}${doing ? ` ${doing.said}` : ""}${unread ? `, ${unread} unread` : ""}`}
				class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-left text-body text-fg-muted"
				data-chat-running={running || undefined}
				data-chat-field
				onclick={() => layout.setChat("open")}
			>
				{#if running}<span class="size-2 flex-none rounded-full bg-accent" aria-hidden="true" data-chat-live></span>{:else}<Icon name="chat" size={16} class="flex-none" />{/if}
				<span class="min-w-0 flex-1 truncate">{running ? "The agent is working" : doing?.word === "Waiting for your answer" ? doing.word : prompt}</span>
				{#if unread}<span class="flex-none rounded-full bg-accent px-1.5 text-small font-medium text-accent-contrast" data-chat-unread>{unread}</span>{/if}
			</button>
		</div>
	</div>
{:else if boards || !open}
<div class="relative flex h-10 flex-none items-stretch border-t border-line bg-bg" data-canvas-dock>
	<div class="flex min-w-0 flex-1 items-stretch overflow-x-auto" data-dock-boards>
		{@render boards?.()}
	</div>
	{#if open}
		<!-- The open panel stands here: the board tabs stop short of it. -->
		<div class="flex-none" style="width:{cover}px" aria-hidden="true" data-dock-cover></div>
	{:else}
		<!-- "The chat bar": it says what the agent is doing, and opens the chat. -->
		<div class="flex flex-none items-stretch pl-2 pr-2" data-chat-window="minimised">
			<div class="flex flex-none items-stretch" data-chat-bar data-chat-status={session.chat?.status} data-chat-id={tabs.selectedId ?? undefined}>
				<button
					type="button"
					aria-label={`Open chat: ${agentName}${doing ? ` ${doing.said}` : ""}${unread ? `, ${unread} unread` : ""}`}
					class="relative my-1 flex flex-none items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-body text-fg transition-colors duration-150 hover:bg-surface-hover"
					data-chat-running={running || undefined}
					data-tip={`Open chat (${shortcut})`}
					onclick={() => layout.setChat("open")}
				>
					{#if running}<span class="size-2 flex-none rounded-full bg-accent" aria-hidden="true" data-chat-live></span>{:else}<Icon name="chat" size={16} class="flex-none text-fg-muted" />{/if}
					<span class="whitespace-nowrap font-medium">{agentName}</span>
					{#if doing}<span class="whitespace-nowrap text-small text-fg-muted" data-chat-doing>{doing.word}</span>{/if}
					{#if unread}<span class="flex-none rounded-full bg-accent px-1.5 text-small font-medium text-accent-contrast" data-chat-unread>{unread}</span>{/if}
				</button>
			</div>
		</div>
	{/if}
</div>
{/if}
