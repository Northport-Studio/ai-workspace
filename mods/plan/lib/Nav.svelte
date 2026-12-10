<script lang="ts">
	/* What Plan's rows say: Calendar "2 today", Plan the current cycle's name. Read once per workspace. */
	import type { NavHookProps } from "@yard/web/lib/workspace/mod-nav.ts";
	import { PlacesNotes } from "./places-notes.svelte.ts";

	let { mod, set }: NavHookProps = $props();

	const notes = $derived(new PlacesNotes(mod.workspaceId));
	$effect(() => void notes.load());
	$effect(() => set("calendar", notes.todayCount ? { note: `${notes.todayCount} today` } : null));
	$effect(() => set("plan", notes.cycleName ? { note: notes.cycleName } : null));
</script>
