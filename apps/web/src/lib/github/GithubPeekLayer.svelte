<script lang="ts">
	import { GithubPeek } from "@yard/shared/ui";
	import type { GithubLinks } from "./links.svelte.ts";

	interface Props {
		links: GithubLinks;
	}

	let { links }: Props = $props();
</script>

{#if links.anchor && links.view}
	<GithubPeek anchor={links.anchor} {...links.view} onenter={() => links.keep()} onleave={() => links.leave()} />
{/if}
