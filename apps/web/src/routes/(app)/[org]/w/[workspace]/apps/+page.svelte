<script lang="ts">
	/* Apps: what the workspace's repositories run on its runner, each under the runner's domain. */
	import { untrack } from "svelte";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("apps")));
</script>

<svelte:head><title>Apps · {workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="apps">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-10 pb-16 pt-8 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<header class="flex min-w-0 flex-col gap-2">
				<h1 class="m-0 text-h1 font-bold">Apps</h1>
				<p class="m-0 max-w-[60ch] text-body text-fg-muted">Run what a repository contains on your runner. Every app gets a name under the runner's domain, so there is no DNS to set up per app.</p>
			</header>
		</div>
	</div>
</div>
