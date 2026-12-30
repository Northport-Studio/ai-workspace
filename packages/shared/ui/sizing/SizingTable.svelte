<script lang="ts" module>
	export interface SizingTableRow {
		id: string;
		/** "Minimum, 1 agent at a time". */
		label: string;
		cpus: number;
		memoryGb: number;
		diskGb: number;
		/** Set in bold: the size this page recommends or the one chosen. */
		strong?: boolean;
	}
</script>

<script lang="ts">
	/* What a runner's machine needs, from packages/shared/src/sizing.ts: CPUs, memory and disk per size. */
	import { cx } from "../cx.ts";

	interface Props {
		rows: SizingTableRow[];
		label?: string;
	}

	let { rows, label = "What your server needs" }: Props = $props();
</script>

<!-- On a phone the table is wider than the page and scrolls sideways: a region the keyboard reaches too. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="overflow-x-auto" role="region" aria-label={label} tabindex="0" data-sizing-table>
	<table class="w-full min-w-[320px] border-collapse text-left" aria-label={label}>
		<thead>
			<tr class="border-b border-line text-(length:--text-sm)/(--lh) text-(--text-2)">
				<th scope="col" class="px-3 py-2 font-medium"><span class="sr-only">Size</span></th>
				<th scope="col" class="px-3 py-2 font-medium">CPUs</th>
				<th scope="col" class="px-3 py-2 font-medium">Memory</th>
				<th scope="col" class="px-3 py-2 font-medium">Disk</th>
			</tr>
		</thead>
		<tbody>
			{#each rows as row (row.id)}
				<tr class="border-b border-line text-(length:--text-md)/(--lh) text-fg" data-size={row.id}>
					<th scope="row" class={cx("px-3 py-2.5", row.strong ? "font-semibold" : "font-normal")}>{row.label}</th>
					<td class="whitespace-nowrap px-3 py-2.5">{row.cpus}</td>
					<td class="whitespace-nowrap px-3 py-2.5">{row.memoryGb} GB</td>
					<td class="whitespace-nowrap px-3 py-2.5">{row.diskGb} GB</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
