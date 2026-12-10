<script lang="ts">
	/* Studio: the workspace's videos, clips and posts about what it makes (lib/studio). `?tab=` opens a tab. */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import StudioPage from "#lib/studio/StudioPage.svelte";
	import { StudioState } from "#lib/studio/studio.svelte.ts";
	import { isStudioTab } from "#lib/studio/studio.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("studio")));

	// svelte-ignore state_referenced_locally
	const studio = new StudioState(session);
	$effect(() => {
		void workspace.id;
		const tab = untrack(() => page.url.searchParams.get("tab"));
		untrack(() => {
			if (isStudioTab(tab)) studio.tab = tab;
			void studio.load();
		});
	});
</script>

<svelte:head><title>Studio · {workspace.name} · Yard</title></svelte:head>

<StudioPage {studio} {base} />
