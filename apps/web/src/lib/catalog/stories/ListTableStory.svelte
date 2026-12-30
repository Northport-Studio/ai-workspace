<script lang="ts">
	/* The Files and Projects tables: rows picked with their box, groups with theirs, and the bulk bar docked under them. */
	import { ListRow, ListTable, ListTableGroup, SelectionBar, Status, type IconName, type ListItem, type SelectionAction, type StatusTone } from "@yard/shared/ui";

	let { kind = "files", picked = 2, bar = true }: { kind?: string; picked?: number; bar?: boolean } = $props();

	const FILE_COLUMNS = "minmax(0,1fr) 140px 150px 112px";
	const files: (ListItem & { kindWord: string; by: string; at: string })[] = [
		{ id: "a", title: "Main spec", icon: "sticky-note", kindWord: "Doc", by: "Hannah", at: "2 min ago" },
		{ id: "b", title: "Bulk bar", icon: "monitor", kindWord: "Prototype", by: "Claude Code", at: "1 h ago" },
		{ id: "c", title: "Launch board", icon: "sheet", kindWord: "Sheet", by: "Alex", at: "3 h ago" },
		{ id: "d", title: "atlas", icon: "book-marked", kindWord: "Repository", by: "Alex", at: "today" },
		{ id: "e", title: "upload-flow.png", icon: "image", kindWord: "Upload", by: "Hannah", at: "3 days ago" },
	];
	const PROJECT_COLUMNS = "minmax(0,1fr) 170px 150px 96px";
	type ProjectRow = { id: string; title: string; state: string; tone: StatusTone; agent: string; at: string };
	const groups: { id: string; label: string; tone: StatusTone; icon: IconName; rows: ProjectRow[] }[] = [
		{ id: "needs", label: "Needs you", tone: "warn", icon: "circle-alert", rows: [{ id: "p1", title: "Bulk select for assets", state: "Needs input", tone: "warn", agent: "Claude Code", at: "4 min ago" }] },
		{ id: "ready", label: "Ready to review", tone: "ok", icon: "circle-check", rows: [{ id: "p2", title: "Search across sheets", state: "Done", tone: "ok", agent: "Codex", at: "20 min ago" }, { id: "p3", title: "Keyboard shortcuts sheet", state: "Done", tone: "ok", agent: "Claude Code", at: "2 h ago" }] },
	];

	let chosen = $state<string[]>([]);
	$effect(() => {
		chosen = (kind === "files" ? files.map((row) => row.id) : ["p2", "p3", "p1"]).slice(0, picked);
	});
	const toggle = (id: string) => (chosen = chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]);
	const fileActions: SelectionAction[] = [
		{ id: "chat", label: "Add to a chat…", short: "Chat…", icon: "at-sign", keep: true },
		{ id: "project", label: "Add to a project…", short: "Project…", icon: "layers", menu: true },
		{ id: "pin", label: "Pin", icon: "pin" },
		{ id: "move", label: "Move", icon: "folder", menu: true },
		{ id: "delete", label: "Delete", icon: "trash-2", danger: true, keep: true },
		{ id: "archive", label: "Archive", more: true },
	];
	const projectActions = $derived<SelectionAction[]>([
		{ id: "queue", label: `Merge ${chosen.length}`, short: "Merge", icon: "git-merge", keep: true },
		{ id: "close", label: `Close ${chosen.length}`, short: "Close", icon: "archive", danger: true, keep: true },
		{ id: "push", label: "Push", more: true },
	]);
	const byId = new Map<string, ProjectRow>(groups.flatMap((group) => group.rows).map((row) => [row.id, row]));
	const fileById = new Map(files.map((row) => [row.id, row]));
	const groupState = (ids: string[]) => (ids.every((id) => chosen.includes(id)) ? true : ids.some((id) => chosen.includes(id)) ? "mixed" : false);
</script>

{#snippet fileCells(item: ListItem)}
	<span class="truncate text-(--text-2)">{fileById.get(item.id)?.kindWord}</span>
	<span class="truncate text-(--text-2)">{fileById.get(item.id)?.by}</span>
{/snippet}

{#snippet projectCells(item: ListItem)}
	<Status variant="plain" label={byId.get(item.id)?.state ?? ""} tone={byId.get(item.id)?.tone} />
	<span class="truncate text-(--text-2)">{byId.get(item.id)?.agent}</span>
{/snippet}

<div class="relative flex min-h-[420px] w-full max-w-[900px] flex-col pb-20">
	{#if kind === "files"}
		<ListTable label="Files" columns={FILE_COLUMNS} heads={[{ label: "Name" }, { label: "Kind" }, { label: "Edited by" }, { label: "Edited", end: true, sort: "desc" }]} checked={groupState(files.map((row) => row.id))} onselectall={() => (chosen = chosen.length === files.length ? [] : files.map((row) => row.id))} onsort={() => {}}>
			{#each files as row, at (row.id)}
				<ListRow item={row} columns={FILE_COLUMNS} href="#{row.id}" tabbable={at === 0} selected={chosen.includes(row.id)} oncheck={() => toggle(row.id)} ondragstart={() => {}} cells={fileCells} end={row.at} onmenu={() => {}} />
			{/each}
			{#snippet foot()}<span>5 of 42 files</span><span class="text-fg">Show all 42</span>{/snippet}
		</ListTable>
	{:else}
		<ListTable label="Projects" columns={PROJECT_COLUMNS} heads={[{ label: "Name" }, { label: "State" }, { label: "Agents" }, { label: "Updated", end: true, sort: "desc" }]} grouped>
			{#each groups as group (group.id)}
				<ListTableGroup label={group.label} tone={group.tone} icon={group.icon} count={group.rows.length} checked={groupState(group.rows.map((row) => row.id))} oncheck={() => (chosen = groupState(group.rows.map((row) => row.id)) === true ? chosen.filter((id) => !group.rows.some((row) => row.id === id)) : [...new Set([...chosen, ...group.rows.map((row) => row.id)])])}>
					{#each group.rows as row (row.id)}
						<ListRow item={{ id: row.id, title: row.title }} columns={PROJECT_COLUMNS} selected={chosen.includes(row.id)} oncheck={() => toggle(row.id)} ondragstart={() => {}} cells={projectCells} end={row.at} onmenu={() => {}} />
					{/each}
				</ListTableGroup>
			{/each}
		</ListTable>
	{/if}
	{#if bar && chosen.length}
		<SelectionBar variant="dock" class="left-1/2!" count={chosen.length} label="Selected" actions={kind === "files" ? fileActions : projectActions} shortcuts="Select with X, a range with Shift, all with ⌘A" onaction={() => {}} onclear={() => (chosen = [])} />
	{/if}
</div>
