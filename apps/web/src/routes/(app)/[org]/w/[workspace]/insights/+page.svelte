<script lang="ts">
	/* Insights: the workspace's stats as cards, with the chat about them at the right. */
	import { untrack } from "svelte";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("insights")));
</script>

<svelte:head><title>Insights · {workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="insights">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-10 pb-16 pt-8 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<header class="flex min-w-0 flex-col gap-2">
				<h1 class="m-0 text-h1 font-bold">Insights</h1>
				<p class="m-0 max-w-[60ch] text-body text-fg-muted">Numbers from your own data. Queries run on your runner, so the data stays with you.</p>
			</header>
		</div>
	</div>
</div>
