<script lang="ts">
	import { page } from "$app/state";
	import SheetPage from "#lib/workspace/SheetPage.svelte";
</script>

<SheetPage sheet={page.url.searchParams.get("sheet")} doc={page.params.doc ?? null} />
