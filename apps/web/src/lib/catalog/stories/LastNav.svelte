<script lang="ts">
	import { ListRow, NavItemMenu, WorkspaceNav, type ListItem, type NavBoard, type NavBoardDoc, type NavBoardGroup, type NavFootRow, type NavItemMenuArgs, type NavItemTarget, type NavKindSection, type NavPlace } from "@yard/shared/ui";
	import type { BoardIcon } from "@yard/shared/contract";

	let { open = true, boards: withBoards = true, runner = "connected" }: { open?: boolean; boards?: boolean; runner?: string } = $props();
	let navOpen = $derived(open);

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
		{ id: "projects", label: "Work", folded: kindFolded.projects, addLabel: "New work", onadd: () => (navNote = "new project"), items: [{ id: "pr1", title: "Restructure nav", href: "#project-pr1", icon: "layers", kind: "project", board: "dev", running: true }, { id: "pr2", title: "Billing export", href: "#project-pr2", icon: "layers", kind: "project", board: "dev", note: { label: "needs you", tone: "warn" } }] },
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
		const LABEL = { docs: "Docs", prototypes: "Prototypes", projects: "Work", research: "Investigate" } as const;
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

</script>

<div class="flex h-[740px] items-stretch border border-line">
	<WorkspaceNav
		open={navOpen}
		{places}
		boards={withBoards ? boards : undefined}
		onaddboard={() => (navNote = "new board")}
		renamingBoard={renaming}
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
		runner={{ label: runner === "offline" ? "Runner offline" : "Runner connected", tone: runner === "offline" ? "danger" : "ok", title: "runner-hel-1" }}
		ontoggle={(o) => (navOpen = o)}
		toggleKeys="Ctrl B"
		width={navWidth}
		resize={{ min: 200, max: 480, onresize: (width) => (navWidth = width), onend: () => (navNote = `width ${navWidth}`), onreset: () => (navWidth = 232) }}
		outline={current.startsWith("board:") ? tree : undefined}
		outlineCount={9}
	/>
</div>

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
