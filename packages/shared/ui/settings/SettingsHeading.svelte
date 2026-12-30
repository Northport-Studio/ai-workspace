<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		/** One or two plain sentences under the title. */
		description?: string;
		/** Anchor for links into the page (`#github`). */
		id?: string;
		/** The first heading of a page sits flush; later ones get room above them. */
		first?: boolean;
		/** Right of the title: a button ("Add agent"), a "measured 3 s ago" note. */
		aside?: Snippet;
	}

	let { title, description, id, first = false, aside }: Props = $props();
</script>

<!-- A group on an organization or account settings page: the 20px heading and its line of explanation. -->
<div class={cx("flex min-w-0 flex-col gap-1.5", !first && "mt-4")}>
	<div class="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
		<h2 {id} class="m-0 min-w-0 flex-1 scroll-mt-5 text-h3 font-semibold text-fg">{title}</h2>
		{#if aside}<div class="flex flex-none items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{@render aside()}</div>{/if}
	</div>
	{#if description}<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">{description}</p>{/if}
</div>
