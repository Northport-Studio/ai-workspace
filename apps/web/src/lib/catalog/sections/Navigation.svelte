<script lang="ts">
	import { BoardList, BoardViewSwitch, Composer, Icon, IconButton, ListRow, ListSection, InvestigationBar, NavItemMenu, SectionOverview, ProjectStateCard, WorkRow, WorkspaceNav, type BoardView, type ComposerChip, type ProjectState, type ListGroup, type ListItem, type NavBoard, type NavBoardDoc, type NavBoardGroup, type NavFootRow, type NavItemMenuArgs, type NavKindSection, type NavItemTarget, type NavPlace, type WorkMode } from "@yard/shared/ui";
	import type { BoardIcon } from "@yard/shared/contract";
	import Demo from "../Demo.svelte";

	// WorkspaceNav
	let navOpen = $state(true);
	let current = $state("board:dev");
	let renaming = $state<string | null>(null);
	let navNote = $state("nothing yet");
	/** What the sidebars have folded: Boards, the boards unfolded to their groups, and the groups folded to their header. */
	let navFolded = $state({ boards: false });
	let navExpanded = $state<Record<string, boolean>>({ dev: true, support: false });
	let navGroups = $state.raw<ReadonlySet<string>>(new Set(["support:prototypes"]));
	let filesOpen = $state(false);
	/** The width the second sidebar was dragged to. */
	let navWidth = $state(232);
	let boardNames = $state<Record<string, string>>({ dev: "Dev", stats: "Stats", support: "Support threads" });
	let boardIcons = $state<Record<string, BoardIcon>>({ stats: "activity", support: "chat" });
	const places = $derived<NavPlace[]>([
		{ id: "home", label: "Home", icon: "home", href: "#home", current: current === "home" },
		{ id: "files", label: "Files", icon: "folder", href: "#files", current: filesOpen, onselect: () => ((filesOpen = !filesOpen), (navNote = filesOpen ? "files open" : "files closed")) },
	]);
	const lower = $derived<NavPlace[]>([
		{ id: "monitors", label: "Monitors", icon: "activity", href: "#monitors", current: current === "monitors", note: { label: "1 failing", tone: "danger" } },
		{ id: "insights", label: "Insights", icon: "table", href: "#insights", current: current === "insights", count: 3 },
		{ id: "apps", label: "Apps", icon: "globe", href: "#apps", current: current === "apps", note: { label: "2 running", tone: "neutral" } },
		{ id: "feedback", label: "Feedback", icon: "feedback", href: "#feedback", current: current === "feedback", note: { label: "5 new", tone: "warn" } },
	]);
	/** The content sections: every doc, prototype, project and piece of research of the workspace, across boards. */
	let kindFolded = $state<Record<string, boolean>>({ research: true });
	const kinds = $derived<NavKindSection[]>([
		{ id: "docs", label: "Docs", folded: kindFolded.docs, addLabel: "New doc", onadd: () => (navNote = "new doc"), items: [{ id: "d1", title: "Launch plan", href: "#doc-d1", icon: "file-text", board: "dev", current: current === "doc-d1" }, { id: "d2", title: "Onboarding notes", href: "#doc-d2", icon: "file-text", board: "support", chats: 2 }] },
		{ id: "prototypes", label: "Prototypes", folded: kindFolded.prototypes, addLabel: "New prototype", onadd: () => (navNote = "new prototype"), items: [{ id: "p1", title: "Checkout flow", href: "#proto-p1", icon: "monitor", kind: "prototype", board: "dev" }] },
		{ id: "projects", label: "Projects", folded: kindFolded.projects, addLabel: "New project", onadd: () => (navNote = "new project"), items: [{ id: "pr1", title: "Restructure nav", href: "#project-pr1", icon: "layers", kind: "project", board: "dev", running: true }, { id: "pr2", title: "Billing export", href: "#project-pr2", icon: "layers", kind: "project", board: "dev", note: { label: "needs you", tone: "warn" } }] },
		{ id: "research", label: "Investigate", folded: kindFolded.research, addLabel: "New investigation", onadd: () => (navNote = "new research"), items: [{ id: "r1", title: "How do teams use boards?", href: "#research-r1", icon: "search", kind: "research", board: "dev" }] },
	]);
	const foot: NavFootRow[] = [
		{ id: "repositories", label: "Repositories", icon: "repo", count: 1 },
		{ id: "people", label: "People", icon: "users", count: 3 },
		{ id: "settings", label: "Settings", icon: "gear" },
	];
	const boards = $derived<NavBoard[]>([
		{
			id: "dev",
			name: boardNames.dev!,
			icon: boardIcons.dev,
			href: "#board:dev",
			current: current === "board:dev",
			canEdit: true,
			expanded: navExpanded.dev,
			groups: groupsOf("dev", {
				docs: [
					{ id: "d1", title: "Rethinking the board", href: "#doc:d1", icon: "file-text", current: current === "doc:d1", chats: 2, menu: true },
					{ id: "d2", title: "Design 1: How to work", href: "#doc:d2", icon: "file-text", current: current === "doc:d2", menu: true, ticked: true },
					{ id: "d3", title: "Untitled", href: "#doc:d3", icon: "file-text", current: current === "doc:d3", untitled: true, menu: true },
					{ id: "d4", title: "Old notes", href: "#doc:d4", icon: "file-text", current: current === "doc:d4", archived: true, menu: true },
				],
				prototypes: [{ id: "p1", title: "Unified sidebar", href: "#p1", icon: "monitor", kind: "prototype", current: current === "p1", menu: true }],
				projects: [
					{ id: "c1", title: "Fix sign-in latency", href: "#c1", icon: "layers", kind: "project", current: current === "c1", note: { label: "needs you", tone: "warn" }, menu: true },
					{ id: "c2", title: "Board redesign spec", href: "#c2", icon: "layers", kind: "project", current: current === "c2", running: true, menu: true },
				],
				research: [{ id: "inv0", title: "Why is sign-in slow?", href: "#inv0", icon: "search", kind: "research", current: current === "inv0", running: true, menu: true }],
			}),
			onadddoc: () => (navNote = "new doc"),
		},
		{ id: "stats", name: boardNames.stats!, icon: boardIcons.stats, href: "#board:stats", current: current === "board:stats", tabs: 1, canEdit: true, canDelete: true, restricted: true, canAccess: true },
		{
			id: "support",
			name: boardNames.support!,
			icon: boardIcons.support,
			href: "#board:support",
			current: current === "board:support",
			tabs: 2,
			canEdit: true,
			canDelete: true,
			canAccess: true,
			expanded: navExpanded.support,
			// Not loaded yet: its docs and prototypes are not known ("Open the board").
			groups: groupsOf("support", { docs: undefined, prototypes: undefined, projects: [], research: [{ id: "inv1", title: "Why do sign-ins fail on Safari?", href: "#inv1", icon: "search", kind: "research", current: current === "inv1", running: true, menu: true }] }),
		},
	]);
	function groupsOf(board: string, rows: Partial<Record<NavBoardGroup["id"], NavBoardDoc[] | undefined>>): NavBoardGroup[] {
		const LABEL = { docs: "Docs", prototypes: "Prototypes", projects: "Projects", research: "Investigate" } as const;
		return (["docs", "prototypes", "projects", "research"] as const).map((id) => ({ id, label: LABEL[id], items: rows[id], folded: navGroups.has(`${board}:${id}`) }));
	}
	function foldGroup(board: string, group: string) {
		const next = new Set(navGroups);
		if (!next.delete(`${board}:${group}`)) next.add(`${board}:${group}`);
		navGroups = next;
	}

	// NavItemMenu
	let itemAnchor = $state<HTMLElement | null>(null);
	let itemNote = $state("nothing yet");
	const TARGETS: NavItemTarget[] = [
		{ id: "d1", title: "Rethinking the board", kind: "doc", icon: "file-text", group: "Open now" },
		{ id: "d2", title: "Design 1: How to work", kind: "doc", icon: "file-text", group: "On Development" },
		{ id: "d3", title: "Design 3: References and tabs", kind: "doc", icon: "file-text", group: "On Development" },
	];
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

	// Composer (work)
	let requestText = $state("");
	let requestMode = $state<WorkMode>("work");
	let requestSpecFirst = $state(false);
	let requestChips = $state.raw<ComposerChip[]>([
		{ id: "dev", label: "Development", kind: "board", icon: "board" },
		{ id: "atlas", label: "northport/atlas", kind: "Repository", icon: "repo" },
	]);
	let requestNote = $state("nothing yet");

	const projectCard: ProjectState = {
		title: "Collapsible sidebar and resizable panels",
		status: { label: "Working", tone: "info" },
		repo: { name: "ai-workspace", branch: "ctr/collapsible-sidebar" },
		steps: [
			{ text: "Read WorkspaceNav.svelte and the layout", state: "done" },
			{ text: "Add the rail and its toggle", state: "done" },
			{ text: "Add the resize handle", state: "active" },
			{ text: "Keep the width per person", state: "todo" },
			{ text: "Tests and a screenshot", state: "todo" },
		],
		agent: "Claude Code",
		additions: 214,
		deletions: 38,
		checks: { label: "Not run", tone: "neutral" },
		update: { when: "1m ago", text: "Rail and toggle work; adding a drag handle on the sidebar's right edge, clamped to 220–420 px." },
		started: { by: "Henrik", when: "14m ago" },
	};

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
	note="the one sidebar of a workspace, the same tree on every page, on stone (frame-stone) with the current place a lichen fill: Home with the collapse button and Files (a toggle for the Files panel beside it), then Monitors, Insights, Apps and Feedback, then Docs, Prototypes, Projects and Investigate as sections of their own (each folds from its header with its count and a + that starts the composer in its mode, and lists every item of the workspace. Boards, when given, follow as a VS Code-style section (the workspace sidebar leaves it out). Each board has a chevron that unfolds it without going there into Docs, Prototypes, Projects and Research, each with its count and folding on its own (a project that needs you says so in the warning colour, a dot while something runs; the open doc lichen, chat counts at the right, + New doc, archived docs folded away; a board not loaded yet offers Open the board). Every row has a ⋯ menu (NavItemMenu) and drags into the work composer. + and a menu on each board (Rename, Change icon, Move, Access, Delete; never Access or Delete on the first), a lock on a board only some people can open. The places show their status; the open tab's blocks as a tree on a canvas tab, and at the foot Repositories, People and Settings as icons with the runner's state; the second one is resized by its right edge; collapsed it is a rail of icons; last: {navNote}"
	surface="deep"
