<script lang="ts">
	/*
	 * The chat of a page that has one (a project, a canvas, an investigation, Insights), until the project page's own
	 * chat pane replaces it: a column at the right of the page on a wide window, its left edge resizing it; a button
	 * under the page and a sheet over it on a narrow one and a phone. A canvas tab's is a box floating at the bottom right,
	 * over the canvas, opened and closed from the button in that corner. Asked for on another page (a question from Home), it
	 * comes up there and can be put away. Closed, the chat keeps loading and following its agent behind it.
	 */
	import { tick } from "svelte";
	import { Icon, IconButton, ResizeHandle, Sheet } from "@yard/shared/ui";
	import ChatPanel from "#lib/chat/ChatPanel.svelte";
	import PaneHost from "./PaneHost.svelte";
	import { pageChat, type PageChatProps } from "./page-chat.svelte.ts";

	let props: PageChatProps = $props();
	const view = pageChat(() => props);
	const { docked, floating = false, has, place, pin = null, prompt = "Ask the project agent" } = $derived(props);
	const session = $derived(view.session);
	const layout = $derived(view.layout);
	const pinContext = $derived(view.pinContext);
	const pinTab = $derived(view.pinTab);
	const minimised = $derived(view.minimised);
	const running = $derived(view.running);
	const doing = $derived(view.doing);
	const unread = $derived(view.unread);
	const agentName = $derived(view.agentName);
	const tabs = $derived(view.tabs);
	const width = $derived(view.width);
	const { shortcut, collapseShortcut } = view;

	// ── The floating box ──────────────────────────────────────────────
	let box = $state<HTMLElement>(); // ui-state: the box's element
	let corner = $state<HTMLElement>(); // ui-state: the corner's element
	const boxOpen = $derived(floating && !minimised);
	// Opened (not when the page loads with it open): its composer takes the focus. Closed from inside it: the button that opens it again does.
	let wasOpen: boolean | null = null;
	$effect(() => {
		const open = boxOpen;
		const before = wasOpen;
		wasOpen = open;
		if (before === null || before === open) return;
		const hadFocus = !open && !!box && box.contains(document.activeElement);
		void tick().then(() => {
			if (open) box?.querySelector<HTMLElement>("[data-chat-composer-area] textarea, [data-chat-composer-area] [role='textbox']")?.focus();
			else if (hadFocus || document.activeElement === document.body) corner?.querySelector<HTMLElement>("button")?.focus();
		});
	});
	/** Escape in the box closes it, unless something in it (a menu, a picker) used the key. */
	function boxKeys(event: KeyboardEvent) {
		if (event.key !== "Escape" || event.defaultPrevented) return;
		event.preventDefault();
		closeBox();
	}
	function closeBox() {
		if (box?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
		layout.setChat("minimised");
		void tick().then(() => corner?.querySelector<HTMLElement>("button")?.focus());
	}
</script>

{#snippet edge()}
	<ResizeHandle direction="horizontal" overlay class="absolute inset-y-0 left-0 w-[5px]" label="Resize chat width" value={width} min={view.min} max={view.maxWidth} title="Drag to resize, double-click to reset" data={{ "data-chat-resize": "left" }} ondragstart={() => view.startResize()} ondrag={(dx) => view.resize(dx)} ondragend={() => layout.endChatResize()} onreset={() => layout.resetChatSize()} />
{/snippet}

{#snippet pinTabs(closable = false)}
	{#if pinContext}
		<div class="flex h-10 flex-none items-stretch gap-1 border-b border-line px-2" role="tablist" aria-label="Chat and context" data-chat-pin-tabs>
			{#each [{ id: "chat" as const, label: "Chat" }, { id: "context" as const, label: `Context ${pinContext?.count ?? 0}` }] as tab (tab.id)}
				<button type="button" role="tab" aria-selected={pinTab === tab.id} class={["relative flex items-center border-none bg-transparent px-3 text-(length:--text-md)/(--lh)", pinTab === tab.id ? "font-semibold text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent-text" : "text-(--text-2) hover:text-fg"]} data-chat-pin-tab={tab.id} onclick={() => (session.chatPinTab = tab.id)}>{tab.label}</button>
			{/each}
			{#if closable && pinTab === "context"}<span class="flex-1"></span><span class="flex items-center"><IconButton label="Close" size={44} onclick={() => layout.setChat("minimised")}><Icon name="x" size={20} /></IconButton></span>{/if}
		</div>
	{/if}
{/snippet}

{#if pin?.project && pin.inline}
	<!-- The page draws its chat itself. -->
{:else if pin?.project}
	<!-- A project: the right of the page, its chat always there; on a phone or with the work put away it is the whole row. -->
	{#if docked || pin.fill}
		<aside aria-label="Chat" class={["relative flex min-h-0 flex-col bg-bg", pin.fill ? "min-w-0 flex-1" : "flex-none border-l border-line"]} style={pin.fill ? undefined : `width:${width}px`} data-chat-window="open" data-chat-docked data-chat-pinned data-chat-side="right" data-chat-big={pin.big ? "" : undefined}>
			{#if pin.pane}
				<PaneHost pane={pin.pane}><ChatPanel {session} {shortcut} {place} {pin} fixed onminimise={() => {}} /></PaneHost>
			{:else}
				<ChatPanel {session} {shortcut} {place} {pin} fixed onminimise={() => {}} />
			{/if}
			{#if !pin.fill}{@render edge()}{/if}
		</aside>
	{:else}
		<ChatPanel {session} {shortcut} headless onminimise={() => {}} />
	{/if}
{:else if minimised}
	<ChatPanel {session} {shortcut} headless onminimise={() => layout.setChat("minimised")} />
{/if}

{#if pin?.project}
	<!-- Drawn above. -->
{:else if minimised && has}
	{#if view.phone}
		<div class="flex flex-none items-stretch border-t border-line bg-bg px-3 py-1.5" data-chat-window="minimised" data-chat-bar-phone>
			<div class="flex min-w-0 flex-1 items-stretch" data-chat-bar data-chat-status={session.chat?.status} data-chat-id={tabs.selectedId ?? undefined}>
				<button type="button" aria-label={`Open chat: ${agentName}${doing ? ` ${doing.said}` : ""}${unread ? `, ${unread} unread` : ""}`} class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-left text-(length:--text-md)/(--lh) text-(--text-2)" data-chat-running={running || undefined} data-chat-field onclick={() => layout.setChat("open")}>
					{#if running}<span class="size-2 flex-none rounded-full bg-accent-text" aria-hidden="true" data-chat-live></span>{:else}<Icon name="message-square" size={16} class="flex-none" />{/if}
					<span class="min-w-0 flex-1 truncate">{running ? "The agent is working" : doing?.word === "Waiting for your answer" ? doing.word : prompt}</span>
					{#if unread}<span class="flex-none rounded-full bg-accent px-1.5 text-(length:--text-sm)/(--lh) font-medium text-accent-contrast" data-chat-unread>{unread}</span>{/if}
				</button>
			</div>
		</div>
	{:else if floating || !docked || !pin}
		<div class="absolute bottom-3 right-3 z-20 flex flex-none items-stretch" bind:this={corner} data-canvas-dock data-chat-window="minimised">
			<div class="flex flex-none items-stretch" data-chat-bar data-chat-status={session.chat?.status} data-chat-id={tabs.selectedId ?? undefined}>
				<button type="button" aria-label={`Open chat: ${agentName}${doing ? ` ${doing.said}` : ""}${unread ? `, ${unread} unread` : ""}`} class="flex h-9 flex-none items-center gap-1.5 rounded-(--r-2) border border-line bg-(--panel) px-2.5 text-(length:--text-md)/(--lh) text-fg shadow-overlay transition-colors duration-150 hover:bg-(--hover)" data-chat-running={running || undefined} data-tip={`Open chat (${shortcut})`} onclick={() => layout.setChat("open")}>
					{#if running}<span class="size-2 flex-none rounded-full bg-accent-text" aria-hidden="true" data-chat-live></span>{:else}<Icon name="message-square" size={16} class="flex-none text-(--text-2)" />{/if}
					<span class="whitespace-nowrap font-medium">{agentName}</span>
					{#if doing}<span class="whitespace-nowrap text-(length:--text-sm)/(--lh) text-(--text-2)" data-chat-doing>{doing.word}</span>{/if}
					{#if unread}<span class="flex-none rounded-full bg-accent px-1.5 text-(length:--text-sm)/(--lh) font-medium text-accent-contrast" data-chat-unread>{unread}</span>{/if}
				</button>
			</div>
		</div>
	{/if}
{:else if !minimised && floating}
	<!-- A canvas tab: a box at the bottom right, over the canvas, which keeps the whole row. Its left edge resizes it. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<aside aria-label="Chat" bind:this={box} class="absolute z-30 flex min-h-0 flex-col overflow-hidden rounded-(--r-3) border border-line bg-bg shadow-overlay" style="right:{view.gap}px;width:{width}px;height:{view.floatHeight}px" data-chat-window="open" data-chat-floating onkeydown={boxKeys}>
		{@render pinTabs(true)}
		<div class={["flex min-h-0 flex-1 flex-col", pinTab === "context" && "hidden"]}><ChatPanel {session} {shortcut} {place} {pin} onminimise={closeBox} /></div>
		{#if pinContext && pinTab === "context"}<div class="min-h-0 flex-1 overflow-y-auto" data-chat-pin-context>{@render pinContext?.body()}</div>{/if}
		{@render edge()}
	</aside>
{:else if !minimised && !docked}
	<Sheet title={agentName} bare data={{ "data-chat-sheet": "", "data-chat-window": "open" }} onclose={() => layout.setChat("minimised")}>
		{@render pinTabs(true)}
		<div class={["flex min-h-0 flex-1 flex-col", pinTab === "context" && "hidden"]}><ChatPanel {session} {shortcut} {place} {pin} sheet onminimise={() => layout.setChat("minimised")} /></div>
		{#if pinContext && pinTab === "context"}<div class="min-h-0 flex-1 overflow-y-auto" data-chat-pin-context>{@render pinContext?.body()}</div>{/if}
	</Sheet>
{:else if !minimised && pin}
	<aside aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-bg" style="width:{width}px" data-chat-window="open" data-chat-docked data-chat-pinned>
		{@render pinTabs()}
		<div class={["flex min-h-0 flex-1 flex-col", pinTab === "context" && "hidden"]}><ChatPanel {session} {shortcut} {place} {pin} fixed onminimise={() => {}} /></div>
		{#if pinContext && pinTab === "context"}<div class="min-h-0 flex-1 overflow-y-auto" data-chat-pin-context>{@render pinContext?.body()}</div>{/if}
		{@render edge()}
	</aside>
{:else if !minimised && layout.chatCollapsed}
	<aside aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-bg" data-chat-window="collapsed" data-chat-docked>
		<ChatPanel {session} {shortcut} {place} collapsed {collapseShortcut} oncollapse={(collapsed) => layout.setChatCollapsed(collapsed)} onminimise={() => layout.setChat("minimised")} />
	</aside>
{:else if !minimised}
	<aside aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-bg" style="width:{width}px" data-chat-window="open" data-chat-docked>
		<ChatPanel {session} {shortcut} {place} {collapseShortcut} oncollapse={(collapsed) => layout.setChatCollapsed(collapsed)} onminimise={() => layout.setChat("minimised")} />
		{@render edge()}
	</aside>
{/if}

<style>
	/* The floating box stands 12px over the bottom of the page, and over the board's strip of tabs where the page has one (40px). It stays 12px under where the canvas starts (`--canvas-top`, set by the canvas: under a sheet's head, its Context row and the toolbar row; 48px, the toolbar row, until it is measured). */
	:global([data-content-frame] > [data-chat-floating]) {
		bottom: 12px;
		max-height: calc(100% - 24px - var(--canvas-top, 48px));
	}
	:global([data-content-frame]:has([data-board-dock]) > [data-chat-floating]) {
		bottom: 52px;
		max-height: calc(100% - 64px - var(--canvas-top, 48px));
	}
</style>
