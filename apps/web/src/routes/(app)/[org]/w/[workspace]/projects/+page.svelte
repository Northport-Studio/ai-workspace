<script lang="ts">
	/*
	 * Projects: every open project of the workspace in one table, grouped by what it needs, the merge queue over it and
	 * the closed ones behind their chip (`?closed`). A project's own page is `c/<slug>`.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import ProjectsList from "#lib/workspace/ProjectsList.svelte";
	import { ProjectsPage } from "#lib/workspace/projects-page.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const list = untrack(() => new ProjectsPage(session));

	$effect(() => untrack(() => session.setView("projects")));
	// The closed ones are counted on their chip from the start; `?closed` (the sidebar's "Closed projects") opens them.
	$effect(() => untrack(() => (page.url.searchParams.has("closed") ? list.setShow("closed") : void session.containerState?.loadClosed())));
	$effect(() => {
		void list.order;
		untrack(() => list.sync());
	});
</script>

<svelte:head><title>Work · {workspace.name} · Yard</title></svelte:head>

<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-view="projects">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="w-full max-w-[1064px] px-6 pt-8 pb-28 max-sm:px-4 max-sm:pt-4">
			<ProjectsList {session} page={list} showQueue={page.url.searchParams.has("queue")} showReady={page.url.searchParams.has("ready")} onnew={session.canEdit ? () => void goto(base) : undefined} />
		</div>
	</div>
</div>
