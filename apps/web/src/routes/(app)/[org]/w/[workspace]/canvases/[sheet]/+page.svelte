<script lang="ts">
	import { page } from "$app/state";
	import { MAIN_SHEET } from "#lib/workspace/places.ts";
	import SheetPage from "#lib/workspace/SheetPage.svelte";

	const sheet = $derived(page.params.sheet === MAIN_SHEET ? null : (page.params.sheet ?? null));
</script>

<SheetPage {sheet} doc={null} />
