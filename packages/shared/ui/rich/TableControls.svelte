<script lang="ts" module>
	export type TableInsert = "rowAbove" | "rowBelow" | "colLeft" | "colRight";
	export type TableDelete = "row" | "col" | "table";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		rows: number;
		cols: number;
		/** The cell with the cursor: its row and column get grips. */
		active?: { row: number; col: number };
		/** Cell text when no `children` table is given (the catalog); the first row is the header when `header`. */
		cells?: string[][];
		header?: boolean;
		/** Cell size in px, to place the grips over a host table drawn at fixed sizes. */
		cellWidth?: number;
		cellHeight?: number;
		onInsert: (kind: TableInsert) => void;
		onDelete: (kind: TableDelete) => void;
		onHeader?: (on: boolean) => void;
		/** The editor's table. */
		children?: Snippet;
	}

	let { rows, cols, active, cells, header = true, cellWidth = 88, cellHeight = 28, onInsert, onDelete, onHeader, children }: Props = $props();

	let menu = $state<"row" | "col" | null>(null); // ui-state: the grip menu that is open

	const PAD = 12;
	const run = (f: () => void) => {
		menu = null;
		f();
	};
</script>

<div class="p-tablectl">
	{#if children}
		{@render children()}
	{:else}
		<table>
			<tbody>
				{#each Array.from({ length: rows }, (_, r) => r) as r (r)}
					<tr>
						{#each Array.from({ length: cols }, (_, c) => c) as c (c)}
							{#if header && r === 0}
								<th style:width="{cellWidth}px">{cells?.[r]?.[c] ?? ""}</th>
							{:else}
								<td style:width="{cellWidth}px" class:is-active={active?.row === r && active?.col === c}>{cells?.[r]?.[c] ?? ""}</td>
							{/if}
						{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
	{#if active}
		<button type="button" class="p-tablectl-grip col" class:is-hover={menu === "col"} aria-label="Column {active.col + 1} actions" aria-haspopup="menu" aria-expanded={menu === "col"} style:--x="{PAD + active.col * cellWidth}px" style:--w="{cellWidth}px" onclick={() => (menu = menu === "col" ? null : "col")}></button>
		<button type="button" class="p-tablectl-grip row" class:is-hover={menu === "row"} aria-label="Row {active.row + 1} actions" aria-haspopup="menu" aria-expanded={menu === "row"} style:--y="{PAD + active.row * cellHeight}px" style:--h="{cellHeight}px" onclick={() => (menu = menu === "row" ? null : "row")}></button>
	{/if}
	<button type="button" class="p-tablectl-add" aria-label="Add a column" style:left="{PAD + cols * cellWidth - 9}px" style:top="{PAD + (rows * cellHeight) / 2 - 9}px" style:margin-left="10px" onclick={() => onInsert("colRight")}><Icon name="plus" size={12} class="p-i" /></button>
	<button type="button" class="p-tablectl-add" aria-label="Add a row" style:top="{PAD + rows * cellHeight + 1}px" style:left="{PAD + (cols * cellWidth) / 2 - 9}px" onclick={() => onInsert("rowBelow")}><Icon name="plus" size={12} class="p-i" /></button>
	{#if menu && active}
		<div
			class="p-menu static"
			role="menu"
			aria-label={menu === "row" ? "Row" : "Column"}
			style:position="absolute"
			style:z-index="60"
			style:left="{menu === 'col' ? PAD + active.col * cellWidth : 0}px"
			style:top="{menu === 'row' ? PAD + (active.row + 1) * cellHeight : 10}px"
			onkeydown={(e) => e.key === "Escape" && (menu = null)}
		>
			{#if menu === "row"}
				<button type="button" class="p-mi w-full" role="menuitem" onclick={() => run(() => onInsert("rowAbove"))}><Icon name="arrow-up" size={16} class="p-i" />Insert row above</button>
				<button type="button" class="p-mi w-full" role="menuitem" onclick={() => run(() => onInsert("rowBelow"))}><Icon name="arrow-down" size={16} class="p-i" />Insert row below</button>
				{#if onHeader && active.row === 0}<button type="button" class="p-mi w-full" role="menuitemcheckbox" aria-checked={header} onclick={() => run(() => onHeader(!header))}><Icon name="heading-1" size={16} class="p-i" />Header row</button>{/if}
				<div class="p-msep" role="separator"></div>
				<button type="button" class="p-mi danger w-full" role="menuitem" onclick={() => run(() => onDelete("row"))}><Icon name="trash-2" size={16} class="p-i" />Delete row</button>
			{:else}
				<button type="button" class="p-mi w-full" role="menuitem" onclick={() => run(() => onInsert("colLeft"))}><Icon name="arrow-left" size={16} class="p-i" />Insert column left</button>
				<button type="button" class="p-mi w-full" role="menuitem" onclick={() => run(() => onInsert("colRight"))}><Icon name="arrow-right" size={16} class="p-i" />Insert column right</button>
				<div class="p-msep" role="separator"></div>
				<button type="button" class="p-mi danger w-full" role="menuitem" onclick={() => run(() => onDelete("col"))}><Icon name="trash-2" size={16} class="p-i" />Delete column</button>
			{/if}
		</div>
	{/if}
</div>
