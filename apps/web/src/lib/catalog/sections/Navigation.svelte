<script lang="ts">
	import { BoardList, BoardViewSwitch, Icon, IconButton, ListRow, ListSection, InvestigationBar, ProjectStateCard, RequestField, SidebarContainerRow, WorkRow, WorkspaceNav, type BoardView, type ProjectState, type ListGroup, type ListItem, type NavBoard, type NavFootRow, type NavPlace, type RequestChip, type RequestKind } from "@yard/shared/ui";
	import type { BoardIcon } from "@yard/shared/contract";
	import Demo from "../Demo.svelte";

	// WorkspaceNav
	let navOpen = $state(true);
	let current = $state("board:dev");
	let renaming = $state<string | null>(null);
	let navNote = $state("nothing yet");
	/** What the sidebars have folded: the sections, the boards unfolded to their docs, the projects under Projects. */
	let navFolded = $state({ boards: false, work: false });
	let navExpanded = $state<Record<string, boolean>>({ dev: true, support: false });
	let navProjects = $state(true);
	/** The width the second sidebar was dragged to. */
	let navWidth = $state(232);
	let boardNames = $state<Record<string, string>>({ dev: "Dev", stats: "Stats", support: "Support threads" });
	let boardIcons = $state<Record<string, BoardIcon>>({ stats: "activity", support: "chat" });
	const places = $derived<NavPlace[]>([{ id: "home", label: "Home", icon: "home", href: "#home", current: current === "home" }]);
	const work = $derived<NavPlace[]>([
		{ id: "projects", label: "Projects", icon: "layers", href: "#projects", current: current === "projects", expanded: navProjects, count: 3, note: { label: "1 needs you", tone: "warn" } },
		{ id: "monitors", label: "Monitors", icon: "activity", href: "#monitors", current: current === "monitors", note: { label: "1 failing", tone: "danger" } },
		{ id: "insights", label: "Insights", icon: "table", href: "#insights", current: current === "insights" },
		{ id: "apps", label: "Apps", icon: "globe", href: "#apps", current: current === "apps", count: 3 },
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
			docs: [
				{ id: "d1", title: "Rethinking the board", href: "#doc:d1", icon: "file-text", current: current === "doc:d1", chats: 2, menu: true },
				{ id: "d2", title: "Design 1: How to work", href: "#doc:d2", icon: "file-text", current: current === "doc:d2", menu: true, ticked: true },
				{ id: "d3", title: "Untitled", href: "#doc:d3", icon: "file-text", current: current === "doc:d3", untitled: true, menu: true },
				{ id: "inv0", title: "Why is sign-in slow?", href: "#inv0", icon: "search", current: current === "inv0", running: true },
			],
			onadddoc: () => (navNote = "new doc"),
		},
		{ id: "stats", name: boardNames.stats!, icon: boardIcons.stats, href: "#board:stats", current: current === "board:stats", tabs: 1, canEdit: true, canDelete: true, restricted: true, canAccess: true },
		{ id: "support", name: boardNames.support!, icon: boardIcons.support, href: "#board:support", current: current === "board:support", tabs: 2, canEdit: true, canDelete: true, canAccess: true, expanded: navExpanded.support, rows: [{ id: "inv1", label: "Why do sign-ins fail on Safari?", icon: "search", href: "#inv1", current: current === "inv1", running: true }] },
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

	// RequestField
	let requestText = $state("");
	let requestKind = $state<RequestKind>("work");
	let barKind = $state<RequestKind>("spec");
	let requestChips = $state.raw<RequestChip[]>([
		{ id: "atlas", kind: "Repository", title: "northport/atlas", pinned: true },
		{ id: "rules", kind: "Group", title: "UI rules", pinned: true },
	]);
	let requestNote = $state("nothing yet");
	let barBranch = $state<string | null>(null);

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
	note="the one sidebar of a workspace, the same tree on every page, on stone (frame-stone) with the current place a lichen fill: Home with the collapse button, then Boards and Work, which fold from their headers like VS Code sections (folded, Work says what needs you; the second one has Work folded and is resized by its right edge). Each board has a chevron that unfolds it to its docs and investigations without going there (the open doc lichen, chat counts at the right, a ⋯ menu per doc, + New doc), + and a menu on each board (Rename, Change icon, Move, Access, Delete; never Access or Delete on the first), a lock on a board only some people can open. Under Work, Projects unfolds to the projects as compact rows (hover one for its state) while its name goes to its page; the open tab's blocks as a tree on a canvas tab, and at the foot Repositories, People and Settings as icons with the runner's state; collapsed it is a rail of icons; last: {navNote}"
	surface="deep"
>
	{#snippet children(theme)}
		<div class="flex h-[760px] items-stretch gap-6">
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
					onfold={(section) => (navFolded = { ...navFolded, [section]: !navFolded[section] })}
					onboardexpand={(id) => (navExpanded = { ...navExpanded, [id]: !navExpanded[id] })}
					ondocrename={(board, doc, title) => (navNote = `rename ${doc} of ${board}: ${title}`)}
					ondocarchive={(board, doc) => (navNote = `archive ${doc} of ${board}`)}
					ondocdelete={(board, doc) => (navNote = `delete ${doc} of ${board}`)}
					ondoctick={(board, doc) => (navNote = `tick ${doc} of ${board}`)}
					onplaceexpand={() => (navProjects = !navProjects)}
					children={projectRows}
					{work}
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
				<WorkspaceNav open {places} {boards} {work} {foot} runner={{ label: "Runner connected", tone: "ok" }} onnavigate={(href) => (current = href.slice(1))} folded={{ boards: false, work: true }} onfold={() => {}} ontoggle={() => {}} width={navWidth} resize={{ min: 200, max: 480, onresize: (width) => (navWidth = width), onend: () => (navNote = `width ${navWidth}`), onreset: () => (navWidth = 232) }} />
			</div>
			<div class="flex border border-line">
				<WorkspaceNav open={false} {places} {boards} {work} {foot} runner={{ label: "Runner offline", tone: "danger" }} onnavigate={(href) => (current = href.slice(1))} ontoggle={() => {}} />
			</div>
		</div>
	{/snippet}
</Demo>

{#snippet projectRows()}
	<div class="flex flex-col gap-px">
		<h3 class="m-0 flex min-h-7 items-center pl-[38px] text-small font-normal text-fg-muted">Needs you</h3>
		<SidebarContainerRow compact inset={34} icon={{ name: "chat", tone: "warn" }} title="Merge queue API rate limit" status="ready" agentState="awaiting_input" additions={64} deletions={12} active={false} blocked onselect={() => (navNote = "project")} oninfo={() => (navNote = "state")} />
		<h3 class="m-0 flex min-h-7 items-center pl-[38px] text-small font-normal text-fg-muted">Working</h3>
		<SidebarContainerRow compact inset={34} icon={{ name: "loader", spin: true }} title="Collapsible sidebar and resizable panels" status="ready" agentState="running" additions={214} deletions={38} active card={stateCard} onselect={() => (navNote = "project")} />
		<h3 class="m-0 flex min-h-7 items-center pl-[38px] text-small font-normal text-fg-muted">Ready</h3>
		<SidebarContainerRow compact inset={34} icon={{ name: "pull-request" }} note="Queued #2" title="Bulk select in the asset library" status="done" agentState="idle" additions={1284} deletions={356} active={false} onselect={() => (navNote = "project")} />
	</div>
{/snippet}

{#snippet stateCard()}
	<ProjectStateCard {...projectCard} onopen={() => (navNote = "open project")} />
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


<Demo name="RequestField" note="the one field a request is made with: the context as chips (a pin on pinned ones), the text, what comes back, and one primary button whose word follows the choice. cards is Home's layout; bar is the board's, with the chosen kind's sentence under it and a file attached for this request only; a repository chip with where the project starts (press its branch to switch to an existing branch), and an existing branch still to pick, which holds the button; last: {requestNote}" surface="deep" column>
	<div class="flex w-full max-w-[880px] flex-col gap-6">
		<RequestField
			layout="cards"
			value={requestText}
			placeholder="Fix the overlap in the sign-in dialog. Plan the onboarding flow. Find out why sign-in is slow."
			chips={requestChips}
			chipsNote="Your pinned blocks"
			kind={requestKind}
			modelLabel="Claude Opus, High"
			oninput={(value) => (requestText = value)}
			onkind={(kind) => (requestKind = kind)}
			onsubmit={() => (requestNote = `sent as ${requestKind}`)}
			onremovechip={(id) => (requestChips = requestChips.filter((chip) => chip.id !== id))}
			oneditcontext={() => (requestNote = "edit context")}
			onattach={(files) => (requestNote = `attach ${files.length}`)}
			onpickmodel={() => (requestNote = "pick model")}
			dictation={{ listening: false, supported: true, ontoggle: () => (requestNote = "dictate") }}
		/>
		<div class="w-full max-w-[760px]">
			<RequestField
				layout="bar"
				value="The two runner messages overlap in the sign-in dialog. Show one at a time."
				placeholder="Say what should happen with the selection."
				chips={[
					{ id: "n1", kind: "Note", title: "Fix signin dialog" },
					{ id: "i1", kind: "Image", title: "signin-overlap.png" },
				]}
				chipsNote="and 2 pinned"
				kind={barKind}
				attachments={[{ id: "a1", name: "console.log" }]}
				oninput={() => {}}
				onkind={(kind) => (barKind = kind)}
				onsubmit={() => (requestNote = `sent as ${barKind}`)}
				onremovechip={() => {}}
				oneditcontext={() => (requestNote = "edit context")}
				onattach={() => {}}
				onremoveattachment={() => {}}
				dictation={{ listening: false, supported: true, ontoggle: () => {} }}
				onclose={() => (requestNote = "closed")}
			/>
		</div>
		<!-- A repository chip carries where the project starts; the line names the start and the merge branches. -->
		<div class="w-full max-w-[760px]">
			<RequestField
				layout="bar"
				value="Finish the onboarding flow: add the default selection step."
				placeholder="Say what should happen with the selection."
				chips={[
					{ id: "repo", kind: "Repository", title: "ai-workspace", branch: { label: barBranch ?? "new from main", open: false } },
					{ id: "n2", kind: "Note", title: "Onboarding flow" },
				]}
				kind="work"
				branchLine={barBranch ? { kind: "existing", branch: barBranch, into: "main" } : { kind: "new", branch: "main", into: "main" }}
				oninput={() => {}}
				onkind={() => {}}
				onsubmit={() => (requestNote = `sent on ${barBranch ?? "a new branch"}`)}
				onremovechip={() => {}}
				onbranch={() => (barBranch = barBranch ? null : "feat/onboarding-flow")}
			/>
		</div>
		<div class="w-full max-w-[760px]">
			<RequestField
				layout="bar"
				value="Finish the onboarding flow."
				placeholder="Say what should happen with the selection."
				chips={[{ id: "repo", kind: "Repository", title: "ai-workspace", branch: { label: "pick a branch", open: true } }]}
				kind="spec"
				branchLine={{ kind: "new", branch: "main", into: "main", missing: "ai-workspace" }}
				oninput={() => {}}
				onkind={() => {}}
				onsubmit={() => {}}
				onremovechip={() => {}}
				onbranch={() => {}}
			/>
		</div>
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

<Demo name="BoardViewSwitch" note="in a tab's bar: the same blocks on the canvas or as a list; a phone shows the two as icons. Showing: {view}" surface="deep">
	<BoardViewSwitch {view} onchange={(next) => (view = next)} />
	<BoardViewSwitch {view} compact onchange={(next) => (view = next)} />
</Demo>
