<script lang="ts">
	// F25: a grid of demo rows. Sort, widths, order, pins and edits are kept here, as the host would save them.
	import { DataGrid, type GridColumn, type GridSort } from "@yard/shared/ui";

	interface Props {
		rows?: number;
		editable?: boolean;
		pinned?: boolean;
	}

	let { rows = 200, editable = true, pinned = true }: Props = $props();

	interface Row {
		id: string;
		name: string;
		owner: string;
		runs: number;
		status: string;
		updated: string;
	}

	const owners = ["ana", "bo", "chen", "dee", "eli"];
	const states = ["passing", "failing", "paused"];

	let edits = $state<Record<string, Partial<Row>>>({}); // ui-state: catalog demo
	let sort = $state<GridSort[]>([]); // ui-state: catalog demo
	let selection = $state<string[]>([]); // ui-state: catalog demo

	const data = $derived<Row[]>(
		Array.from({ length: rows }, (_, i) => ({
			id: `r${i}`,
			name: `monitor-${String(i + 1).padStart(4, "0")}`,
			owner: owners[i % owners.length] ?? "",
			runs: (i * 37) % 1000,
			status: states[i % states.length] ?? "",
			updated: new Date(Date.UTC(2026, 11, 1 + (i % 28))).toISOString().slice(0, 10),
			...edits[`r${i}`],
		})),
	);

	const columns = $derived<GridColumn[]>([
		{ id: "name", label: "Name", pinned: pinned ? "left" : undefined, sortable: true, editable },
		{ id: "owner", label: "Owner", sortable: true, editable },
		{ id: "runs", label: "Runs", type: "number", align: "end", sortable: true, editable },
		{ id: "status", label: "Status", sortable: true },
		{ id: "updated", label: "Updated", type: "date", sortable: true },
	]);
</script>

<div class="flex w-[760px] flex-col gap-2">
	<DataGrid
		{columns}
		rows={data}
		getId={(r) => r.id}
		{sort}
		{selection}
		label="Monitors"
		height={320}
		onSort={(s) => (sort = s)}
		onSelect={(ids) => (selection = ids)}
		onEdit={(id, col, text) => {
			if (col === "runs" && !/^\d+$/.test(text)) return "Runs must be a whole number";
			edits = { ...edits, [id]: { ...edits[id], [col]: col === "runs" ? Number(text) : text } };
		}}
	/>
	<span class="text-(length:--text-sm)/(--lh) text-(--text-3)">{selection.length} selected · arrows move, Enter edits, Space selects, Shift+click a header adds a sort key.</span>
</div>
