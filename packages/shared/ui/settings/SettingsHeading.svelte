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

<!-- A group on an organization or account settings page: the 18px heading and its line of explanation. -->
<div class={cx("flex min-w-0 flex-col gap-[6px]", !first && "mt-[14px]")}>
	<div class="flex min-h-[30px] min-w-0 flex-wrap items-center gap-x-[10px] gap-y-[6px]">
		<h2 {id} class="m-0 min-w-0 flex-1 scroll-mt-[20px] text-[18px] font-semibold leading-[normal]">{title}</h2>
		{#if aside}<div class="flex flex-none items-center gap-[8px] text-[11.5px] text-fg-5">{@render aside()}</div>{/if}
	</div>
	{#if description}<p class="m-0 text-[13px] leading-[1.5] text-fg-3">{description}</p>{/if}
</div>
