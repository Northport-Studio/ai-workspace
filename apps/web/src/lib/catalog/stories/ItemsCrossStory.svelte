<script lang="ts">
	import type { CycleDto, ItemSummary } from "@yard/shared/contract";
	import FilesCollection from "#lib/files/FilesCollection.svelte";
	import { recentFiles, starredFiles, trayFiles } from "#lib/files/collections.ts";
	import AllItems from "#lib/items/cross/AllItems.svelte";
	import CyclesView from "#lib/items/cross/CyclesView.svelte";
	import ImportDialog from "#lib/items/cross/ImportDialog.svelte";
	import ItemsNavCard from "#lib/items/cross/ItemsNavCard.svelte";
	import { ALL_COLUMNS, type AllItemsColumn, type AllItemsDirectory, DEFAULT_DISPLAY, groupRows, withArchived } from "#lib/items/cross/all-items.svelte.ts";
	import { cycleRows } from "#lib/items/cross/cycles.svelte.ts";
	import { previewImport } from "#lib/items/cross/import.svelte.ts";
	import { navCardRows } from "#lib/items/cross/nav-card.svelte.ts";
	import { demoItems } from "../items-demo.ts";

	/* Fixtures for the folded mods' views (W21, W23, W24, A14): all-projects items, cycles and backlog, the import, the Items card, Files' Recent/Starred/Tray. */
	let { kind = "AllItems", state: variant = "grouped" }: { kind?: string; state?: string } = $props();

	const noop = () => {};
	const href = (key: string) => `#${key}`;
	const PROJECTS: Record<string, string> = { "p-demo": "North", "p-south": "South" };
	const items: ItemSummary[] = demoItems().map((item, i) => (i % 3 === 2 ? { ...item, projectId: "p-south", key: item.key.replace("NORTH", "SOUTH") } : item));
	const byProject = [
		{ id: "p-demo", label: "North", count: items.filter((i) => i.projectId === "p-demo").length },
		{ id: "p-south", label: "South", count: items.filter((i) => i.projectId === "p-south").length },
	];

	let q = $state("-status:done"); // ui-state: the story's filter
	let archived = $state(false); // ui-state: the story's Archived toggle
	let collapsed = $state<string[]>([]); // ui-state: the story's folded groups
	let picked = $state<AllItemsColumn[] | null>(null); // ui-state: the story's fields, once Display changed them
	const columns = $derived(picked ?? (variant === "fields" ? [...ALL_COLUMNS] : DEFAULT_DISPLAY.columns));

	/** Every field on: rows that have each of them and rows that lack it, short and full dates, short and long names. */
	const directory: AllItemsDirectory = {
		projects: [{ id: "p-demo", key: "NORTH", name: "North", hue: 3 }, { id: "p-south", key: "SOUTHBOUND", name: "Southbound", hue: 6 }],
		members: [{ id: "u-mira", name: "Mira Holm" }, { id: "u-oskar", name: "Oskar Lind" }],
		agents: [{ id: "a-rev", name: "Reviewer", provider: "claude" }],
	};
	const full = items.map((item, i) => ({
		...item,
		title: i === 1 ? `${item.title} And should a refund keep the rate of the day it was paid, or take today's?` : item.title,
		parentId: i % 4 === 1 ? items[0]!.id : i === 6 ? "elsewhere" : null,
		assigneeUserId: i % 2 ? null : i % 4 ? "u-oskar" : "u-mira",
		assigneeAgentId: i === 0 || i === 7 ? "a-rev" : null,
		dueOn: i % 3 === 0 ? "2026-10-12" : null,
		updatedAt: i % 4 === 2 ? new Date().toISOString() : item.updatedAt,
	}));
	const groups = $derived(groupRows(variant === "fields" ? full : items, byProject, variant === "ungrouped" ? "none" : "project").map((g) => (collapsed.includes(g.id) ? { ...g, items: [] } : g)));

	const cycle = (id: string, name: string, startsOn: string, endsOn: string): CycleDto => ({ id, workspaceId: "p-demo", kind: "cycle", name, startsOn, endsOn, milestones: [], briefDocId: null, goals: [], done: 0, all: 0, archivedAt: null, createdAt: "2026-12-01T00:00:00Z" });
	const cycles = [cycle("c1", "Cycle 12", "2026-12-21", "2027-01-03"), cycle("c2", "Cycle 13", "2027-01-04", "2027-01-17"), cycle("c0", "Cycle 11", "2026-12-07", "2026-12-20")];
	const rows = cycleRows(cycles, new Map([["c1", items.slice(0, 6)], ["c2", items.slice(6, 9)], ["c0", items.slice(9)]]), "2026-12-30");

	const sheet = "title\tpriority\tdue\tassignee\nFix the login page\thigh\t2027-01-08\talex\nExport invoices as CSV\tlow\t\t\nRate limit the public API\turgent\t2027-01-12\tsam";

	const files = ["src/routes/+page.svelte", "docs/roadmap.md", "src/lib/api.ts", "design/logo.svg"];
	const folder = (path: string) => `#${path}`;
	const recent = recentFiles(files.map((id, i) => ({ kind: "file", id, workspace: "p-demo", at: new Date(Date.UTC(2026, 11, 30, 11 - i * 3)).toISOString() })), "p-demo", folder);
	const starred = starredFiles(files.slice(0, 2).map((id, position) => ({ entityKey: `file:${id}`, projectId: "p-demo", position })), "p-demo", folder);
	const tray = trayFiles(files.slice(1, 3).map((id) => ({ kind: "file", id })), folder);
</script>

{#if kind === "AllItems"}
	<AllItems
		{q}
		{groups}
		display={{ ...DEFAULT_DISPLAY, columns }}
		directory={variant === "fields" ? directory : undefined}
		{archived}
		total={items.length}
		loading={variant === "loading"}
		projectName={(id) => PROJECTS[id] ?? id}
		{href}
		onquery={(next) => (q = next)}
		onarchived={(on) => {
			archived = on;
			q = withArchived(q, on);
		}}
		ondisplay={noop}
		oncolumn={(column) => (picked = ALL_COLUMNS.filter((c) => (c === column) !== columns.includes(c)))}
		ongroup={(id: string) => (collapsed = collapsed.includes(id) ? collapsed.filter((c: string) => c !== id) : [...collapsed, id])}
		onmore={noop}
	/>
{:else if kind === "CyclesView"}
	<CyclesView view={variant === "backlog" ? "backlog" : "cycles"} {rows} backlog={items.filter((i) => i.status === "planned")} {href} onimport={noop} />
{:else if kind === "ImportDialog"}
	<ImportDialog text={sheet} preview={previewImport(sheet)} withCycle={variant === "cycle"} cycleName="Cycle 14" startsOn="2027-01-18" endsOn="2027-01-31" ready ontext={noop} oncycle={noop} onsubmit={noop} onclose={noop} />
{:else if kind === "ItemsNavCard"}
	<ItemsNavCard rows={navCardRows({ items, groups: [] })} {href} listHref={(query) => `#${query}`} />
{:else}
	<FilesCollection kind={variant === "starred" ? "starred" : variant === "tray" ? "tray" : "recent"} rows={variant === "starred" ? starred : variant === "tray" ? tray : recent} onremove={noop} />
{/if}
