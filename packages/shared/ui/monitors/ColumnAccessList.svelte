<script lang="ts" module>
	import type { SelectOption } from "../controls/Select.svelte";

	/** Who gets a column's values: the AI too, or only people. */
	export type ColumnAccess = "ai" | "people";

	export interface AccessColumn {
		name: string;
		/** The column's type as the database names it ("text", "timestamptz"); empty when it is not known. */
		type: string;
		access: ColumnAccess;
		/** The name and type look personal: said under the name. */
		detected?: "personal" | null;
		/** Another line under the name, instead of "Detected as personal". */
		note?: string;
	}

	export const COLUMN_ACCESS_OPTIONS: SelectOption[] = [
		{ value: "ai", label: "AI can read" },
		{ value: "people", label: "Only people" },
	];
</script>

<script lang="ts">
	import Select from "../controls/Select.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		columns: AccessColumn[];
		/** What the list is, for assistive technology: "Columns of users". */
		label: string;
		/** Nothing can be changed (a viewer, or the table is turned off). */
		disabled?: boolean;
		onchange: (column: string, access: ColumnAccess) => void;
	}

	let { columns, label, disabled = false, onchange }: Props = $props();
</script>

<!-- One row per column: its name and type, why it starts as it does, and who gets its values. -->
<ul class="m-0 flex min-w-0 list-none flex-col divide-y divide-line p-0" aria-label={label} data-column-access>
	{#each columns as column (column.name)}
		{@const note = column.note ?? (column.detected === "personal" ? "Detected as personal" : "")}
		<li class="flex min-h-10 min-w-0 items-center gap-2 py-1" data-column={column.name} data-column-value={column.access}>
			<span class="flex min-w-0 flex-1 flex-col">
				<span class="block truncate font-mono text-(length:--text-sm)/(--lh) text-fg">{column.name}{#if column.type}{" "}<span class="text-(--text-2)">{column.type}</span>{/if}</span>
				{#if note}<span class="block text-(length:--text-sm)/(--lh) text-(--text-2)" data-column-note>{note}</span>{/if}
			</span>
			<Icon name={column.access === "people" ? "lock" : "eye"} size={16} class="flex-none text-(--text-2)" />
			<Select size="sm" class="w-[132px] flex-none [&>button]:w-full" label="Who reads {column.name}" hideLabel value={column.access} options={COLUMN_ACCESS_OPTIONS} {disabled} onchange={(value) => onchange(column.name, value as ColumnAccess)} />
		</li>
	{/each}
</ul>
