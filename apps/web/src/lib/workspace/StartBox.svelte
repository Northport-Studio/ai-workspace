<script lang="ts">
	/* The `start` Composer on a draft, where a page shows one only sometimes: the props from `startComposer`, and what hangs from it. */
	import { Composer } from "@yard/shared/ui";
	import { startComposer, type StartComposerOptions } from "./start-composer.svelte.ts";
	import StartPopovers from "./StartPopovers.svelte";

	let options: StartComposerOptions = $props();
	const start = startComposer(() => options);
</script>

<Composer {...start.props} />
<StartPopovers draft={options.draft} />
