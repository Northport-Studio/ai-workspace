<script lang="ts">
	import { untrack } from "svelte";
	import { Menu, MenuDivider, MenuItem, TerminalFrame } from "@yard/shared/ui";
	import { MAC, TerminalSession } from "./session.svelte.ts";

	interface Props {
		workspaceId: string;
		/** Container slug, or null for the workspace's own terminal. */
		container: string | null;
		/** Which of the place's terminals to attach to; without it, the first one. */
		terminalId?: () => Promise<string>;
		/** The terminal is the visible tab: it is fitted and focused. */
		active: boolean;
		/** Takes the keyboard when it is shown. Not a panel that was left open and came back with the page. */
		takeFocus?: boolean;
		/** Always through the API, never straight to the runner (a sign-in's terminal). */
		relayOnly?: boolean;
		/** An agent's CLI (Claude Code, Codex): its TUI draws boxes and logos that need rows without gaps. */
		agent?: boolean;
		/** Text to type into the shell for the person (Run tests). A new object types it again. */
		send?: { text: string } | null;
	}

	let { workspaceId, container, terminalId, active, takeFocus = true, relayOnly = false, agent = false, send = null }: Props = $props();

	let session = $state.raw<TerminalSession | null>(null); // ui-state: the shell attached to this element, made and disposed with it
	let host = $state<HTMLDivElement>(); // ui-state: the element the terminal is mounted in

	// Props are re-read whenever anything behind them changes; these only change when the value does.
	const workspace = $derived(workspaceId);
	const slug = $derived(container);

	$effect(() => {
		const el = host;
		if (!el) return;
		const created = new TerminalSession(workspace, slug, untrack(() => terminalId), untrack(() => relayOnly), untrack(() => agent));
		session = created;
		untrack(() => void created.mount(el));
		return () => {
			created.dispose();
			session = null;
		};
	});

	/** Where the right-click menu hangs: the point that was pressed. */
	let menuAt = $state.raw<{ x: number; y: number } | null>(null); // ui-state: where the context menu opened
	let menuAnchor = $state<HTMLElement | null>(null); // ui-state: the context menu's anchor element
	const KEYS = MAC ? { copy: "⌘C", paste: "⌘V", all: "⌘A" } : { copy: "Ctrl+Shift+C", paste: "Ctrl+V", all: "" };

	function contextMenu(event: MouseEvent) {
		if (!session || session.message !== null) return;
		event.preventDefault();
		menuAt = { x: event.clientX, y: event.clientY };
	}

	function closeMenu() {
		menuAt = null;
		session?.focus();
	}

	// Typed once per request, into the shell attached now.
	let sent: { text: string } | null = null;
	$effect(() => {
		const request = send;
		if (!session || !request || request === sent) return;
		sent = request;
		session.type(request.text);
	});

	// Fit and focus once the shell is attached, and again whenever the tab is shown.
	$effect(() => {
		if (active && session && session.message === null) session.activate(takeFocus);
	});
</script>

{#snippet item(label: string, keys: string)}
	<span class="flex items-center justify-between gap-[18px]"><span>{label}</span>{#if keys}<span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{keys}</span>{/if}</span>
{/snippet}

<TerminalFrame message={session ? (session.message ?? undefined) : "Starting shell…"} notice={session?.notice ?? undefined} direct={session?.direct ?? false} onreconnect={session?.canReconnect ? () => session?.reconnect() : undefined}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div bind:this={host} class="min-h-0 w-full flex-1 overflow-hidden" data-terminal={container ?? "workspace"} oncontextmenu={contextMenu}></div>
</TerminalFrame>

{#if menuAt && session}
	{@const current = session}
	<span bind:this={menuAnchor} class="pointer-events-none fixed size-0" style="left:{menuAt.x}px;top:{menuAt.y}px" aria-hidden="true"></span>
	{#if menuAnchor}
		<Menu anchor={menuAnchor} placement="bottom-start" width={210} label="Terminal" onclose={closeMenu}>
			<MenuItem disabled={!current.hasSelection} onselect={() => void current.copy()}>{@render item("Copy", KEYS.copy)}</MenuItem>
			<MenuItem onselect={() => void current.paste()}>{@render item("Paste", KEYS.paste)}</MenuItem>
			<MenuItem onselect={() => current.selectAll()}>{@render item("Select all", KEYS.all)}</MenuItem>
			<MenuDivider />
			<MenuItem onselect={() => current.clear()}>{@render item("Clear", "")}</MenuItem>
		</Menu>
	{/if}
{/if}
