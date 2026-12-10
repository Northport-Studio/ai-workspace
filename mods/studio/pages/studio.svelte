<script lang="ts">
	/* Studio: the workspace's videos, clips and posts about what it makes (lib/studio). `?tab=` opens a tab. */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import StudioPage from "@yard/web/lib/studio/StudioPage.svelte";
	import { StudioState } from "@yard/web/lib/studio/studio.svelte.ts";
	import { isStudioTab } from "@yard/web/lib/studio/studio.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import type { ModuleProps } from "@yard/web/lib/mods/modules.ts";

	// `mod` is the mod this page is drawn for: its id names the kinds, actions and settings (a renamed copy has its own).
	let { mod }: ModuleProps = $props();
	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("studio")));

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
