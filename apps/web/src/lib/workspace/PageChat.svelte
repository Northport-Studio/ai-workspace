<script lang="ts">
	/*
	 * The chat of a page that has one (a project, a canvas, an investigation, Insights), until the project page's own
	 * chat pane replaces it: a column at the right of the page on a wide window, its left edge resizing it; a button
	 * under the page and a sheet over it on a narrow one and a phone. Asked for on another page (a question from Home), it
	 * comes up there and can be put away. Closed, the chat keeps loading and following its agent behind it.
	 */
	import { untrack } from "svelte";
	import { formatKeys, hotkeys } from "#lib/hotkeys.svelte.ts";
	import { Icon, IconButton, ResizeHandle, Sheet } from "@yard/shared/ui";
	import { CHAT_DOCK, chatDockWidth, type WorkspaceLayout } from "#lib/state/layout.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { ChatPin } from "./chat-pin.ts";
	import ChatSidebar from "./ChatSidebar.svelte";

	interface Props {
		session: WorkspaceSession;
		layout: WorkspaceLayout;
		/** The row it shares with the page. */
		rowWidth: number;
		/** A column beside the page (a wide window) instead of a sheet over it. */
		docked: boolean;
		/** The page has a chat of its own: a canvas's, or one pinned by the page. Without one it shows only when asked for. */
		has: boolean;
		place?: string;
		pin?: ChatPin | null;
		/** What a phone's chat field invites. */
		prompt?: string;
	}

	let { session, layout, rowWidth, docked, has, place, pin = null, prompt = "Ask the project agent" }: Props = $props();

	const pinContext = $derived(pin?.context ?? null);
	const pinTab = $derived(pinContext ? session.chatPinTab : "chat");
	$effect(() => {
		if (!pinContext && session.chatPinTab !== "chat") session.chatPinTab = "chat";
	});

	const KEYS = "Mod+Shift+J";
	const shortcut = formatKeys(KEYS);
	const COLLAPSE_KEYS = "Mod+Shift+B";
	const collapseShortcut = formatKeys(COLLAPSE_KEYS);
	const shownHere = $derived(has || layout.chatAsked);
	const minimised = $derived(layout.chat === "minimised" || !shownHere);
	const collapsible = $derived(docked && !pin && !minimised);
	$effect(() =>
		hotkeys.register([
			{ keys: KEYS, label: "Put away or open the chat", group: "Workspace", whileTyping: true, when: () => has || layout.chatAsked, run: () => layout.toggleChat() },
			{ keys: COLLAPSE_KEYS, label: "Collapse or show the chat column", group: "Workspace", when: () => collapsible, run: () => layout.toggleChatCollapsed() },
		]),
	);

	const width = $derived(chatDockWidth(rowWidth, layout.chatSize));
	const maxWidth = $derived(chatDockWidth(rowWidth, { dockWidth: CHAT_DOCK.max }));
	let origin = 0;

	// ── The button that opens it, where it is not a column ──────────────
	const tabs = $derived(session.chatTabs);
	const open = $derived(!minimised);
	const agentName = $derived(session.chatScope ? "Project agent" : session.chatCanvasId ? "Sheet agent" : "Agent");
	const running = $derived(!!session.chat?.running);
	const doing = $derived(!session.chat ? null : session.chat.openQuestions ? { word: "Waiting for your answer", said: "is waiting for your answer" } : running ? { word: "Working", said: "is working" } : { word: "Ready", said: "is ready" });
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

