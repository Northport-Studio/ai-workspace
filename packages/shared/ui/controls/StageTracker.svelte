<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Stage names in order: Explore, Draft, Working, Done. */
		stages: string[];
		/** Index of the stage in progress; earlier ones are done. */
		current: number;
		/** `bars`: a line across a page, each stage a bar with its name under it (a project's page). `dots`: in a header row. */
		variant?: "dots" | "bars";
	}

	let { stages, current, variant = "dots" }: Props = $props();
</script>

{#if variant === "bars"}
	<ol class="m-0 flex min-w-0 list-none gap-1 p-0" aria-label="Stage" data-stage-tracker={stages[current]}>
		{#each stages as stage, i (i)}
			<li class="flex min-w-0 flex-1 flex-col gap-1.5" aria-current={i === current ? "step" : undefined}>
				<span class={cx("h-1 rounded-control", i < current ? "bg-fg-muted" : i === current ? "bg-fg" : "bg-line")}></span>
				<span class={cx("flex min-w-0 items-center gap-1 text-small", i === current ? "font-semibold text-fg" : "text-fg-muted")}>
					{#if i < current}<Icon name="check" size={14} label="Done" class="flex-none" />{/if}<span class="min-w-0 truncate">{stage}</span>
				</span>
			</li>
		{/each}
	</ol>
{:else}

<ol class="m-0 flex min-w-0 list-none items-center gap-1.5 overflow-hidden p-0" aria-label="Stage">
	{#each stages as stage, i (i)}
		<li class="flex flex-none items-center gap-1.5" aria-current={i === current ? "step" : undefined}>
			<span
				class={cx(
					"h-2 w-2 rounded-full ring-[1.5px]",
					i < current ? "bg-accent-text ring-transparent" : i === current ? "bg-surface ring-accent-text" : "bg-transparent ring-gray-9",
				)}
			></span>
			<span class={cx("whitespace-nowrap text-small", i === current ? "font-medium text-fg" : "text-fg-muted")}>{stage}</span>
			{#if i < stages.length - 1}<span class={cx("h-px w-4", i < current ? "bg-accent-text" : "bg-line-strong")}></span>{/if}
		</li>
	{/each}
</ol>
{/if}
