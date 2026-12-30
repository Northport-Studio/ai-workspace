<script lang="ts">
	import InsightsPage from "../../../../../../mods/insights/lib/InsightsPage.svelte";
	import { InsightsState } from "../../../../../../mods/insights/lib/insights.svelte.ts";
	import { WorkspaceMonitors } from "#lib/monitors/store.svelte.ts";
	import { MonitorsViewState } from "#lib/monitors/view.svelte.ts";
	import { SOURCES, STATS } from "./InsightsData.ts";

	/* The Insights mod's page (O37) drawn from fixtures: the models are made and filled here, never started, so nothing is fetched. */
	let { state = "loaded", edit = true }: { state?: string; edit?: boolean } = $props();

	const noop = () => {};

	function model(): InsightsState {
		const insights = new InsightsState({ workspaceId: "ws_story_insights", canEdit: () => edit, toast: noop });
		if (state === "loading") return insights;
		insights.loaded = true;
		insights.sourcesLoaded = true;
		if (state === "no-source") return insights;
		insights.sources = SOURCES;
		if (state === "no-stat") return insights;
		insights.stats = STATS;
		return insights;
	}

	const insights = $derived(model());
	const sources = new MonitorsViewState(new WorkspaceMonitors("ws_story_insights"), noop);
</script>

<div class="ins-story">
	<InsightsPage {insights} {sources} canManage={edit} runnerOnline toast={noop} />
</div>

<style>
	.ins-story {
		display: flex;
		flex-direction: column;
		align-self: stretch;
		width: 100%;
		height: 100%;
		min-height: 0;
	}
</style>
