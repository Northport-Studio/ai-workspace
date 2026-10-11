<script lang="ts">
	/* The guide's old address. It is on Home now: old links land there. */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { homeHref } from "#lib/workspace/places.ts";

	$effect(() => {
		const home = homeHref(`/${page.params.org}/w/${page.params.workspace}`);
		untrack(() => void goto(home, { replaceState: true }));
	});
</script>
