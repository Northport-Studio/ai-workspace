<script lang="ts">
	/* Studio over a loaded project session: makes the page's `StudioState` and reads `?tab=`. Drawn by pages/studio. */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import StudioPage from "./StudioPage.svelte";
	import { StudioState } from "./studio.svelte.ts";
	import { isStudioTab } from "@yard/web/lib/studio/studio.ts";
	import type { WorkspaceSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import type { ModContext } from "@yard/web/lib/mods/modules.ts";

	interface Props {
		session: WorkspaceSession;
		mod: ModContext;
		base: string;
	}

	let { session, mod, base }: Props = $props();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("studio")));

	// Made once: the page is drawn again (keyed) for another session.
	// svelte-ignore state_referenced_locally
	const studio = new StudioState(session, mod.id);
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
