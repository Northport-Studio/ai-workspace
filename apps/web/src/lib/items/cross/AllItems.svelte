<script lang="ts">
	import { formatFilter, parseFilter } from "@yard/shared/item";
	import type { ItemSummary } from "@yard/shared/contract";
	import { AgentMark, agentMarkFor, Avatar, Button, Icon, Menu, MenuDivider, MenuItem, SearchField, Select } from "@yard/shared/ui";
	import { agentBadge, PRIORITY_MARKS, runLabel, shortAgo, stateWords, statusMark } from "../format.ts";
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
		SORT_WORDS,
		withoutToken,
	} from "./all-items.svelte.ts";

	/**
	 * Items across every project (W21): the filter token bar with `#m-filter` (+ Filter), Group, Sort, Display options
	 * and Archived, then the rows in collapsible groups (by project by default). Stateless: the w7-items page for the
	 * `all` scope makes `AllItemsState` and hands its fields here.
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
	/** Every row has the same columns, whatever it holds: an empty one keeps its place. */
	const template = $derived(
		[shows("status") && "16px", shows("key") && "76px", "minmax(0, 1fr)", shows("project") && "88px", shows("status") && "150px", "22px", shows("assignee") && "22px", shows("due") && "84px", shows("priority") && "16px", shows("updated") && "52px"].filter(Boolean).join(" "),
	);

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

	<div class="body">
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
						<a class="p-row item" href={href(item.key)} data-key={item.key} style:--cols={template}>
							{#if shows("status")}<Icon name={mark.icon} size={14} class={`p-i p-t-${mark.tone}`} label={mark.label} />{/if}
							{#if shows("key")}<span class="p-row-meta p-mono p-ell">{item.key}</span>{/if}
							<span class="name">
								<span class="p-ell" title={item.title}>{item.title}</span>
								{#if parent}<span class="links p-c3 p-sm" title={parent === "parent" ? "Part of another item" : `Part of ${parent}`} data-row-relation><Icon name="corner-down-right" size={13} class="p-i" />{parent === "parent" ? "sub-item" : parent}</span>{/if}
							</span>
							{#if shows("project")}
								{#if proj}<span class="p-proj wide" title={proj.name}>{#if proj.hue}<span class="p-pdot p-hue{proj.hue}" aria-hidden="true"></span>{/if}{proj.key ?? proj.name}</span>
								{:else}<span class="p-row-meta p-ell wide">{projectName(item.projectId)}</span>{/if}
							{/if}
							{#if shows("status")}<span class={["p-sm p-ell wide", item.status === "planned" || item.status === "done" ? "p-c3" : `p-t-${mark.tone}`]} title={runLabel(item.run) ?? undefined} data-row-state>{stateWords(item)}</span>{/if}
							<span class="p-avatars wide" title={[named?.name, busy?.label].filter(Boolean).join(" · ") || undefined} data-row-agent={named || busy ? "" : undefined}>
								{#if named}<AgentMark {...agentMarkFor(named.provider)} size="sm" title={named.name} />
								{:else if busy}<Icon name={busy.pulse ? "loader-circle" : "bot"} size={14} class={`p-i p-t-${busy.tone}`} label={busy.label} />{/if}
							</span>
							{#if shows("assignee")}
								<span class="p-avatars wide" title={item.assigneeUserId ? (person ?? "Assigned") : undefined} data-row-assignee={item.assigneeUserId ? "" : undefined}>{#if item.assigneeUserId}<Avatar name={person ?? "?"} seed={item.assigneeUserId} size={20} />{/if}</span>
							{/if}
							{#if shows("due")}<span class="p-row-meta wide">{item.dueOn ?? ""}</span>{/if}
							{#if shows("priority")}<span class="cell-icon wide" title={prio.label}>{#if prio.icon}<Icon name={prio.icon} size={14} class={`p-i p-t-${prio.tone}`} />{/if}</span>{/if}
							{#if shows("updated")}<span class="p-row-meta end">{shortAgo(item.updatedAt)}</span>{/if}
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
	.links {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		flex: none;
		white-space: nowrap;
	}
	.p-row.item {
		display: grid;
		grid-template-columns: var(--cols);
		align-items: center;
		column-gap: var(--s2);
	}
	.p-row.item > :global(*) {
		min-width: 0;
		margin: 0;
	}
	.name {
		display: flex;
		align-items: center;
		gap: var(--s2);
	}
	.end {
		text-align: right;
		white-space: nowrap;
	}
	/* Phone: the title keeps the room; what is not its state's mark, key or time goes. */
	@media (max-width: 640px) {
		.p-row.item {
			display: flex;
		}
		.name {
			flex: 1;
		}
		.p-row.item > :global(.wide),
		.links {
			display: none;
		}
	}
	.p-row {
		color: inherit;
		text-decoration: none;
	}
	.cell-icon {
		display: inline-flex;
		width: 14px;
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
