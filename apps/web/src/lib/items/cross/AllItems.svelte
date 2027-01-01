<script lang="ts">
	import { formatFilter, parseFilter } from "@yard/shared/item";
	import type { ItemSummary } from "@yard/shared/contract";
	import { AgentMark, agentMarkFor, Avatar, Button, Icon, Menu, MenuDivider, MenuItem, SearchField, Select } from "@yard/shared/ui";
	import { agentBadge, PRIORITY_MARKS, shortAgo, statusMark } from "../format.ts";
	import {
		ALL_COLUMNS,
		type AllItemsDirectory,
		EMPTY_DIRECTORY,
		type AllItemsColumn,
		type AllItemsDisplay,
		type AllItemsGroup,
		type AllItemsGroupRows,
		type AllItemsSort,
		chipsOf,
		FILTER_MENU,
		GROUP_WORDS,
		rowTemplate,
		SORT_WORDS,
		withoutToken,
	} from "./all-items.svelte.ts";

	/**
	 * Items across every project (W21): the filter token bar with `#m-filter` (+ Filter), Group, Sort, Display options
	 * and Archived, then the rows in collapsible groups (by project by default). The rows are a grid with a column per
	 * field chosen under Display (`rowTemplate`), so a field is at one place in every row, with or without a value.
	 * Stateless: the w7-items page for the `all` scope makes `AllItemsState` and hands its fields here.
	 */
	let {
		q,
		groups,
		display,
		archived,
		invalid = [],
		loading = false,
		error = null,
		more = false,
		total = 0,
		projectName = () => "",
		directory = EMPTY_DIRECTORY,
		href,
		onquery,
		onarchived,
		ondisplay,
		oncolumn,
		ongroup,
		onmore,
	}: {
		q: string;
		groups: AllItemsGroupRows[];
		display: AllItemsDisplay;
		archived: boolean;
		invalid?: string[];
		loading?: boolean;
		error?: string | null;
		more?: boolean;
		total?: number;
		/** A project's name by id, for the Project column. */
		projectName?: (id: string) => string;
		/** Project keys and colours, people and named agents by id (`AllItemsState.directory`). */
		directory?: AllItemsDirectory;
		href: (key: string) => string;
		onquery: (q: string) => void;
		onarchived: (on: boolean) => void;
		ondisplay: (patch: Partial<AllItemsDisplay>) => void;
		oncolumn: (column: AllItemsColumn) => void;
		ongroup: (id: string) => void;
		onmore: () => void;
	} = $props();

	const parsed = $derived(parseFilter(q));
	const chips = $derived(chipsOf(q, invalid));
	let text = $state(""); // ui-state: what is typed before Enter turns it into chips
	$effect(() => {
		text = parsed.text;
	});
	let filterAnchor = $state<HTMLElement | null>(null); // ui-state: the menu's anchor element
	let displayAnchor = $state<HTMLElement | null>(null); // ui-state: the menu's anchor element
	let filterOpen = $state(false); // ui-state: whether #m-filter is open
	let displayOpen = $state(false); // ui-state: whether Display options is open
	let field = $state<HTMLElement | null>(null); // ui-state: the filter field, to focus on /

	/** Enter takes what was typed: its tokens become chips, the rest stays as text. */
	function submit(typed: string) {
		const next = parseFilter(typed);
		onquery(formatFilter({ tokens: [...parsed.tokens, ...next.tokens], text: next.text }));
	}

	function addField(example: string) {
		filterOpen = false;
		text = `${parsed.text ? `${parsed.text} ` : ""}${example}`;
		field?.querySelector("input")?.focus();
	}

	const groupOptions = (Object.keys(GROUP_WORDS) as AllItemsGroup[]).map((value) => ({ value, label: GROUP_WORDS[value] }));
	const sortOptions = (Object.keys(SORT_WORDS) as AllItemsSort[]).map((value) => ({ value, label: SORT_WORDS[value] }));
	const COLUMN_WORDS: Record<AllItemsColumn, string> = { key: "ID", project: "Project", status: "Status", priority: "Priority", assignee: "Assignee", due: "Due date", updated: "Updated" };
	const shows = (column: AllItemsColumn) => display.columns.includes(column);

	const projects = $derived(new Map(directory.projects.map((p) => [p.id, p])));
	const people = $derived(new Map(directory.members.map((m) => [m.id, m.name])));
	const agents = $derived(new Map(directory.agents.map((a) => [a.id, a])));
	const keys = $derived(new Map(groups.flatMap((g) => g.items).map((i) => [i.id, i.key])));
	/** The row's relation: the item it is part of (its key when loaded). */
	const parentOf = (item: ItemSummary) => (item.parentId ? (keys.get(item.parentId) ?? "parent") : null);

	function onkeydown(event: KeyboardEvent) {
		const el = event.target as HTMLElement | null;
		if (event.key !== "/" || !el || el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
		event.preventDefault();
		field?.querySelector("input")?.focus();
	}
</script>

<svelte:window {onkeydown} />

<section class="all-items" data-all-items aria-label="Items in every project">
	<div class="bar">
		<div class="field" bind:this={field}>
			<SearchField
				value={text}
				onchange={(value) => (text = value)}
				tokens={chips.map((chip) => ({ key: chip.key, value: chip.broken ? `${chip.value} (not understood)` : chip.value }))}
				placeholder="Filter items"
				shortcut="/"
				onremovetoken={(key) => {
					const chip = chips.find((c) => c.key === key);
					if (chip) onquery(withoutToken(q, chip.index));
				}}
				onsubmit={submit}
			/>
		</div>
		<span bind:this={filterAnchor}><Button size="sm" variant="ghost" icon="list-filter" haspopup="menu" expanded={filterOpen} onclick={() => (filterOpen = !filterOpen)}>Filter</Button></span>
		<Select label="Group" hideLabel size="sm" value={display.group} options={groupOptions} onchange={(value) => ondisplay({ group: value as AllItemsGroup })} />
		<Select label="Sort" hideLabel size="sm" value={display.sort} options={sortOptions} onchange={(value) => ondisplay({ sort: value as AllItemsSort })} />
		<Button size="sm" variant="ghost" icon={display.dir === "asc" ? "arrow-up" : "arrow-down"} onclick={() => ondisplay({ dir: display.dir === "asc" ? "desc" : "asc" })}>{display.dir === "asc" ? "Ascending" : "Descending"}</Button>
		<span bind:this={displayAnchor}><Button size="sm" variant="ghost" icon="sliders-horizontal" haspopup="menu" expanded={displayOpen} onclick={() => (displayOpen = !displayOpen)}>Display</Button></span>
		<Button size="sm" variant="ghost" icon="archive" pressed={archived} onclick={() => onarchived(!archived)}>Archived</Button>
	</div>

	{#if filterOpen}
		<Menu anchor={filterAnchor} label="Filter" onclose={() => (filterOpen = false)}>
			<div id="m-filter">
				{#each FILTER_MENU as entry (entry.field)}
					<MenuItem onselect={() => addField(entry.example)} hint={entry.example}>{entry.label}</MenuItem>
				{/each}
			</div>
		</Menu>
	{/if}
	{#if displayOpen}
		<Menu anchor={displayAnchor} label="Display options" onclose={() => (displayOpen = false)}>
			{#each ALL_COLUMNS as column (column)}
				<MenuItem toggle checked={shows(column)} onselect={() => oncolumn(column)}>{COLUMN_WORDS[column]}</MenuItem>
			{/each}
			<MenuDivider />
			<MenuItem toggle checked={display.group !== "none"} onselect={() => ondisplay({ group: display.group === "none" ? "project" : "none" })}>Show groups</MenuItem>
		</Menu>
	{/if}

	<div
		class="body"
		style:--cols={rowTemplate(display.columns)}
		style:--cols-stacked={rowTemplate(display.columns, "stacked")}
		style:--cols-phone={rowTemplate(display.columns, "phone")}
	>
		{#if error}
			<div class="p-empty">
				<div class="p-empty-title">Items could not be read</div>
				<div class="p-empty-text">{error}</div>
			</div>
		{:else if !groups.some((group) => group.items.length || group.count)}
			<div class="p-empty">
				<div class="p-empty-title">{loading ? "Loading…" : archived ? "Nothing archived" : "No items match"}</div>
				{#if !loading}<div class="p-empty-text">{archived ? "Deleted items stay here for 30 days." : "Change the filter, or add an item with ⌘K."}</div>{/if}
			</div>
		{:else}
			{#each groups as group (group.id)}
				{@const folded = !group.items.length && group.count > 0}
				<div class="p-list lined" role="group" aria-label={group.label} data-group={group.id}>
					{#if display.group !== "none"}
						{@const proj = display.group === "project" ? projects.get(group.id) : undefined}
						<button type="button" class="p-pgroup group-head" aria-expanded={!folded} onclick={() => ongroup(group.id)} data-group-head={group.id}>
							<span class="p-tw"><Icon name={folded ? "chevron-right" : "chevron-down"} size={14} class="p-i" /></span>
							{#if proj?.hue}<span class="p-pdot p-hue{proj.hue}" aria-hidden="true"></span>{/if}
							<span>{group.label}</span>
							{#if proj?.key}<span class="p-pgroup-key p-mono">{proj.key}</span>{/if}
							<span class="p-count">{group.count}</span>
						</button>
					{/if}
					{#each group.items as item (item.id)}
						{@const mark = statusMark(item.status)}
						{@const prio = PRIORITY_MARKS[item.priority]}
						{@const parent = parentOf(item)}
						{@const named = item.assigneeAgentId ? agents.get(item.assigneeAgentId) : undefined}
						{@const busy = agentBadge(item.agentState)}
						{@const person = item.assigneeUserId ? people.get(item.assigneeUserId) : undefined}
						{@const proj = projects.get(item.projectId)}
						<!-- Every cell of a field that is on is drawn, empty or not; `data-col` is the field it is. -->
						<a class="p-row item" href={href(item.key)} data-key={item.key}>
							{#if shows("priority")}<span class="col-priority" title={prio.label} data-col="priority">{#if prio.icon}<Icon name={prio.icon} size={14} class={`p-i p-t-${prio.tone}`} />{/if}</span>{/if}
							{#if shows("key")}<span class="p-row-meta col-key p-ell" data-col="key">{item.key}</span>{/if}
							{#if shows("status")}<span class="col-status" data-col="status"><Icon name={mark.icon} size={14} class={`p-i p-t-${mark.tone}`} label={mark.label} /></span>{/if}
							<span class="p-row-title col-title" title={item.title} data-col="title">{item.title}</span>
							<span class="col-parent p-c3 p-sm" title={parent ? (parent === "parent" ? "Part of another item" : `Part of ${parent}`) : undefined} data-col="parent">
								{#if parent}<Icon name="corner-down-right" size={13} class="p-i" /><span class="p-ell" data-row-relation>{parent === "parent" ? "sub-item" : parent}</span>{/if}
							</span>
							{#if shows("project")}
								<span class="col-project" title={proj?.name ?? projectName(item.projectId)} data-col="project">
									{#if proj}<span class="p-proj">{#if proj.hue}<span class="p-pdot p-hue{proj.hue}" aria-hidden="true"></span>{/if}<span class="p-ell">{proj.key ?? proj.name}</span></span>
									{:else}<span class="p-row-meta p-ell">{projectName(item.projectId)}</span>{/if}
								</span>
							{/if}
							<span class="col-agent" title={[named?.name, busy?.label].filter(Boolean).join(" · ") || undefined} data-col="agent">
								{#if named}<span data-row-agent><AgentMark {...agentMarkFor(named.provider)} size="sm" title={named.name} /></span>
								{:else if busy}<span data-row-agent><Icon name={busy.pulse ? "loader-circle" : "bot"} size={14} class={`p-i p-t-${busy.tone}`} label={busy.label} /></span>{/if}
							</span>
							{#if shows("assignee")}
								<span class="col-assignee" title={item.assigneeUserId ? (person ?? "Assigned") : undefined} data-col="assignee">
									{#if item.assigneeUserId}<span data-row-assignee><Avatar name={person ?? "?"} seed={item.assigneeUserId} size={20} /></span>{/if}
								</span>
							{/if}
							{#if shows("due")}<span class="p-row-meta col-due" title={item.dueOn ? `Due ${item.dueOn}` : undefined} data-col="due">{item.dueOn ?? ""}</span>{/if}
							{#if shows("updated")}<span class="p-row-meta col-updated" title={item.updatedAt} data-col="updated">{shortAgo(item.updatedAt)}</span>{/if}
						</a>
					{/each}
					{#if display.group !== "none" && group.items.length && group.count > group.items.length}
						<div class="p-row p-row-tight more-in"><span class="p-row-meta">{group.count - group.items.length} more in {group.label}</span></div>
					{/if}
				</div>
			{/each}
			{#if more}
				<div class="foot"><Button size="sm" variant="ghost" onclick={onmore}>Show more of {total}</Button></div>
			{/if}
		{/if}
	</div>
</section>

<style>
	.all-items {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
	}
	.bar {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
	}
	.field {
		flex: 1 1 260px;
		min-width: 0;
	}
	.body {
		/* Its rows fold to two lines by its width, not the window's. */
		container: all-items / inline-size;
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.group-head {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		border: 0;
		font-family: inherit;
		font-size: inherit;
		text-align: left;
		cursor: pointer;
	}
	.p-row {
		color: inherit;
		text-decoration: none;
	}
	.p-row.item {
		display: grid;
		column-gap: 8px;
		grid-template-columns: var(--cols);
		align-items: center;
	}
	.item > * {
		min-width: 0;
		margin: 0;
		text-align: left;
		white-space: nowrap;
	}
	.item > :is(.col-priority, .col-status, .col-parent, .col-project, .col-agent, .col-assignee),
	.item [data-row-agent],
	.item [data-row-assignee] {
		display: inline-flex;
		align-items: center;
	}
	.col-priority {
		grid-column: priority;
	}
	.col-key {
		grid-column: key;
	}
	.col-status {
		grid-column: status;
	}
	.col-title {
		grid-column: title;
	}
	.col-parent {
		grid-column: parent;
		gap: 4px;
	}
	.col-project {
		grid-column: project;
	}
	.col-project > .p-proj {
		flex: 0 1 auto;
		min-width: 0;
	}
	.col-agent {
		grid-column: agent;
	}
	.col-assignee {
		grid-column: assignee;
	}
	.col-due {
		grid-column: due;
	}
	.col-updated {
		grid-column: updated;
	}
	.item > :is(.col-due, .col-updated) {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* Narrow: the title has a line of its own, and every field keeps its place under it. */
	@container all-items (max-width: 720px) {
		.p-row.item {
			grid-template-columns: var(--cols-stacked);
			row-gap: 2px;
			height: auto;
			min-height: 44px;
			padding-block: var(--s-1);
		}
		.item > * {
			grid-row: 2;
		}
		.item > :is(.col-priority, .col-status, .col-title) {
			grid-row: 1;
		}
		.item > .col-title {
			grid-column: title / -1;
		}
		.item > .col-key {
			grid-column: 1 / key-end;
		}
	}
	/* A phone's width: no room for the item it is part of. */
	@container all-items (max-width: 480px) {
		.p-row.item {
			column-gap: 4px;
			grid-template-columns: var(--cols-phone);
		}
		.item > .col-parent {
			display: none;
		}
	}
	.more-in {
		padding-left: 32px;
	}
	.foot {
		display: flex;
		justify-content: center;
		padding: 8px;
	}
</style>
