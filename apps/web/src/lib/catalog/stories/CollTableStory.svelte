<script lang="ts">
	import { Table, type Selection, type TableColumn, type TableSort } from "@yard/shared/ui";

	let { multi = true, checkable = false, zebra = false, lined = false, focused = false }: { multi?: boolean; checkable?: boolean; zebra?: boolean; lined?: boolean; focused?: boolean } = $props();

	const columns: TableColumn[] = [
		{ key: "name", label: "Name", sortable: true },
		{ key: "owner", label: "Owner", sortable: true },
		{ key: "size", label: "Size", align: "end", sortable: true, width: "96px" },
	];
	const data = [
		{ id: "1", name: "runner.config.ts", owner: "Mira", size: 3 },
		{ id: "2", name: "release-notes.md", owner: "Sam", size: 12 },
		{ id: "3", name: "board.svelte", owner: "Ola", size: 8 },
		{ id: "4", name: "pane.css", owner: "Mira", size: 41 },
	];

	// ui-state: the story's own sort and selection, so headers, arrows and Shift+clicks can be tried on the canvas.
	let sort = $state<TableSort>({ key: "name", dir: "asc" });
	// ui-state: see above.
	let selection = $state<Selection>({ ids: ["2"], anchor: "2", cursor: "2" });

	const rows = $derived(
		[...data]
			.sort((a, b) => {
				const x = a[sort.key as keyof typeof a];
				const y = b[sort.key as keyof typeof b];
				return (x < y ? -1 : x > y ? 1 : 0) * (sort.dir === "asc" ? 1 : -1);
			})
			.map((r) => ({ ...r, size: `${r.size} KB` })),
	);
	function onsort(key: string) {
		sort = { key, dir: sort.key === key && sort.dir === "asc" ? "desc" : "asc" };
	}
</script>

<Table label="Files" {columns} {rows} {sort} {onsort} {multi} {checkable} {zebra} {lined} {focused} {selection} onselectionchange={(s) => (selection = s)} />
