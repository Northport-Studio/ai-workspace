<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Stage names in order: Explore, Draft, Working, Done. */
		stages: string[];
		/** Index of the stage in progress; earlier ones are done. */
		current: number;
	}

	let { stages, current }: Props = $props();
</script>

<ol class="m-0 flex min-w-0 list-none items-center gap-[6px] overflow-hidden p-0" aria-label="Stage">
	{#each stages as stage, i (i)}
		<li class="flex flex-none items-center gap-[6px]" aria-current={i === current ? "step" : undefined}>
			<span
				class={cx(
					"h-[8px] w-[8px] rounded-full ring-[1.5px]",
					i < current ? "bg-accent ring-transparent" : i === current ? "bg-fg ring-accent" : "bg-transparent ring-line-strong",
				)}
			></span>
			<span class={cx("whitespace-nowrap text-small", i === current ? "text-fg" : i < current ? "text-fg-muted" : "text-fg-muted")}>{stage}</span>
			{#if i < stages.length - 1}<span class={cx("h-px w-[16px]", i < current ? "bg-accent" : "bg-line-strong")}></span>{/if}
		</li>
	{/each}
</ol>
