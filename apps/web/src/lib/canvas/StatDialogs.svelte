<script lang="ts">
	/*
	 * What the stats of a tab open over the board: the "Add a stat" form (hanging from the Add button, a sheet on a
	 * phone), "Change the question", a block's "Show as" and "Refresh" menus, and "Connect a database".
	 */
	import { untrack } from "svelte";
	import { Menu, MenuItem, Modal, Popover, StatForm, STAT_SHOW_AS } from "@yard/shared/ui";
	import MonitorDialogs from "#lib/monitors/MonitorDialogs.svelte";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { MonitorsViewState } from "#lib/monitors/view.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { CanvasState } from "./canvas.svelte.ts";
	import { STAT_REFRESH } from "./stat-blocks.svelte.ts";

	interface Props {
		canvas: CanvasState;
	}

	let { canvas }: Props = $props();

	const stats = $derived(canvas.stats);
	const form = $derived(stats.form);
	/** The Add button the form hangs from; without it (a phone, the canvas menu, a stat that exists) it is a dialog. */
	const anchor = $derived(form && !form.blockId && !form.at && !viewport.phone ? document.querySelector<HTMLElement>("[data-view='canvas'] [data-tool='add']") : null);

	// "Connect a database": the dialog of the Monitors view, which seals the address.
	const sources = $derived(new MonitorsViewState(monitorsOf(canvas.host.workspaceId), (text, tone) => canvas.host.toast(text, tone)));
	$effect(() => {
		if (!stats.connecting) return;
		untrack(() => sources.open("source"));
	});
	$effect(() => {
		// The dialog closed, with a database or without one: the form reads the list again and takes the new one.
		if (sources.dialog || !stats.connecting) return;
		untrack(() => void stats.connected(sources.connected));
	});

	function close() {
		// A press on the database list (drawn outside the form) is not a press away from the form.
		if (document.querySelector("[role='listbox']") || stats.connecting) return;
		stats.closeForm();
	}

	const menuBlock = $derived.by(() => {
		const block = stats.menu ? canvas.byId.get(stats.menu.blockId) : undefined;
		return block?.type === "stat" ? block : null;
	});
</script>

{#snippet fields()}
	{#if form}
		<StatForm
			heading={form.blockId ? "Change the question" : "Add a stat"}
			sources={stats.sources.map((source) => ({ id: source.id, name: source.name }))}
			loading={!stats.sourcesLoaded}
			sourceId={form.sourceId}
			question={form.question}
			showAs={form.showAs}
			fixedSource={!!form.blockId}
			busy={form.busy}
			error={form.error}
			onsource={(sourceId) => stats.setForm({ sourceId })}
			onquestion={(question) => stats.setForm({ question })}
			onshowas={(showAs) => stats.setForm({ showAs })}
			onconnect={() => stats.connect()}
			onsubmit={() => void stats.submit()}
		/>
	{/if}
{/snippet}

{#if form && !stats.connecting}
	{#if anchor}
		<Popover {anchor} placement="bottom-start" width={366} padding={12} gap={10} label="Add a stat" onclose={close}>
			<div class="p-1" data-add-stat>{@render fields()}</div>
		</Popover>
	{:else}
		<Modal width={420} label={form.blockId ? "Change the question" : "Add a stat"} sheet onclose={() => stats.closeForm()} data-add-stat-dialog="">
			<div class="p-5" data-add-stat>{@render fields()}</div>
		</Modal>
	{/if}
{/if}

{#if stats.menu && menuBlock}
	{@const block = menuBlock}
	{@const card = stats.cardOf(block)}
	<Menu anchor={stats.menu.anchor} placement="bottom-start" width={220} label={stats.menu.kind === "viz" ? "Show as" : "Refresh"} onclose={() => (stats.menu = null)}>
		{#if stats.menu.kind === "viz"}
			{#each STAT_SHOW_AS as option (option.value)}
				<MenuItem checked={(block.viz === "bar" ? "line" : (block.viz ?? "")) === option.value} onselect={() => stats.setViz(block, option.value || undefined)}><span data-stat-viz={option.value || "auto"}>{option.label}</span></MenuItem>
			{/each}
		{:else}
			{#each STAT_REFRESH as option (option.label)}
				<MenuItem checked={(card?.refreshMinutes ?? null) === option.minutes} onselect={() => void stats.setRefresh(block, option.minutes)}><span data-stat-refresh={option.minutes ?? "manual"}>{option.label}</span></MenuItem>
			{/each}
		{/if}
	</Menu>
{/if}

<MonitorDialogs view={sources} oncreated={() => {}} />
