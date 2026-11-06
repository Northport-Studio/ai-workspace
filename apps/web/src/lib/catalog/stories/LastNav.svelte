<script lang="ts">
	import { Icon, IconButton, ListRow, NavItemMenu, Sidebar, movePane, NAV_PANE_IDS, type ListItem, type NavDoc, type NavItemMenuArgs, type NavItemTarget, type NavKindSection, type NavPane, type NavPaneId } from "@yard/shared/ui";

	let { folded: startFolded = "none", canvas = false, goals = true, drawer = false, viewer = false, runner = "connected", selected = false }: { folded?: string; canvas?: boolean; goals?: boolean; drawer?: boolean; viewer?: boolean; runner?: string; selected?: boolean } = $props();

	// svelte-ignore state_referenced_locally
	let panesFolded = $state<string[]>(startFolded === "none" ? [] : [startFolded]);
	$effect(() => {
		panesFolded = startFolded === "none" ? [] : [startFolded];
	});
	let sizes = $state<Partial<Record<NavPane["id"], number>>>({});
	let quietOpen = $state(false);
	/** The panes' order, as dragging their headers leaves it. */
	let paneOrder = $state<NavPaneId[]>([...NAV_PANE_IDS]);
	/** Resources' folders' order, as dragging their headers leaves it. */
	let folderOrder = $state<string[]>(["docs", "prototypes", "canvases", "repos"]);
	let current = $state("c2");
	let navNote = $state("nothing yet");
	/** The width the list was dragged to. */
	let navWidth = $state(272);
	/** Folded sections: Resources' kind folders start folded, Docs is open to show a folder's rows. */
	let folded = $state<Record<string, boolean>>({ prototypes: true, canvases: true, repos: true });

	/** Picked with ⌘/Ctrl-click for a bulk action: the open project and one more, each with its check. */
	const picked = $derived(selected ? new Set([current, "c4"]) : new Set<string>());
	const row = (id: string, title: string, icon: NavDoc["icon"], extra: Partial<NavDoc> = {}): NavDoc => ({ id, title, href: `#${id}`, icon, current: current === id, selected: extra.kind === "project" && picked.has(id), menu: true, ...extra });
	const child = (id: string, title: string, icon: NavDoc["icon"], extra: Partial<NavDoc> = {}): NavDoc => row(id, title, icon, { depth: 1, menu: false, kind: "view", ...extra });
	const section = (id: NavKindSection["id"], label: string, items: NavDoc[], extra: Partial<NavKindSection> = {}): NavKindSection => ({ id, label, items, folded: !!folded[id], ...extra });

	const projectRows = $derived([
		row("c1", "Publish a box port on a hosting runner", "layers", { kind: "project", status: { label: "Needs you", tone: "warn" }, note: { label: "2 questions", tone: "warn" } }),
		row("c2", "Consolidate duplicate components", "layers", { kind: "project", status: { label: "Working", tone: "info", spin: true } }),
		row("c3", "Add Qwen Code and opencode agents", "layers", { kind: "project", status: { label: "Working", tone: "info", spin: true } }),
		row("c4", "Auto-delete closed projects", "layers", { kind: "project", status: { label: "Ready", tone: "ok" } }),
	]);
	const resourceRows = $derived<Record<string, NavDoc[]>>({
		recent: [row("d1", "Pricing notes", "file-text"), row("p1", "Goals, re-imagined", "square-dashed", { kind: "prototype", dot: "warn" }), row("r1", "atlas", "repo", { kind: "repo", mono: true, branch: "main" }), row("v1", "Launch", "grid", { kind: "canvas" })],
		docs: [row("d1", "Pricing notes", "file-text"), row("d2", "Onboarding checklist", "file-text", { chats: 2 }), row("d3", "Runner hosting FAQ", "file-text"), ...["Release notes 2.4", "Support macros", "Hiring plan", "Brand voice", "Q3 retro", "API changelog"].map((title, at) => row(`d${at + 4}`, title, "file-text"))],
		prototypes: [row("p1", "Goals, re-imagined", "square-dashed", { kind: "prototype", dot: "warn" }), row("p2", "One top bar everywhere", "square-dashed", { kind: "prototype", mark: { icon: "layers", label: "In a project" } })],
		canvases: [row("v1", "Launch", "grid", { kind: "canvas" })],
		repos: [row("r1", "atlas", "repo", { kind: "repo", mono: true, branch: "main" }), row("r2", "atlas-docs", "repo", { kind: "repo", mono: true, branch: "release/2.4" })],
	});
	const recentPane = $derived<NavPane>({ id: "recent", label: "Recent", folded: panesFolded.includes("recent"), size: sizes.recent, sections: [section("recent", "Recent", resourceRows.recent!, { headless: true, empty: "Nothing opened yet" })] });
	const folders = $derived<Record<string, NavKindSection>>({
		docs: section("docs", "Docs", resourceRows.docs!, { folder: true, limit: 8, onadd: () => (navNote = "new doc"), addLabel: "New doc" }),
		prototypes: section("prototypes", "Prototypes", resourceRows.prototypes!, { folder: true, limit: 8, more: { label: "All prototypes", href: "#prototypes" } }),
		canvases: section("canvases", "Sheets", resourceRows.canvases!, { folder: true, limit: 8, onadd: () => (navNote = "new sheet"), addLabel: "New sheet" }),
		repos: section("repos", "Repos", resourceRows.repos!, { folder: true, limit: 8, onadd: () => (navNote = "connect"), addLabel: "Connect a repository" }),
	});
	const panes = $derived<NavPane[]>(paneOrder.map((id) => panesById[id]));
	const panesById = $derived<Record<NavPaneId, NavPane>>(Object.fromEntries([
		{ id: "workspace", label: "Workspace", folded: panesFolded.includes("workspace"), sections: [section("workspace", "Workspace", [row("overview", "Overview", "home", { kind: "view", menu: false, mark: { icon: "pin", label: "7 pinned" }, count: 7 })], { headless: true })] },
		{
			id: "projects",
			label: "Projects",
			folded: panesFolded.includes("projects"),
			size: sizes.projects,
			actions: projectsActions,
			sections: [section("projects", "Projects", projectRows, { headless: true })],
			quiet: { label: "1 draft · 3 earlier", open: quietOpen, ontoggle: () => (quietOpen = !quietOpen), sections: [section("drafts", "Drafts", [row("c5", "Billing export", "layers", { kind: "project" })], { headless: true })] },
			links: [{ id: "closed", label: "Closed projects", href: "#closed" }],
		},
		recentPane,
		{
			id: "resources",
			label: "Resources",
			folded: panesFolded.includes("resources"),
			size: sizes.resources,
			actions: resourcesActions,
			sections: folderOrder.map((id) => folders[id]!),
			outline: true,
		},
	].map((pane) => [pane.id, pane])) as Record<NavPaneId, NavPane>);

	// NavItemMenu
	const TARGETS: NavItemTarget[] = [
		{ id: "d1", title: "Rethinking the board", kind: "doc", icon: "file-text", group: "Open now" },
		{ id: "d2", title: "Design 1: How to work", kind: "doc", icon: "file-text", group: "On Development" },
	];
	const outline: ListItem[] = [
		{ id: "spec", title: "Add bulk select to the asset library", icon: "file-text", state: { label: "Draft", tone: "neutral" } },
		{ id: "rules", title: "UI rules", icon: "layers", children: [{ id: "tokens", title: "Tokens only", icon: "note" }, { id: "undo", title: "Undo", icon: "note" }] },
		{ id: "atlas", title: "northport/atlas", icon: "repo", mono: true },
		{ id: "webhook", title: "Webhook delivery", icon: "activity" },
	];
	let outlinePicked = $state("atlas");