{#snippet edge()}
	<ResizeHandle direction="horizontal" overlay class="absolute inset-y-0 left-0 w-[5px]" label="Resize chat width" value={width} min={CHAT_DOCK.min} max={maxWidth} title="Drag to resize, double-click to reset" data={{ "data-chat-resize": "left" }} ondragstart={() => (origin = width)} ondrag={(dx) => layout.resizeChat(Math.max(CHAT_DOCK.min, Math.min(origin - dx, maxWidth)))} ondragend={() => layout.endChatResize()} onreset={() => layout.resetChatSize()} />
{/snippet}

{#snippet pinTabs(closable = false)}
	{#if pinContext}
		<div class="flex h-10 flex-none items-stretch gap-1 border-b border-line px-2" role="tablist" aria-label="Chat and context" data-chat-pin-tabs>
			{#each [{ id: "chat" as const, label: "Chat" }, { id: "context" as const, label: `Context ${pinContext?.count ?? 0}` }] as tab (tab.id)}
				<button type="button" role="tab" aria-selected={pinTab === tab.id} class={["relative flex items-center border-none bg-transparent px-3 text-body", pinTab === tab.id ? "font-semibold text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent-text" : "text-fg-muted hover:text-fg"]} data-chat-pin-tab={tab.id} onclick={() => (session.chatPinTab = tab.id)}>{tab.label}</button>
			{/each}
			{#if closable && pinTab === "context"}<span class="flex-1"></span><span class="flex items-center"><IconButton label="Close" size={44} onclick={() => layout.setChat("minimised")}><Icon name="close" size={20} /></IconButton></span>{/if}
		</div>
	{/if}
{/snippet}

{#if minimised}
	<ChatSidebar {session} {shortcut} headless onminimise={() => layout.setChat("minimised")} />
{/if}

{#if minimised && has}
	{#if viewport.phone}
		<div class="flex flex-none items-stretch border-t border-line bg-bg px-3 py-1.5" data-chat-window="minimised" data-chat-bar-phone>
			<div class="flex min-w-0 flex-1 items-stretch" data-chat-bar data-chat-status={session.chat?.status} data-chat-id={tabs.selectedId ?? undefined}>
				<button type="button" aria-label={`Open chat: ${agentName}${doing ? ` ${doing.said}` : ""}${unread ? `, ${unread} unread` : ""}`} class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-left text-body text-fg-muted" data-chat-running={running || undefined} data-chat-field onclick={() => layout.setChat("open")}>
					{#if running}<span class="size-2 flex-none rounded-full bg-accent-text" aria-hidden="true" data-chat-live></span>{:else}<Icon name="chat" size={16} class="flex-none" />{/if}
					<span class="min-w-0 flex-1 truncate">{running ? "The agent is working" : doing?.word === "Waiting for your answer" ? doing.word : prompt}</span>
					{#if unread}<span class="flex-none rounded-full bg-accent px-1.5 text-small font-medium text-accent-contrast" data-chat-unread>{unread}</span>{/if}
				</button>
			</div>
		</div>
	{:else if !docked || !pin}
		<div class="absolute bottom-3 right-3 z-20 flex flex-none items-stretch" data-canvas-dock data-chat-window="minimised">
			<div class="flex flex-none items-stretch" data-chat-bar data-chat-status={session.chat?.status} data-chat-id={tabs.selectedId ?? undefined}>
				<button type="button" aria-label={`Open chat: ${agentName}${doing ? ` ${doing.said}` : ""}${unread ? `, ${unread} unread` : ""}`} class="flex h-9 flex-none items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-body text-fg shadow-overlay transition-colors duration-150 hover:bg-surface-hover" data-chat-running={running || undefined} data-tip={`Open chat (${shortcut})`} onclick={() => layout.setChat("open")}>
					{#if running}<span class="size-2 flex-none rounded-full bg-accent-text" aria-hidden="true" data-chat-live></span>{:else}<Icon name="chat" size={16} class="flex-none text-fg-muted" />{/if}
					<span class="whitespace-nowrap font-medium">{agentName}</span>
					{#if doing}<span class="whitespace-nowrap text-small text-fg-muted" data-chat-doing>{doing.word}</span>{/if}
					{#if unread}<span class="flex-none rounded-full bg-accent px-1.5 text-small font-medium text-accent-contrast" data-chat-unread>{unread}</span>{/if}
				</button>
			</div>
		</div>
	{/if}
{:else if !minimised && !docked}
	<Sheet title={agentName} bare data={{ "data-chat-sheet": "", "data-chat-window": "open" }} onclose={() => layout.setChat("minimised")}>
		{@render pinTabs(true)}
		<div class={["flex min-h-0 flex-1 flex-col", pinTab === "context" && "hidden"]}><ChatSidebar {session} {shortcut} {place} {pin} sheet onminimise={() => layout.setChat("minimised")} /></div>
		{#if pinContext && pinTab === "context"}<div class="min-h-0 flex-1 overflow-y-auto" data-chat-pin-context>{@render pinContext?.body()}</div>{/if}
	</Sheet>
{:else if !minimised && pin}
	<aside aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-bg" style="width:{width}px" data-chat-window="open" data-chat-docked data-chat-pinned>
		{@render pinTabs()}
		<div class={["flex min-h-0 flex-1 flex-col", pinTab === "context" && "hidden"]}><ChatSidebar {session} {shortcut} {place} {pin} fixed onminimise={() => {}} /></div>
		{#if pinContext && pinTab === "context"}<div class="min-h-0 flex-1 overflow-y-auto" data-chat-pin-context>{@render pinContext?.body()}</div>{/if}
		{@render edge()}
	</aside>
{:else if !minimised && layout.chatCollapsed}
	<aside aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-bg" data-chat-window="collapsed" data-chat-docked>
		<ChatSidebar {session} {shortcut} {place} collapsed {collapseShortcut} oncollapse={(collapsed) => layout.setChatCollapsed(collapsed)} onminimise={() => layout.setChat("minimised")} />
	</aside>
{:else if !minimised}
	<aside aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-bg" style="width:{width}px" data-chat-window="open" data-chat-docked>
		<ChatSidebar {session} {shortcut} {place} {collapseShortcut} oncollapse={(collapsed) => layout.setChatCollapsed(collapsed)} onminimise={() => layout.setChat("minimised")} />
		{@render edge()}
	</aside>
{/if}
