<script lang="ts">
	import SectionOverviewPage from "#lib/workspace/SectionOverviewPage.svelte";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
</script>

<SectionOverviewPage kind="canvases" {session} />
