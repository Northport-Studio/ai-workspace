<script lang="ts">
	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { Icon, Menu, MenuItem, PhoneShell, Resize, StatusBar, StatusItem, type PhoneTab } from "@yard/shared/ui";
	import { SIDEBAR } from "./frame.svelte.ts";
	import { phoneMore, phoneTabs, placeById } from "./places.ts";
	import Rail from "./Rail.svelte";
	import type { ShellState } from "./shell.svelte.ts";
	import Sidebar from "./Sidebar.svelte";

	/**
	 * The app shell (plan F36, Pane's `.p-shell`): rail, sidebar, main, the right panel, the status bar and the bottom
	 * panel. Wide windows dock the sidebar (resizable, Mod+\ folds it); under 1100px it is a flyout over the main area
	 * from the rail; on a phone the frame is Pane's phone shell (tabs, More, the sidebar as a drawer).
	 *
	 * Mount points: `rightPanel` is the right panel's slot (a column of its own); `panes` draws the main body (the pane
	 * area), else `children` is drawn there directly; `bottom` is the bottom panel's host, under the body; `status`
	 * adds to the status bar.
	 */
	interface Props {
		shell: ShellState;
		pathname: string;
		/** Back to the classic chrome. */
		onclassic: () => void;
		children: Snippet;
		/** The main body as panes (`panes/PaneArea.svelte`), given what the page draws. */
		panes?: Snippet<[Snippet]>;
		/** The right panel's slot, and its width. */
		rightPanel?: Snippet;
		rightWidth?: number;
		/** The bottom panel's host (`bottom/BottomHost.svelte`). */
		bottom?: Snippet;
		/** More status bar items, on its right. */
		status?: Snippet;
		/** Inside a catalog frame: the height of its box, not the window's. */
		contained?: boolean;
	}

	let { shell, pathname, onclassic, children, panes, rightPanel, rightWidth = 360, bottom, status, contained = false }: Props = $props();

	const frame = $derived(shell.frame);
	const mode = $derived(frame.mode);
	const docked = $derived(frame.sidebarDocked);
	const statusRow = $derived(frame.statusBar);

	const columns = $derived([`48px`, docked ? `${frame.sidebarWidth}px` : null, `minmax(0, 1fr)`, rightPanel ? `${rightWidth}px` : null].filter(Boolean).join(" "));
	const areas = $derived.by(() => {
		const top = ["rail", docked ? "side" : null, "main", rightPanel ? "right" : null].filter(Boolean) as string[];
		const rows = [`"${top.join(" ")}"`];
		if (statusRow) rows.push(`"${top.map(() => "status").join(" ")}"`);
		return rows.join(" ");
	});
	const gridStyle = $derived(`grid-template-columns: ${columns}; grid-template-rows: ${statusRow ? "minmax(0, 1fr) 24px" : "minmax(0, 1fr)"}; grid-template-areas: ${areas};`);

	const title = $derived(placeById(shell.app ?? "home")?.label ?? "Yard");
	const tabs: PhoneTab[] = $derived([...phoneTabs().map((p) => ({ value: p.id, label: p.label, icon: p.icon })), { value: "more", label: "More", icon: "ellipsis" }]);
	// ui-state: the phone's More sheet is open
	let more = $state(false);
	// ui-state: the phone's More tab, the sheet's anchor
	let moreAnchor = $state<HTMLElement | null>(null);

	function tab(value: string) {
		if (value === "more") {
			more = true;
			return;
		}
		void goto(shell.hrefOf(value));
	}

	function keydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === "\\") {
			event.preventDefault();
			frame.toggleSidebar();
		}
	}
</script>

<svelte:window onkeydown={keydown} />

