<script lang="ts" module>
	export interface ConflictListItem {
		id: string;
		/** The file's name, e.g. `launch-plan.md`. */
		name: string;
		/** Where it is: `canvas/launch-plan.md`, or `grid-dates/spec.md` in a project. */
		path: string;
		kind: "text" | "image" | "binary";
		/** Who clashed, in a few words: `Project "Grid dates" and The workspace`. */
		sides: string;
		/** Relative time, e.g. `2m ago`. */
		when?: string;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		items: ConflictListItem[];
		/** The one open on the right. */
		activeId?: string | null;
		onselect: (id: string) => void;
		/** Shown when there are none. */
		empty?: string;
	}

	let { items, activeId = null, onselect, empty = "No conflicts. Changes to the same file are merged as they come in; what cannot be merged shows up here." }: Props = $props();

	const ICON = { text: "note", image: "image", binary: "file" } as const;
</script>

{#if items.length === 0}
	<p class="m-0 px-[10px] py-[12px] text-small text-fg-muted" data-conflicts-empty>{empty}</p>
{:else}
	<ul class="m-0 flex list-none flex-col gap-[2px] p-0" aria-label="Conflicts">
		{#each items as item (item.id)}
			{@const active = item.id === activeId}
			<li>
				<button
					type="button"
					class={cx("flex w-full items-start gap-[10px] rounded-panel border-none px-[10px] py-[8px] text-left transition-colors duration-100", active ? "bg-surface-hover" : "bg-transparent hover:bg-surface-hover")}
					aria-current={active ? "true" : undefined}
					data-conflict-row={item.id}
					onclick={() => onselect(item.id)}
				>
					<span class="mt-[2px] flex-none text-danger-text"><Icon name={ICON[item.kind]} size={14} /></span>
					<span class="flex min-w-0 flex-1 flex-col gap-[2px]">
						<span class="flex items-baseline gap-[8px]">
							<span class="min-w-0 flex-1 truncate text-small font-medium text-fg">{item.name}</span>
							{#if item.when}<span class="flex-none font-mono text-small text-fg-muted">{item.when}</span>{/if}
						</span>
						<span class="truncate font-mono text-small text-fg-muted">{item.path}</span>
						<span class="truncate text-small text-fg-muted">{item.sides}</span>
					</span>
				</button>
			</li>
		{/each}
	</ul>
{/if}
