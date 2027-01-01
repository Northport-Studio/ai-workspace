<script lang="ts">
	/* Studio over a loaded project session: makes the page's `StudioState` and reads `?tab=`. Drawn by pages/studio. */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import StudioPage from "./StudioPage.svelte";
	import { StudioState } from "./studio.svelte.ts";
	import { isStudioTab } from "@yard/web/lib/studio/studio.ts";
	import type { ProjectContext } from "@yard/web/lib/project/project-context.svelte.ts";
	import type { ModContext } from "@yard/web/lib/mods/modules.ts";
	import { getPanelState } from "@yard/web/lib/shell/panel/panel.svelte.ts";
	import { askContext } from "@yard/web/lib/ask/ask-context.svelte.ts";
	import { commands } from "@yard/web/lib/commands/registry.svelte.ts";

	interface Props {
		session: ProjectContext;
		mod: ModContext;
		base: string;
	}

	let { session, mod, base }: Props = $props();
	const workspace = $derived(session.project!);
	$effect(() => untrack(() => session.setView("studio")));

	// Asking the Studio agent puts the text on Ask's composer in the right panel; without a panel, Ask opens empty.
	const panel = getPanelState();
	const draft = (text: string) => (panel ? panel.askAbout(text) : void commands.run("ask"));
	// What Ask says it is looking at while the page shows.
	$effect(() => untrack(() => askContext.set("studio", [{ ref: `mod:${mod.id}`, label: "Studio", icon: "clapperboard" }])));

	// Made once: the page is drawn again (keyed) for another session.
	// svelte-ignore state_referenced_locally
	const studio = new StudioState(session, mod.id, { draft });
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
