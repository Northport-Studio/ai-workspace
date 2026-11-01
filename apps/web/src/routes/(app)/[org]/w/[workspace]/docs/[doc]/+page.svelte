<script lang="ts">
	import { page } from "$app/state";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import SheetPage from "#lib/workspace/SheetPage.svelte";

	const session = useSession();
</script>

<SheetPage {session} sheet={page.url.searchParams.get("sheet")} doc={page.params.doc ?? null} />
