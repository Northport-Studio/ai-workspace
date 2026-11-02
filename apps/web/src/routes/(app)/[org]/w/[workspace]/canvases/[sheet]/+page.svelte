<script lang="ts">
	import { page } from "$app/state";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { MAIN_SHEET } from "#lib/workspace/places.ts";
	import SheetPage from "#lib/workspace/SheetPage.svelte";

	const session = useSession();
	const sheet = $derived(page.params.sheet === MAIN_SHEET ? null : (page.params.sheet ?? null));
</script>

<SheetPage {session} {sheet} doc={null} />
