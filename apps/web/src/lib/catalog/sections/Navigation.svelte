<script lang="ts">
	import { BoardList, BoardViewSwitch, Icon, IconButton, ListRow, ListSection, PlaceBar, SidebarContainerRow, WorkspaceNav, type BoardView, type ListGroup, type ListItem, type NavBoard, type NavPlace } from "@yard/shared/ui";
	import type { BoardIcon } from "@yard/shared/contract";
	import Demo from "../Demo.svelte";

	// WorkspaceNav
	let navOpen = $state(true);
	let current = $state("board:dev");
	let renaming = $state<string | null>(null);
	let navNote = $state("nothing yet");
	let boardNames = $state<Record<string, string>>({ dev: "Dev", stats: "Stats", support: "Support threads" });
	let boardIcons = $state<Record<string, BoardIcon>>({ stats: "activity", support: "chat" });
	const places = $derived<NavPlace[]>([
		{ id: "start", label: "Quick start", icon: "check-circle", href: "#start", current: current === "start", note: { label: "2 of 5" } },
		{ id: "pinned", label: "Pinned", icon: "pin", href: "#pinned", current: current === "pinned", count: 9 },
		{ id: "monitors", label: "Monitors", icon: "activity", href: "#monitors", current: current === "monitors", note: { label: "6 to merge", tone: "warn" } },
		{ id: "files", label: "Files", icon: "folder", href: "#files", current: current === "files" },
	]);
	const boards = $derived<NavBoard[]>([
		{ id: "dev", name: boardNames.dev!, icon: boardIcons.dev, href: "#board:dev", current: current === "board:dev", tabs: 4, canEdit: true },
		{ id: "stats", name: boardNames.stats!, icon: boardIcons.stats, href: "#board:stats", current: current === "board:stats", tabs: 1, canEdit: true, canDelete: true },
		{ id: "support", name: boardNames.support!, icon: boardIcons.support, href: "#board:support", current: current === "board:support", tabs: 2, canEdit: true, canDelete: true },
	]);
	const outline: ListItem[] = [
		{ id: "spec", title: "Add bulk select to the asset library", icon: "file-text", state: { label: "Draft", tone: "neutral" } },
		{ id: "rules", title: "UI rules", icon: "layers", pinned: true, children: [{ id: "tokens", title: "Tokens only", icon: "note" }, { id: "undo", title: "Undo", icon: "note" }] },
		{ id: "atlas", title: "northport/atlas", icon: "repo", mono: true, pinned: true },
		{ id: "webhook", title: "Webhook delivery", icon: "activity" },
		{ id: "bulk", title: "Bulk select in the asset library", icon: "note" },
		{ id: "t1", title: "Support thread #4471", icon: "link" },
		{ id: "folders", title: "Folder sharing requests", icon: "note" },
	];
	let outlinePicked = $state("folders");

	// PlaceBar
	let phonePlace = $state("pinned");

	// BoardList
	const sections: ListGroup[] = [
		{
			id: "repos",
			label: "Repositories",
			count: 2,
			items: [
				{ id: "r1", title: "northport/atlas", icon: "repo", mono: true, detail: "2 highlights", meta: "On Dev, Alex, 3 days ago", pinned: true },
				{ id: "r2", title: "northport/design-tokens", icon: "repo", mono: true, meta: "On Dev, Hannah, last week", pinned: true },
			],
		},
		{
			id: "groups",
			label: "Groups",
			count: "1 group, 3 blocks",
			items: [
				{
					id: "g1",
					title: "UI rules",
					icon: "layers",
					meta: "On Dev, Hannah, 2 days ago",
					pinned: true,
					children: [
						{ id: "n1", title: "Tokens only", kind: "Note", detail: "Never raw hex." },
						{ id: "n2", title: "Undo", kind: "Note", detail: "Every destructive action offers Undo." },
						{ id: "c1", title: "apps/web/src/Button.svelte:1-14", kind: "Code", mono: true, detail: "From northport/atlas" },
					],
				},
			],
		},
		{
			id: "notes",
			label: "Notes and files",
			count: 3,
			items: [
				{ id: "n3", title: "How we ship", kind: "Note", meta: "On Dev, Alex, last week", pinned: true },
				{ id: "f1", title: "brand-guidelines.pdf", kind: "File", meta: "On Dev, Sam, Sep 19, 2026", pinned: true },
				{ id: "s1", title: "Add bulk select to the asset library", kind: "Spec", state: { label: "Draft", tone: "neutral" }, meta: "On Dev, Alex, just now" },
			],
		},
		{ id: "links", label: "Links", count: 1, items: [{ id: "l1", title: "API style guide", kind: "Link", detail: "docs.northport.dev", meta: "On Support threads", pinned: true }] },
	];
	let selected = $state.raw<ReadonlySet<string>>(new Set(["n3"]));
	let folded = $state.raw<ReadonlySet<string>>(new Set(["links"]));
	let listNote = $state("nothing yet");
	function fold(id: string, on: boolean) {
		const next = new Set(folded);
		if (on) next.add(id);
		else next.delete(id);
		folded = next;
	}

	// ListSection, ListRow
	let sectionOpen = $state(true);
	let rowPicked = $state("row-2");

	// BoardViewSwitch
	let view = $state<BoardView>("canvas");
