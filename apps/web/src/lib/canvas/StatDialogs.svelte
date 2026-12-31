<script lang="ts">
	/*
	 * What the stats of a tab open over the board: the "Add a stat" form (hanging from the Add button, a sheet on a
	 * phone), "Change the question", a block's "Show as" and "Refresh" menus, and "Connect a database".
	 */
	import { Menu, MenuItem, StatForm, STAT_SHOW_AS } from "@yard/shared/ui";
	import StatFormHost from "./StatFormHost.svelte";
	import MonitorDialogs from "#lib/monitors/MonitorDialogs.svelte";
	import type { CanvasState } from "./canvas.svelte.ts";
	import { STAT_REFRESH } from "./stat-blocks.svelte.ts";
	import { STAT_ADD_BUTTON, statFormHangs } from "./stat-dialogs.ts";

	interface Props {
		canvas: CanvasState;
		phone: boolean;
	}

	let { canvas, phone }: Props = $props();

	const stats = $derived(canvas.stats);
	const form = $derived(stats.form);
	/** The Add button the form hangs from; without it (a phone, the canvas menu, a stat that exists) it is a dialog. */
	const anchor = $derived(statFormHangs(form, phone) ? document.querySelector<HTMLElement>(STAT_ADD_BUTTON) : null);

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
			heading={anchor ? (form.blockId ? "Change the question" : "Add a stat") : null}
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
	<StatFormHost {anchor} label={form.blockId ? "Change the question" : "Add a stat"} onclose={anchor ? close : () => stats.closeForm()}>{@render fields()}</StatFormHost>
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

<MonitorDialogs view={stats.database} oncreated={() => {}} />
