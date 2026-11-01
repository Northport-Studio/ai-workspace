<script lang="ts">
	import { Icon, IconButton, ListRow, NavItemMenu, Sidebar, type ListItem, type NavDoc, type NavItemMenuArgs, type NavItemTarget, type NavKindSection, type NavList } from "@yard/shared/ui";

	let { view: start = "projects", canvas = false, goals = true, drawer = false, viewer = false, runner = "connected" }: { view?: "projects" | "resources"; canvas?: boolean; goals?: boolean; drawer?: boolean; viewer?: boolean; runner?: string } = $props();

	// svelte-ignore state_referenced_locally
	let view = $state(start);
	$effect(() => {
		view = start;
	});
	let current = $state("c2");
	let navNote = $state("nothing yet");
	/** The width the list was dragged to. */
	let navWidth = $state(272);
	let folded = $state<Record<string, boolean>>({ drafts: true });

	const row = (id: string, title: string, icon: NavDoc["icon"], extra: Partial<NavDoc> = {}): NavDoc => ({ id, title, href: `#${id}`, icon, current: current === id, menu: true, ...extra });
	const child = (id: string, title: string, icon: NavDoc["icon"], extra: Partial<NavDoc> = {}): NavDoc => row(id, title, icon, { depth: 1, menu: false, kind: "view", ...extra });
	const section = (id: NavKindSection["id"], label: string, items: NavDoc[], extra: Partial<NavKindSection> = {}): NavKindSection => ({ id, label, items, folded: !!folded[id], ...extra });

	const projects = $derived<NavList>({
		id: "work",
		title: "Projects",
		sections: [
			section("needs_you", "Needs you", [row("c1", "Publish a box port on a hosting runner", "layers", { kind: "project", status: { label: "Needs you", tone: "warn" }, detail: "Answer the agent · Maja", unfolds: "folded" })]),
			section("working", "Working", [
				row("c2", "Consolidate duplicate components", "layers", {
					kind: "project",
					status: { label: "Working", tone: "info" },
					detail: "Codex · 12 min",
					unfolds: "open",
					children: [
						child("c2-tree", "ctr/consolidate-components", "branch", { mono: true, detail: "ai-workspace · +214 −38" }),
						child("c2-tree2", "ctr/consolidate-docs", "branch", { mono: true }),
						child("c2-files", "Files", "folder", { unfolds: "folded" }),
						child("c2-report", "report.md", "file-text", { mono: true }),
						child("c2-output", "output", "folder", { mono: true, unfolds: "folded" }),
					],
				}),
				row("c3", "Add Qwen Code and opencode agents", "layers", { kind: "project", status: { label: "Working", tone: "info" }, detail: "Claude · 3 min", unfolds: "folded" }),
			]),
			section("ready", "Ready", [row("c4", "Auto-delete closed projects", "layers", { kind: "project", status: { label: "Ready", tone: "ok" }, detail: "Checks passed", unfolds: "folded" })]),
			section("drafts", "Drafts", [row("c5", "Billing export", "layers", { kind: "project", detail: "Draft" })]),
		],
		links: [{ id: "closed", label: "Closed projects", href: "#closed" }],
	});
	const resources = $derived<NavList>({
		id: "library",
		title: "Resources",
		addLabel: "New",
		addMenu: [
			{ id: "doc", label: "New doc", icon: "file-text", onselect: () => (navNote = "new doc") },
			{ id: "canvas", label: "New sheet", icon: "grid", onselect: () => (navNote = "new sheet") },
		],
		sections: [
			section("pinned", "Pinned", [row("d4", "Launch plan", "file-text", { pinned: true })]),
			section("docs", "Docs", [row("d1", "Pricing notes", "file-text"), row("d2", "Onboarding checklist", "file-text", { chats: 2 }), row("d3", "Runner hosting FAQ", "file-text")]),
			section("uploads", "Uploads", [row("u1", "All uploads", "upload", { kind: "view", menu: false }), row("u2", "Workspace files", "folder", { kind: "view", menu: false })]),
			section("repos", "Repositories", [row("r1", "northport/atlas", "repo", { kind: "view", menu: false, mono: true })]),
			section("canvases", "Sheets", [row("v1", "Launch", "grid", { kind: "canvas" })]),
			section("prototypes", "Prototypes", [row("p1", "Goals, re-imagined", "square-dashed", { kind: "prototype", dot: "warn" }), row("p2", "One top bar everywhere", "square-dashed", { kind: "prototype", mark: { icon: "layers", label: "In a project" } })], { more: { label: "All prototypes", href: "#prototypes" } }),
			section("research", "Research", [row("i1", "How do teams undo?", "search", { kind: "research" })]),
		],
	});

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
		{view}
		onview={(next) => (view = next)}
		onsearch={() => (navNote = "search")}
		searchKeys="Ctrl K"
		onnew={viewer ? undefined : () => (navNote = "new project")}
		newKeys="Ctrl J"
		goals={goals ? goalsRow : undefined}
		list={view === "projects" ? projects : resources}
		onnavigate={(href) => (current = href.slice(1))}
		itemMenu={navItemMenu}
		onitemrename={(item, title) => (navNote = `rename ${item.id}: ${title}`)}
		onitemdrag={(item, event) => (event.dataTransfer?.setData("text/plain", item.title), (navNote = `drag ${item.id}`))}
		onkindfold={(kind) => (folded = { ...folded, [kind]: !folded[kind] })}
		onclose={drawer ? () => (navNote = "close") : undefined}
		width={navWidth}
		resize={{ min: 200, max: 480, onresize: (width) => (navWidth = width), onend: () => (navNote = `width ${navWidth}`), onreset: () => (navWidth = 272) }}
		outline={view === "resources" && canvas ? tree : undefined}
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
		{#snippet listActions()}
			{#if view === "projects"}
				<IconButton label="Filter projects" size={28} onclick={() => (navNote = "filter")}><Icon name="sliders" size={14} /></IconButton>
			{:else}
				<button type="button" class="h-7 rounded-control border-none bg-warn-bg px-2 text-small font-medium text-warn-text" onclick={() => (navNote = "save")}>3 unsaved</button>
			{/if}
		{/snippet}
		{#snippet more()}
			<button type="button" class="flex h-9 w-full items-center gap-2.5 rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg hover:bg-surface-hover" aria-haspopup="menu" onclick={() => (navNote = "more")}>
				<Icon name="dots" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">More</span>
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
