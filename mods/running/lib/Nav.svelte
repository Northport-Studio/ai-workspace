<script lang="ts">
	/* What the Running row says: the dev servers agents left running in open projects, plus the workspace's running apps. */
	import { runningCount } from "@yard/web/lib/running/running.ts";
	import type { NavHookProps } from "@yard/web/lib/workspace/mod-nav.ts";

	let { session, set }: NavHookProps = $props();

	const count = $derived(runningCount(session.containers, session.appsRunning));
	$effect(() => set("running", count ? { count } : null));
</script>
