<script lang="ts">
	/*
	 * The head of a canvas opened as a page of its own (the workspace's canvas, or an investigation's tab): its name,
	 * how many items it gathers, and its menu (Run all stats again).
	 */
	import { Button, Icon, IconButton, Menu, MenuItem } from "@yard/shared/ui";
	import { tabName } from "#lib/format/sheets.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** The workspace's address. */
		base: string;
		/** A phone: the name and the menu only. */
		compact?: boolean;
	}

	let { session, compact = false }: Props = $props();

	const sheet = $derived(session.sheet);
	const name = $derived(sheet ? tabName(sheet) : "Canvas");
	const count = $derived(session.tabBlockCount);
	const stats = $derived(session.canEdit && !!session.openTab?.runStats && !!session.openTab.blocks().some((block) => block.type === "stat"));

	let menu = $state<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element
</script>

<div class={["flex h-full min-w-0 flex-1 items-center", compact ? "gap-2 pl-1" : "gap-3"]} data-canvas-head={sheet?.id ?? ""}>
	<h1 class={["m-0 min-w-[48px] truncate font-bold text-fg", compact ? "text-(length:--text-md)/(--lh)" : "text-h2"]} title={name} data-canvas-name>{name}</h1>
	{#if count !== undefined && !compact}
		<span class="flex-none whitespace-nowrap text-(length:--text-sm)/(--lh) text-(--text-2)" data-canvas-count>{count === 1 ? "1 item" : `${count} items`}</span>
	{/if}
	<span class="flex-1"></span>
	{#if !compact && session.canEdit}
		<!-- Open to everyone in the workspace: Share is the workspace's Share dialog (who has access, invite, the link). -->
		<span class="flex-none" data-canvas-share><Button title="Everyone in the workspace can open this canvas: invite people to the workspace" onclick={() => session.openShare()}><Icon name="users" size={16} />Share</Button></span>
	{/if}
	{#if stats}
		<IconButton label="More canvas actions" variant={compact ? "bare" : "outline"} size={compact ? 44 : 36} haspopup="menu" expanded={!!menu} onclick={(event) => (menu = menu ? null : (event.currentTarget as HTMLElement))} data-canvas-menu-button><Icon name="ellipsis" size={16} /></IconButton>
	{/if}
</div>

{#if menu}
	<Menu anchor={menu} placement="bottom-end" width={210} label="Canvas {name}" onclose={() => (menu = null)}>
		<MenuItem onselect={() => ((menu = null), session.openTab?.runStats?.())}><span data-canvas-command="run-stats">Run all stats again</span></MenuItem>
	</Menu>
{/if}