{#snippet body()}
	{#if panes}{@render panes(children)}{:else}{@render children()}{/if}
{/snippet}

{#snippet sidebar(style?: string)}
	<Sidebar {shell} {pathname} {onclassic} {style} />
{/snippet}

{#if mode === "phone"}
	<div class="phone" class:contained data-shell="phone">
		<PhoneShell {title} sub={shell.currentScope.name} {tabs} tab={shell.app ?? "home"} ontab={tab}>
			{#snippet leading()}
				<button type="button" class="p-ib" aria-label="Open the sidebar" aria-expanded={frame.flyout} onclick={() => (frame.flyout = true)}><Icon name="panel-left" class="p-i" /></button>
			{/snippet}
			<div class="phone-body" bind:this={moreAnchor}>{@render body()}</div>
		</PhoneShell>
		{#if frame.flyout}
			<button type="button" class="scrim" aria-label="Close the sidebar" onclick={() => (frame.flyout = false)}></button>
			<div class="drawer">{@render sidebar()}</div>
		{/if}
		{#if more}
			<Menu anchor={moreAnchor} placement="top-end" label="More" onclose={() => (more = false)}>
				{#each phoneMore() as place (place.id)}
					<MenuItem icon={place.icon} onselect={() => tab(place.id)}>{place.label}</MenuItem>
				{/each}
			</Menu>
		{/if}
	</div>
{:else}
	<div class={["p-shell", { contained }]} style={gridStyle} data-shell={mode}>
		<Rail {shell} dense={contained} />
		{#if docked}
			{@render sidebar()}
			<Resize class="side-resize" value={frame.sidebarWidth} min={SIDEBAR.min} max={SIDEBAR.max} label="Resize the sidebar" onChange={(px) => frame.setSidebarWidth(px)} onReset={() => frame.resetSidebarWidth()} />
		{/if}
		<main class="p-main" data-mount="main">
			<div class="p-main-body" data-mount="panes">{@render body()}</div>
			{#if bottom}<div class="bottom" data-mount="bottom">{@render bottom()}</div>{/if}
			{#if !docked && frame.flyout}
				<button type="button" class="scrim" aria-label="Close the sidebar" onclick={() => (frame.flyout = false)}></button>
				<div class="flyout">{@render sidebar(`width: ${frame.sidebarWidth}px`)}</div>
			{/if}
		</main>
		{#if rightPanel}<div class="right" data-mount="right">{@render rightPanel()}</div>{/if}
		{#if statusRow}
			<StatusBar>
				<StatusItem icon="layout-dashboard" label={shell.currentScope.name} />
				{#if shell.count("runs")}<StatusItem icon="loader-circle" label="{shell.count('runs')} running" />{/if}
				{#snippet right()}
					{@render status?.()}
					{#if !docked}<StatusItem icon="panel-left" label="Sidebar" onpress={() => frame.toggleSidebar()} />{/if}
				{/snippet}
			</StatusBar>
		{/if}
	</div>
{/if}

<style>
	:global(.side-resize) {
		grid-area: side;
		justify-self: end;
		height: 100%;
		z-index: 2;
		background: transparent;
	}
	.right {
		grid-area: right;
		min-width: 0;
		min-height: 0;
		display: flex;
		flex-direction: column;
		border-left: 1px solid var(--line);
		background: var(--panel);
	}
	.bottom {
		flex: none;
		min-height: 0;
	}
	.flyout {
		position: absolute;
		inset: 0 auto 0 0;
		z-index: 30;
		display: flex;
		box-shadow: var(--shadow-3);
	}
	.flyout :global(.p-sidebar) {
		height: 100%;
	}
	.scrim {
		position: absolute;
		inset: 0;
		z-index: 29;
		border: 0;
		padding: 0;
		background: var(--scrim);
	}
	.phone {
		position: relative;
		height: 100dvh;
		overflow: hidden;
	}
	.phone.contained {
		height: 100%;
	}
	.phone-body {
		min-height: 100%;
	}
	.drawer {
		position: absolute;
		inset: 0 auto 0 0;
		width: min(86%, 320px);
		z-index: 71;
		display: flex;
		box-shadow: var(--shadow-3);
	}
	.drawer :global(.p-sidebar) {
		flex: 1;
		height: 100%;
	}
	.phone .scrim {
		z-index: 70;
	}
</style>
