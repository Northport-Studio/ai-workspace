<script lang="ts">
	/* What the Apps row says: how many of the workspace's own apps run. */
	import type { NavHookProps } from "@yard/web/lib/workspace/mod-nav.ts";

	let { session, set }: NavHookProps = $props();

	$effect(() => set("apps", session.appsRunning ? { count: session.appsRunning } : null));
</script>
