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
	<p class="m-0 px-3 py-3 text-(length:--text-md)/(--lh) text-(--text-2)" data-conflicts-empty>{empty}</p>
{:else}
	<ul class="m-0 flex list-none flex-col gap-0.5 p-0" aria-label="Conflicts">
		{#each items as item (item.id)}
			{@const active = item.id === activeId}
			<li>
				<button
					type="button"
					class={cx("flex w-full items-start gap-2.5 rounded-(--r-2) border-none px-2.5 py-2 text-left transition-colors duration-150", active ? "bg-(--press)" : "bg-transparent hover:bg-(--hover)")}
					aria-current={active ? "true" : undefined}
					data-conflict-row={item.id}
					onclick={() => onselect(item.id)}
				>
					<span class="mt-0.5 flex-none text-danger-text"><Icon name={ICON[item.kind]} size={16} /></span>
					<span class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="flex items-baseline gap-2">
							<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-medium text-fg">{item.name}</span>
							{#if item.when}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{item.when}</span>{/if}
						</span>
						<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{item.path}</span>
						<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{item.sides}</span>
					</span>
				</button>
			</li>
		{/each}
	</ul>
{/if}
