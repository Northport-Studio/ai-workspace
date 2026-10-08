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

<ol class="m-0 flex min-w-0 list-none items-center gap-1.5 overflow-hidden p-0" aria-label="Stage">
	{#each stages as stage, i (i)}
		<li class="flex flex-none items-center gap-1.5" aria-current={i === current ? "step" : undefined}>
			<span
				class={cx(
					"h-2 w-2 rounded-full ring-[1.5px]",
					i < current ? "bg-accent ring-transparent" : i === current ? "bg-surface ring-accent" : "bg-transparent ring-gray-9",
				)}
			></span>
			<span class={cx("whitespace-nowrap text-small", i === current ? "font-medium text-fg" : "text-fg-muted")}>{stage}</span>
			{#if i < stages.length - 1}<span class={cx("h-px w-4", i < current ? "bg-accent" : "bg-line-strong")}></span>{/if}
		</li>
	{/each}
</ol>
