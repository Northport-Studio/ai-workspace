<script lang="ts">
	import StudioPage from "../../../../../../mods/studio/lib/StudioPage.svelte";
	import { StudioState } from "../../../../../../mods/studio/lib/studio.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { LibraryFilter, StudioTab } from "#lib/studio/studio.ts";
	import { BRIEF, ENTITIES, PROJECTS } from "./StudioData.ts";

	/*
	 * The Studio page (O36) on each tab, drawn from fixtures: nothing is fetched. A minimal session stands in for the
	 * workspace's: the page only pins its chat, asks for file URLs (none, so posters draw their tinted tile) and reads
	 * the projects.
	 */
	// `page`, not `tab`: the catalog's own `?tab=` picks canvas, states or docs.
	let { page = "pipeline", filter = "all", open = false, state = "ready", canEdit = true }: { page?: string; filter?: string; open?: boolean; state?: string; canEdit?: boolean } = $props();

	function model(): StudioState {
		const session = { chatPin: null, canEdit, fileUrl: () => "", containers: PROJECTS, workspace: { id: "ws_demo", name: "Lantern Games" }, setView: () => {} } as unknown as WorkspaceSession;
		const s = new StudioState(session, "studio");
		// Set directly, not with setTab: the Library's tab would run its outdated check against the API.
		s.tab = page as StudioTab;
		s.filter = filter as LibraryFilter;
		if (state === "loading") return s;
		s.entities = state === "empty" ? { showcase: [], video: [], output: [], template: [], clip: [], phrase: [] } : ENTITIES;
		s.brief = s.briefSaved = state === "empty" ? "" : BRIEF;
		s.builds = ["v0.9.2"];
		if (open) s.openVideo("studio.video:v1", page === "plan" ? "plan" : "outputs");
		if (page === "plan") s.tab = "videos";
		s.loaded = true;
		return s;
	}

	const studio = $derived(model());
</script>

<div class="studio-story">
	<StudioPage {studio} base="/lantern/w/game" />
</div>

<style>
	.studio-story {
		width: 100%;
		display: flex;
		height: 100%;
		min-height: 0;
	}
</style>