</script>

<Demo
	name="WorkspaceNav"
	note="the one sidebar of a workspace: the places with a count or a few words, the boards with + and a menu on each row (Rename, Change icon, Move, Delete; never Delete on the first), each board with the icon picked for it from a fixed set, the projects with + (rows are SidebarContainerRow, with the merge queue and the done ones folded under them), and the open tab's blocks as a tree; collapsed it is a rail of icons; last: {navNote}"
	surface="deep"
>
	{#snippet children(theme)}
		<div class="flex h-[640px] items-stretch gap-6">
			<div class="flex border border-line">
				<WorkspaceNav
					open={navOpen}
					{places}
					{boards}
					onaddboard={() => (navNote = "new board")}
					renamingBoard={theme === "light" ? renaming : null}
					onboardrenamestart={(id) => (renaming = id)}
					onboardrename={(id, name) => ((renaming = null), name && (boardNames = { ...boardNames, [id]: name }))}
					onboardicon={(id, icon) => ((boardIcons = { ...boardIcons, [id]: icon }), (navNote = `icon of ${id}: ${icon}`))}
					onboardmove={(id, by) => (navNote = `move ${id} ${by}`)}
					onboarddelete={(id) => (navNote = `delete ${id}`)}
					onnavigate={(href) => (current = href.slice(1))}
					projectCount={3}
					onaddproject={() => (navNote = "new project")}
					ontoggle={(open) => (navOpen = open)}
					toggleKeys="Ctrl B"
					outline={current.startsWith("board:") ? tree : undefined}
					outlineCount={9}
				>
					{#snippet projects()}
						<SidebarContainerRow title="Bulk select for assets" status="ready" agentState="awaiting_input" additions={42} deletions={7} active={false} onselect={() => (navNote = "project")} />
						<SidebarContainerRow title="Monitors for atlas" status="done" agentState="idle" additions={120} deletions={3} active={false} criteria={{ done: 4, total: 4 }} onselect={() => (navNote = "project")} />
						<SidebarContainerRow title="Folder permissions" status="ready" agentState="running" additions={12} deletions={1} active={false} progress={{ done: 3, total: 9, source: "plan" }} onselect={() => (navNote = "project")} />
						<button type="button" class="flex min-h-9 w-full items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-body text-fg hover:bg-surface-hover"><Icon name="chevron-right" size={16} class="text-fg-muted" /><span class="flex-1">Done</span><span class="text-small text-fg-muted">12</span></button>
					{/snippet}
					{#snippet railProjects()}
						<span class="grid size-10 place-items-center text-warn-text"><Icon name="alert" size={16} label="Bulk select for assets: Needs input" /></span>
						<span class="grid size-10 place-items-center text-ok-text"><Icon name="check-circle" size={16} label="Monitors for atlas: Done" /></span>
					{/snippet}
				</WorkspaceNav>
			</div>
			<div class="flex border border-line">
				<WorkspaceNav open={false} {places} {boards} onnavigate={(href) => (current = href.slice(1))} projectCount={3} onaddproject={() => {}} ontoggle={() => {}}>
					{#snippet projects()}{/snippet}
					{#snippet railProjects()}
						<span class="grid size-10 place-items-center text-warn-text"><Icon name="alert" size={16} label="Bulk select for assets: Needs input" /></span>
						<span class="grid size-10 place-items-center text-ok-text"><Icon name="check-circle" size={16} label="Monitors for atlas: Done" /></span>
					{/snippet}
				</WorkspaceNav>
			</div>
		</div>
	{/snippet}
</Demo>

{#snippet tree()}
	<div role="tree" tabindex="-1" aria-label="Blocks on this tab" class="flex flex-col gap-0.5">
		{#each outline as item (item.id)}
			<ListRow {item} compact selected={outlinePicked === item.id} expanded={item.children ? true : undefined} tabbable={item.id === outline[0]!.id} onselect={() => (outlinePicked = item.id)} />
			{#each item.children ?? [] as child (child.id)}
				<ListRow item={child} depth={1} compact selected={outlinePicked === child.id} onselect={() => (outlinePicked = child.id)} />
			{/each}
		{/each}
	</div>
{/snippet}

<Demo name="PlaceBar" note="a phone's four places along the bottom: two pages and two lists (Boards, Projects), the current one marked, a dot where something waits" surface="deep">
	<div class="w-[390px] border border-line">
		<PlaceBar
			items={[
				{ id: "pinned", label: "Pinned", icon: "pin", href: "#pinned", current: phonePlace === "pinned" },
				{ id: "boards", label: "Boards", icon: "board", current: phonePlace === "boards" },
				{ id: "projects", label: "Projects", icon: "branch", current: phonePlace === "projects", dot: "1 needs you" },
				{ id: "monitors", label: "Monitors", icon: "activity", href: "#monitors", current: phonePlace === "monitors" },
			]}
			onpick={(id) => (phonePlace = id)}
		/>
	</div>
</Demo>

<Demo
	name="BoardList"
	note="the blocks of a tab, or everything pinned, in collapsible sections: click selects, Ctrl or Cmd adds, Shift takes the rows between, the arrows move and Space toggles; a group brings its blocks indented; one small action at the end of a row and one on a section's heading; last: {listNote}"
	surface="deep"
	column
>
	<div class="w-full max-w-[760px]">
		<BoardList label="Pinned blocks" {sections} {selected} {folded} onselect={(ids) => (selected = new Set(ids))} onfold={fold} onopen={(id) => (listNote = `open ${id}`)}>
			{#snippet trailing(item)}
				{#if item.pinned}<IconButton label="Unpin {item.title}" size={36} onclick={() => (listNote = `unpin ${item.id}`)}><Icon name="pin" size={16} class="text-accent-text" /></IconButton>{/if}
			{/snippet}
			{#snippet sectionAction(section)}
				{#if section.id === "repos"}<button type="button" class="min-h-9 rounded-control border-none bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover" onclick={() => (listNote = "add a repository")}>Add a repository</button>{/if}
			{/snippet}
		</BoardList>
	</div>
	<div class="w-[358px]">
		<BoardList label="Pinned blocks, on a phone" sections={sections.slice(0, 2)} selected={new Set()} folded={new Set()} onselect={() => {}} onfold={() => {}} />
	</div>
</Demo>

<Demo name="ListSection" note="one collapsible section of a list: its heading folds it and says what it holds; an action sits at the right end of the heading" surface="deep" column>
	<div class="w-full max-w-[560px]">
		<ListSection label="Notes and files" count={2} open={sectionOpen} ontoggle={() => (sectionOpen = !sectionOpen)} tree>
			<ListRow item={{ id: "a", title: "How we ship", kind: "Note", meta: "Alex, last week" }} />
			<ListRow item={{ id: "b", title: "brand-guidelines.pdf", kind: "File", meta: "Sam, 3 weeks ago" }} />
		</ListSection>
	</div>
	<div class="w-full max-w-[560px]">
		<ListSection label="Monitors" count={0} open={false} ontoggle={() => {}}>
			<span></span>
		</ListSection>
	</div>
</Demo>

<Demo name="ListRow" note="one block in a list: its kind as a word or a picture, its title, a state word, a quiet detail, who and when, and a trailing action; selected; indented in a group; compact for the sidebar's outline" surface="deep" column>
	<div role="tree" aria-label="Rows of a list" class="flex w-full max-w-[640px] flex-col divide-y divide-line rounded-panel border border-line bg-surface">
		<ListRow item={{ id: "row-1", title: "northport/atlas", icon: "repo", mono: true, detail: "2 highlights", meta: "Alex, 3 days ago", pinned: true }} selected={rowPicked === "row-1"} onselect={() => (rowPicked = "row-1")} />
		<ListRow item={{ id: "row-2", title: "Add bulk select to the asset library", kind: "Spec", state: { label: "Draft", tone: "neutral" }, meta: "Alex, just now" }} selected={rowPicked === "row-2"} onselect={() => (rowPicked = "row-2")} />
		<ListRow item={{ id: "row-3", title: "UI rules", icon: "layers", meta: "Hannah, 2 days ago" }} expanded selected={rowPicked === "row-3"} onselect={() => (rowPicked = "row-3")} />
		<ListRow item={{ id: "row-4", title: "Tokens only", kind: "Note", detail: "Never raw hex." }} depth={1} selected={rowPicked === "row-4"} onselect={() => (rowPicked = "row-4")} />
		<ListRow item={{ id: "row-5", title: "Checkout flow", kind: "Flow", state: { label: "Failing", tone: "danger" }, meta: "Sam, yesterday" }} selected={rowPicked === "row-5"} onselect={() => (rowPicked = "row-5")}>
			{#snippet trailing()}<IconButton label="Unpin Checkout flow" size={36}><Icon name="pin" size={16} class="text-accent-text" /></IconButton>{/snippet}
		</ListRow>
	</div>
	<div role="tree" aria-label="Rows of the sidebar's outline" class="flex w-[240px] flex-col gap-0.5">
		<ListRow item={{ id: "c-1", title: "UI rules", icon: "layers", pinned: true }} compact expanded />
		<ListRow item={{ id: "c-2", title: "Tokens only", icon: "note" }} compact depth={1} selected />
		<ListRow item={{ id: "c-3", title: "Add bulk select to the asset library", icon: "file-text", state: { label: "Draft", tone: "neutral" } }} compact />
	</div>
</Demo>

<Demo name="BoardViewSwitch" note="in a tab's bar: the same blocks on the canvas or as a list; a phone shows the two as icons. Showing: {view}" surface="deep">
	<BoardViewSwitch {view} onchange={(next) => (view = next)} />
	<BoardViewSwitch {view} compact onchange={(next) => (view = next)} />
</Demo>
