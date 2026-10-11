<script lang="ts">
	/* Home: say what you want, and see what needs you and what is in progress. */
	import { untrack } from "svelte";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	$effect(() => untrack(() => session.setView("home")));
</script>

<svelte:head><title>Home · {workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="home">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[820px] flex-col gap-6 px-10 pb-16 pt-8 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<h1 class="m-0 text-h1 font-bold">What do you want to do?</h1>
		</div>
	</div>
</div>
