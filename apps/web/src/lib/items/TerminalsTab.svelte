<script lang="ts">
	/*
	 * The Terminals tab (step W18): the box's use on top, then the item's terminals as tabs (+ opens one, × closes
	 * one) over the one shown. The list is the page's system (`TerminalList`); it is read when the tab first shows.
	 */
	import { EmptyState, Icon, IconButton, TabBar } from "@yard/shared/ui";
	import Terminal from "#lib/terminal/Terminal.svelte";
	import type { TerminalList } from "#lib/terminal/list.svelte.ts";
	import BoxPanel from "./BoxPanel.svelte";
	import type { BoxUsage } from "./item.svelte.ts";

	interface Props {
		terminals: TerminalList | null;
		box: BoxUsage | null;
		boxLoaded: boolean;
		onerror?: (text: string) => void;
	}

	let { terminals, box, boxLoaded, onerror }: Props = $props();

	$effect(() => {
		void terminals?.load();
	});

	async function add() {
		const error = await terminals?.add();
		if (error) onerror?.(error);
	}
</script>

<div class="terminals" data-item-terminals>
	<BoxPanel {box} loaded={boxLoaded} />
	{#if !terminals}
		<EmptyState size="page" class="flex-1" title="No box" icon="square-terminal">This item has no box of its own to open a terminal in.</EmptyState>
	{:else}
		<TabBar items={terminals.tabs.map((t) => ({ value: t.key, label: t.title, icon: t.agent ? "bot" : "terminal" }))} value={terminals.active ?? ""} label="Terminals" onchange={(key) => (terminals.active = key)}>
			{#snippet trailing()}
				{#if terminals.current && terminals.closable(terminals.current)}
					{@const key = terminals.current.key}
					<IconButton label="Close this terminal" size={24} onclick={() => void terminals.close(key)}><Icon name="x" class="p-i" /></IconButton>
				{/if}
				<IconButton label="New terminal" size={24} disabled={terminals.adding} onclick={() => void add()} data-terminal-add><Icon name="plus" class="p-i" /></IconButton>
			{/snippet}
		</TabBar>
		<div class="screens">
			{#each terminals.tabs as tab (tab.key)}
				<div class="screen" class:shown={tab.key === terminals.active}>
					<Terminal workspaceId={terminals.workspaceId} container={tab.container ?? terminals.container} terminalId={() => terminals.idFor(tab.key)} active={tab.key === terminals.active} agent={!!tab.agent} />
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.terminals {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	.screens {
		position: relative;
		flex: 1;
		min-height: 320px;
	}
	.screen {
		position: absolute;
		inset: 0;
		visibility: hidden;
	}
	.screen.shown {
		visibility: visible;
	}
</style>