>
	{#snippet children(theme)}
		<div class="flex h-[860px] items-stretch gap-6">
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
					onboardaccess={(id) => (navNote = `access of ${id}`)}
					onboarddelete={(id) => (navNote = `delete ${id}`)}
					onnavigate={(href) => (current = href.slice(1))}
					folded={navFolded}
					onfold={() => (navFolded = { boards: !navFolded.boards })}
					onboardexpand={(id) => (navExpanded = { ...navExpanded, [id]: !navExpanded[id] })}
					ongroupfold={foldGroup}
					itemMenu={navItemMenu}
					onitemrename={(board, item, title) => (navNote = `rename ${item.id} of ${board}: ${title}`)}
					onitemdrag={(board, item, event) => (event.dataTransfer?.setData("text/plain", item.title), (navNote = `drag ${item.id} of ${board}`))}
					{lower}
					{kinds}
					onkindfold={(kind) => (kindFolded = { ...kindFolded, [kind]: !kindFolded[kind] })}
					{foot}
					onfoot={(id) => (navNote = id)}
					runner={{ label: "Runner connected", tone: "ok", title: "runner-hel-1" }}
					ontoggle={(open) => (navOpen = open)}
					toggleKeys="Ctrl B"
					outline={current.startsWith("board:") ? tree : undefined}
					outlineCount={9}
				/>
			</div>
			<div class="flex border border-line">
				<WorkspaceNav open {places} {lower} {kinds} {foot} runner={{ label: "Runner connected", tone: "ok" }} onnavigate={(href) => (current = href.slice(1))} folded={{ boards: false }} onfold={() => {}} ontoggle={() => {}} width={navWidth} resize={{ min: 200, max: 480, onresize: (width) => (navWidth = width), onend: () => (navNote = `width ${navWidth}`), onreset: () => (navWidth = 232) }} />
			</div>
			<div class="flex border border-line">
				<WorkspaceNav open={false} {places} {boards} {lower} {foot} runner={{ label: "Runner offline", tone: "danger" }} onnavigate={(href) => (current = href.slice(1))} ontoggle={() => {}} />
			</div>
		</div>
	{/snippet}
</Demo>

{#snippet navItemMenu({ item, anchor, onclose, rename }: NavItemMenuArgs)}
	{@const kind = item.kind ?? "doc"}
	<NavItemMenu
		{anchor}
		{kind}
		title={item.title}
		icon={item.icon}
		board="Development"
		edited={kind === "project" ? "2h ago" : undefined}
		references={kind === "doc" ? 6 : undefined}
		{onclose}
		onstartwork={() => (navNote = `start work from ${item.id}`)}
		onnewchat={() => (navNote = `new chat on ${item.id}`)}
		onopenbeside={() => (navNote = `open ${item.id} beside`)}
		onaddtocomposer={() => (navNote = `add ${item.id} to the composer`)}
		onmention={() => (navNote = `mention ${item.id}`)}
		targets={TARGETS.filter((target) => target.id !== item.id)}
		onreference={(target) => (navNote = `reference ${item.id} in ${target.id}`)}
		oncopylink={() => (navNote = `copy link of ${item.id}`)}
		onrename={rename}
		onduplicate={kind === "doc" ? () => (navNote = `duplicate ${item.id}`) : undefined}
		ticked={item.ticked}
		ontick={kind === "doc" ? () => (navNote = `tick ${item.id}`) : undefined}
		archiveLabel={kind === "project" ? "Close project" : item.archived ? "Restore" : "Archive"}
		onarchive={kind === "prototype" ? undefined : () => (navNote = `archive ${item.id}`)}
		ondelete={kind === "doc" ? () => (navNote = `delete ${item.id}`) : undefined}
	/>
{/snippet}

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

<Demo name="ProjectStateCard" note="where a project stands, as the card beside a project row in the sidebar (on hover or keyboard focus) and a phone's sheet behind ⓘ show it: status, repository and branch, step N of M with a segmented bar and the steps, agent, changes, checks, last update, who started it, and Open" surface="deep">
	<div class="w-[340px] overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<ProjectStateCard {...projectCard} onopen={() => (navNote = "open project")} />
	</div>
</Demo>


<Demo name="NavItemMenu" note="the ⋯ menu of a doc, prototype, project or research row in the sidebar: what it is (kind, board, when it changed, references); Start work, New chat and Open beside; Use it as context (Add to the open composer while one is open, Mention in this chat, Reference in… a searchable list of docs beside it); Copy link, Rename, Duplicate and Tick for a doc; Archive (Close project for a project) and Delete. Commands the host leaves out are not shown (second: a project, no composer open); last: {itemNote}" surface="deep">
	{#snippet children(theme)}
		<button type="button" class="h-9 rounded-control border border-line-strong bg-surface px-3 text-small text-fg" onclick={(event) => theme === "light" && (itemAnchor = event.currentTarget)}>Open the menu of a doc</button>
		{#if theme === "light" && itemAnchor}
			<NavItemMenu
				anchor={itemAnchor}
				kind="doc"
				title="Design 2: Avoid and craft"
				icon="file-text"
				board="Development"
				references={6}
				onclose={() => (itemAnchor = null)}
				onstartwork={() => (itemNote = "start work")}
				onnewchat={() => (itemNote = "new chat")}
				onopenbeside={() => (itemNote = "open beside")}
				onaddtocomposer={() => (itemNote = "add to the composer")}
				onmention={() => (itemNote = "mention")}
				targets={TARGETS}
				onreference={(target) => (itemNote = `reference in ${target.title}`)}
				oncopylink={() => (itemNote = "copy link")}
				onrename={() => (itemNote = "rename")}
				onduplicate={() => (itemNote = "duplicate")}
				ontick={() => (itemNote = "tick")}
				onarchive={() => (itemNote = "archive")}
				ondelete={() => (itemNote = "delete")}
			/>
		{/if}
	{/snippet}
</Demo>

<Demo name="Composer" note="the work variant as Home has it: the context as chips with +, the text, the modes, Create a spec first and the button that follows it, where the project is made, the model and the mic; last: {requestNote}" surface="deep" column>
	<div class="w-full max-w-[880px]">
		<Composer
			variant="work"
			value={requestText}
			placeholder="Describe it. Paste, write, drop files, or @ a doc or repo."
			attachments={[]}
			oninput={(value) => (requestText = value)}
			onsend={() => (requestNote = `started as ${requestMode}`)}
			onattach={(files) => (requestNote = `attach ${files.length}`)}
			onremoveattachment={() => {}}
			mode={requestMode}
			onmode={(mode) => (requestMode = mode)}
			specFirst={requestSpecFirst}
			onspecfirst={(on) => (requestSpecFirst = on)}
			target={{ value: "dev", options: [{ id: "dev", label: "New project in Development" }, { id: "mkt", label: "New project in Marketing" }], onchange: (id) => (requestNote = `target ${id}`) }}
			chips={requestChips}
			onremovechip={(id) => (requestChips = requestChips.filter((chip) => chip.id !== id))}
			onaddchip={() => (requestNote = "add context")}
			modelLabel="Opus 5.5 · High"
			onpickmodel={() => (requestNote = "pick model")}
			dictation={{ listening: false, supported: true, ontoggle: () => (requestNote = "dictate") }}
		/>
	</div>
</Demo>

<Demo name="WorkRow" note="what is under way or waits for a person, as Home lists it under Needs you and In progress: the name, the status with one line of detail, the size of the change and one action" surface="deep" column>
	<div class="flex w-full max-w-[820px] flex-col divide-y divide-line rounded-panel border border-line bg-surface">
		<WorkRow title="Merge queue API rate limit" href="#p1" status={{ label: "Needs input", tone: "warn" }} detail="The agent asks which limit applies per organisation" action="Answer" prominent onopen={() => (requestNote = "answer")} />
		<WorkRow title="Emails sent should look like the app" href="#p2" status={{ label: "Ready for review", tone: "ok" }} detail="6 of 6 criteria done" additions={418} deletions={203} action="Review" prominent onopen={() => (requestNote = "review")} />
		<WorkRow title="Rework the docked chat panel" href="#p3" status={{ label: "Working", tone: "info" }} detail="4 of 9 steps done" additions={212} deletions={87} action="Open" onopen={() => (requestNote = "open")} />
		<WorkRow title="Slow sign-in" href="#i1" status={{ label: "Investigating", tone: "info" }} detail="Posts to a tab of the board Dev" action="Open" onopen={() => (requestNote = "open")} />
	</div>
</Demo>

<Demo name="InvestigationBar" note="the bar over an investigation's tab: Investigating with the agent's last step; Finished with the number of blocks posted and what they can be used for; stopped with what happened and Ask again" surface="deep" column>
	<div class="flex w-full max-w-[880px] flex-col gap-3">
		<div class="border border-line"><InvestigationBar state="running" step="Reading apps/api/src/auth/session.ts" /></div>
		<div class="border border-line">
			<InvestigationBar
				state="finished"
				blocks={6}
				actions={[
					{ id: "work", label: "Start work", hint: "An agent starts at once, with this tab as context" },
					{ id: "spec", label: "Write spec", hint: "A plan to edit first, with this tab as context" },
					{ id: "prototype", label: "Build prototype", hint: "Screens to review, with this tab as context" },
				]}
				onaction={(id) => (requestNote = `continue as ${id}`)}
			/>
		</div>
		<div class="border border-line"><InvestigationBar state="failed" error="The runner went offline while the agent was reading the repository." onaskagain={() => (requestNote = "ask again")} /></div>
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

<Demo name="SectionOverview" note="the overview page of a sidebar section (Docs, Prototypes, Projects, Investigate): its items as cards with a preview, an excerpt or a state, a search field once there is more than one, a New button and an empty state; each card links to its item and keeps the ⋯ menu" surface="deep" column>
	<div class="flex h-[420px] w-full max-w-[860px] overflow-hidden rounded-panel border border-line bg-canvas">
		<SectionOverview
			kind="docs"
			title="Docs"
			icon="file-text"
			lead="Write things down with the agent."
			newLabel="New doc"
			onnew={() => (navNote = "new doc from overview")}
			empty="No docs yet."
			items={[
				{ id: "o1", title: "Launch plan", href: "#o1", excerpt: "Goals for the quarter, who owns what and the dates we agreed on with support.", meta: ["created 2d ago", "2 chats"] },
				{ id: "o2", title: "Untitled", href: "#o2", untitled: true, excerpt: "Empty so far.", meta: ["created just now"] },
			]}
		/>
	</div>
</Demo>

<Demo name="BoardViewSwitch" note="in a tab's bar: the same blocks on the canvas or as a list; a phone shows the two as icons. Showing: {view}" surface="deep">
	<BoardViewSwitch {view} onchange={(next) => (view = next)} />
	<BoardViewSwitch {view} compact onchange={(next) => (view = next)} />
</Demo>
