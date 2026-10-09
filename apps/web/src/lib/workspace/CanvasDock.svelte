<script lang="ts">
	/*
	 * The bottom bar under the canvas (40px, the full width of the content column), the same on every page of the
	 * workspace so the canvas above it keeps its height: the board tabs on the left, the chats on the right, one tab
	 * each, like a messenger's docked chats. A tab opens its chat as a panel standing on this bar's bottom edge; the
	 * panel's head then takes the tab's place and the other tabs sit to its left. Only one chat is open at a time.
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
		/** The board tabs, on the left. They scroll sideways when they do not fit; the chat tabs never do. */
		boards: Snippet;
		/** How much of the bar's right end the open chat panel stands on (its width and margins), 0 while it is a tab. */
		cover: number;
	}

	let { session, layout, boards, cover }: Props = $props();

	const tabs = $derived(session.chatTabs);
	const scope = $derived(session.chatScope);
	const open = $derived(layout.chat !== "minimised");
	const canAct = $derived(session.workspace?.role !== "viewer");
	const shortcut = formatKeys("Mod+Shift+J");
	const agentName = $derived(scope ? "Project agent" : "Workspace agent");
	/** What the agent of the chat shown is doing, said by its tab while the chat is minimised. */
	const doing = $derived(!session.chat ? "" : session.chat.openQuestions ? "is waiting for your answer" : session.chat.running ? "is working" : "is ready");

	$effect(() => {
		const current = tabs;
		untrack(() => {
			if (!current.loaded) void current.load();
		});
	});

	const items = $derived(
		tabs.ordered.map((entry) => {
			const mine = entry.owner?.id === session.user.id;
			const agent = scope ? "Project agent" : "Workspace agent";
			return { id: entry.id, label: mine ? (entry.title ?? agent) : (entry.owner?.name ?? "Someone"), title: mine ? `${agent}, ${entry.title ?? "new chat"}` : `${entry.owner?.name ?? "Someone"}'s chat${entry.title ? `, ${entry.title}` : ""}`, running: entry.status === "running", unread: tabs.unread(entry.id) };
		}),
	);
	/** While the panel is open its head is the selected chat's tab: the bar shows the others. */
	const shown = $derived(open && !viewport.phone ? items.filter((item) => item.id !== tabs.selectedId) : items);

	// What is on screen is read.
	$effect(() => {
		const id = tabs.selectedId;
		if (!open || !id) return;
		void tabs.chats.find((chat) => chat.id === id)?.messages;
		untrack(() => tabs.markSeen(id));
	});

	function pick(id: string) {
		// Another chat opens in the one panel: the one that was open goes back to its tab.
		if (open && tabs.selectedId === id) return layout.setChat("minimised");
		tabs.select(id);
		if (!open) layout.setChat("open");
	}

	async function newChat() {
		if (await tabs.create()) layout.setChat("open");
	}
</script>

<div class="relative flex h-10 flex-none items-stretch border-t border-line bg-bg" data-canvas-dock>
	<div class="flex min-w-0 flex-1 items-stretch overflow-x-auto" data-dock-boards>
		{@render boards()}
	</div>
	<!-- While the chat is minimised its tab is "the chat bar": it says what the agent is doing, and opens the chat. -->
	<div class="flex flex-none items-stretch gap-0.5 pl-2" style="padding-right:{Math.max(8, cover)}px" role="group" aria-label="Chats" data-dock-chats data-chat-window={open ? undefined : "minimised"} data-chat-bar-phone={viewport.phone || undefined}>
		{#each shown as item (item.id)}
			{@const selected = item.id === tabs.selectedId}
			{@const bar = selected && !open}
			<div class="flex flex-none items-stretch" data-chat-bar={bar || undefined} data-chat-status={bar ? session.chat?.status : undefined} data-chat-id={bar ? item.id : undefined}>
				<button
					type="button"
					aria-label={`${bar ? "Open chat: " : ""}${item.title}${item.running ? ", working" : ""}${item.unread ? `, ${item.unread} unread` : ""}`}
					class={["relative my-1 flex max-w-[180px] flex-none items-center gap-1.5 rounded-control border border-line px-2.5 text-body text-fg transition-colors duration-150", bar ? "bg-surface font-medium" : "bg-transparent hover:bg-surface-hover"]}
					data-dock-chat={item.id}
					data-chat-running={item.running || undefined}
					data-tip={viewport.phone ? undefined : bar ? `${item.title}: open (${shortcut})` : item.title}
					onclick={() => pick(item.id)}
				>
					{#if item.running}<span class="size-2 flex-none rounded-full bg-accent" aria-hidden="true" data-chat-live></span>{:else}<Icon name="chat" size={16} class="flex-none text-fg-muted" />{/if}
					{#if !viewport.phone}<span class="min-w-0 truncate">{item.label}</span>{/if}
					{#if bar}<span class="sr-only">{agentName} {doing}</span>{/if}
					{#if item.unread}<span class="flex-none rounded-full bg-accent px-1.5 text-small font-medium text-accent-contrast" data-chat-unread>{item.unread}</span>{/if}
				</button>
			</div>
		{/each}
		{#if canAct && tabs.loaded && !viewport.phone}
			<button type="button" class="my-1.5 grid w-8 flex-none place-items-center rounded-control text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg disabled:opacity-50" aria-label="New chat" data-tip="New chat" disabled={tabs.working} onclick={() => void newChat()} data-dock-chat-new>
				<Icon name="plus" size={16} />
			</button>
		{/if}
	</div>
</div>
