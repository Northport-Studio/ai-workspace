<script lang="ts">
	/*
	 * The Mods page after the folds (O35): the mods that stay, and the ones that are part of a core app now, each with
	 * where it went and no switch. And the checklist mod's view (O39) as an item tab draws it. Fixtures only.
	 */
	import { ViewRenderer, type ViewHost } from "@yard/shared/ui";
	import ModsPage from "#lib/mods/list/ModsPage.svelte";
	import { ModsListState } from "#lib/mods/list/mods-list.svelte.ts";
	import { CHECKLIST_ITEMS, CHECKLIST_VIEW, FOLD_MODS } from "./ModsFoldData.ts";

	let { kind = "ModsPage", selected = "", state = "ready" }: { kind?: string; selected?: string; state?: string } = $props();

	function listModel(): ModsListState {
		const list = new ModsListState("ws_demo");
		list.mods = FOLD_MODS;
		list.allBuiltIn = true;
		list.loading = false;
		return list;
	}
	const list = $derived(kind === "ModsPage" ? listModel() : null);
	const picked = $derived(list?.find(selected || null) ?? null);

	const host: ViewHost = { onaction: () => {} };
	const items = $derived(state === "empty" ? [] : CHECKLIST_ITEMS);
	const scope = $derived({ items: items.filter((i) => i.components.Status.data.state === "todo"), all: items, prefs: { show: ["todo"] }, $project: { id: "ACME" } });
</script>

{#if list}
	<div class="mods-fold-story" data-mods-fold-story>
		<ModsPage {list} orgName="Northport" projectName="Shop" base="/north/ACME" canEdit selected={picked} picked={Boolean(picked)} addHref="/north/ACME/mods?add=github" making={null} canOrg={false} onmake={() => {}} onmakeclose={() => {}} onselect={() => {}} oncatalog={() => {}} />
	</div>
{:else}
	<div class="p-card checklist-story" data-checklist-story={state}>
		<ViewRenderer view={CHECKLIST_VIEW} {scope} {host} />
	</div>
{/if}

<style>
	.mods-fold-story {
		display: flex;
		height: 860px;
		min-width: 0;
		background: var(--bg);
	}
	.checklist-story {
		width: 560px;
		max-width: 100%;
		padding: var(--s4);
	}
</style>
