<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		/** A quiet line under the title. */
		description?: string;
		/** More content under the description: model chips. */
		children?: Snippet;
		/** Buttons and pills on the right. They wrap under the text on a narrow window. */
		trailing?: Snippet;
		class?: string;
	}

	let { title, description, children, trailing, class: klass = "" }: Props = $props();
</script>

<!-- A thing a page lists as a card (an archived workspace, an agent) with what can be done to it. Same shape as a runner row. -->
<div class={cx("flex flex-wrap items-center gap-[16px] rounded-[12px] border border-line bg-surface-2 px-[17px] py-[15px]", klass)}>
	<div class="flex min-w-[180px] flex-1 flex-col gap-[4px]">
		<span class="truncate text-[14px] font-medium text-fg" {title}>{title}</span>
		{#if description}<span class="text-[12px] leading-[1.5] text-fg-4">{description}</span>{/if}
		{@render children?.()}
	</div>
	{#if trailing}<div class="flex flex-none flex-wrap items-center gap-[8px]">{@render trailing()}</div>{/if}
</div>
