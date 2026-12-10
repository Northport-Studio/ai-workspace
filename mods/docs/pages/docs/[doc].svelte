<script lang="ts">
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import SheetPage from "@yard/web/lib/workspace/SheetPage.svelte";

	const session = useSession();
</script>

<SheetPage {session} sheet={page.url.searchParams.get("sheet")} doc={params.doc ?? null} />