</script>

<div class={["flex h-[740px] items-stretch border border-line", drawer && "w-[340px]"]} data-nav-note={navNote}>
	<Sidebar
		variant={drawer ? "drawer" : "beside"}
		onsearch={() => (navNote = "search")}
		searchKeys="Ctrl K"
		onnew={viewer ? undefined : () => (navNote = "new project")}
		newKeys="Ctrl J"
		goals={goals ? goalsRow : undefined}
		{panes}
		onpanefold={(id) => (panesFolded = panesFolded.includes(id) ? panesFolded.filter((other) => other !== id) : [...panesFolded, id])}
		onpanemove={(id, before) => ((paneOrder = movePane(paneOrder, id, before)), (navNote = `move ${id} before ${before ?? "the end"}`))}
		onfoldermove={(id, before) => {
			const rest = folderOrder.filter((other) => other !== id);
			const at = before ? rest.indexOf(before) : -1;
			rest.splice(at < 0 ? rest.length : at, 0, id);
			folderOrder = rest;
			navNote = `move folder ${id} before ${before ?? "the end"}`;
		}}
		onpaneresize={(next) => ((sizes = next ?? {}), (navNote = next ? `sizes ${JSON.stringify(next)}` : "sizes reset"))}
		onnavigate={(href) => (current = href.slice(1))}
		itemMenu={navItemMenu}
		onitemrename={(item, title) => (navNote = `rename ${item.id}: ${title}`)}
		onitemdrag={(item, event) => (event.dataTransfer?.setData("text/plain", item.title), (navNote = `drag ${item.id}`))}
		onkindfold={(kind) => (folded = { ...folded, [kind]: !folded[kind] })}
		onclose={drawer ? () => (navNote = "close") : undefined}
		width={navWidth}
		resize={{ min: 200, max: 480, onresize: (width) => (navWidth = width), onend: () => (navNote = `width ${navWidth}`), onreset: () => (navWidth = 272) }}
		outline={canvas ? tree : undefined}
		outlineCount={5}
		outlineFolded={!!folded.outline}
	>
		{#snippet switcher()}
			<button type="button" class="flex h-9 w-full min-w-0 items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-body font-semibold text-fg hover:bg-surface-hover" title={runner === "offline" ? "Runner offline" : "Runner connected"} onclick={() => (navNote = "switcher")}>
				<span class={["size-2 flex-none rounded-full", runner === "offline" ? "bg-danger" : "bg-ok"]} aria-hidden="true"></span>
				<span class="min-w-0 flex-1 truncate">Asset library</span>
				<Icon name="chevron-down" size={14} class="flex-none text-fg-muted" />
			</button>
		{/snippet}
		{#snippet more()}
			<button type="button" class="flex h-9 w-full items-center gap-2.5 rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg hover:bg-surface-hover" aria-haspopup="menu" onclick={() => (navNote = "more")}>
				<Icon name="grid" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">More in workspace</span>
			</button>
		{/snippet}
		{#snippet account()}
			<div class="flex items-center gap-1">
				<button type="button" class="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg hover:bg-surface-hover" onclick={() => (navNote = "account")}>
					<Icon name="user" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Hannah Weber</span>
				</button>
				<IconButton label="Notifications" size={32} onclick={() => (navNote = "notifications")}><Icon name="bell" size={16} /></IconButton>
			</div>
		{/snippet}
	</Sidebar>
</div>

{#snippet projectsActions()}
	<IconButton label="Filter projects" size={24} onclick={() => (navNote = "filter")}><Icon name="sliders" size={14} /></IconButton>
	<IconButton label="New project" size={24} onclick={() => (navNote = "new project")}><Icon name="plus" size={14} /></IconButton>
{/snippet}

{#snippet resourcesActions()}
	<IconButton label="Filter resources" size={24} onclick={() => (navNote = "filter resources")}><Icon name="search" size={14} /></IconButton>
	<IconButton label="New resource" size={24} onclick={() => (navNote = "new resource")}><Icon name="plus" size={14} /></IconButton>
{/snippet}

{#snippet goalsRow()}
	<button type="button" class="flex h-8 w-full items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg hover:bg-surface-hover" onclick={() => (navNote = "goals")}>
		<Icon name="target" size={14} class="flex-none" /><span class="min-w-0 flex-1 truncate">Goals</span>
		<span class="size-2 flex-none rounded-full bg-warn" role="img" aria-label="1 needs you"></span>
		<span class="flex-none font-normal text-fg-muted">2</span>
	</button>
{/snippet}

{#snippet navItemMenu({ item, anchor, onclose, rename }: NavItemMenuArgs)}
	{@const kind = item.kind ?? "doc"}
	<NavItemMenu
		{anchor}
		{kind}
		title={item.title}
		icon={item.icon}
		{onclose}
		onstartwork={() => (navNote = `start work from ${item.id}`)}
		onnewchat={() => (navNote = `new chat on ${item.id}`)}
		onaddtocomposer={() => (navNote = `add ${item.id} to the composer`)}
		targets={TARGETS.filter((target) => target.id !== item.id)}
		onreference={(target) => (navNote = `reference ${item.id} in ${target.id}`)}
		oncopylink={() => (navNote = `copy link of ${item.id}`)}
		onrename={rename}
		archiveLabel={kind === "project" ? "Close project" : "Archive"}
		onarchive={() => (navNote = `archive ${item.id}`)}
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
