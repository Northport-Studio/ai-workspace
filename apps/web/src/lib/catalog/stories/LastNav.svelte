<script lang="ts">
	import { ListRow, NavItemMenu, WorkspaceNav, type ListItem, type NavFootRow, type NavItemMenuArgs, type NavItemTarget, type NavKindSection, type NavPlace } from "@yard/shared/ui";

	let { open = true, runner = "connected" }: { open?: boolean; runner?: string } = $props();
	let navOpen = $derived(open);

	let current = $state("board:dev");
	let navNote = $state("nothing yet");
	let filesOpen = $state(false);
	/** The width the second sidebar was dragged to. */
	let navWidth = $state(232);
	const places = $derived<NavPlace[]>([
		{ id: "home", label: "Home", icon: "home", href: "#home", current: current === "home" },
		{ id: "files", label: "Files", icon: "folder", href: "#files", current: filesOpen, onselect: () => ((filesOpen = !filesOpen), (navNote = filesOpen ? "files open" : "files closed")) },
		// Work is a place, its open projects under it: the one of the prototype on screen outlined.
		{ id: "work", label: "Work", icon: "layers", href: "#work", current: current === "work", note: { label: "1 working", tone: "neutral" }, section: "projects", items: [{ id: "pr1", title: "Restructure nav", href: "#project-pr1", icon: "layers", kind: "project", running: true, note: { label: "step 3/5", tone: "neutral" }, related: current === "proto-p1", ...(current === "proto-p1" ? { mark: { icon: "monitor" as const, label: "Checkout flow is on screen" } } : {}), menu: true }, { id: "pr2", title: "Billing export", href: "#project-pr2", icon: "layers", kind: "project", note: { label: "needs you", tone: "warn" }, menu: true }] },
	]);
	const lower = $derived<NavPlace[]>([
		{ id: "monitors", label: "Monitors", icon: "activity", href: "#monitors", current: current === "monitors", note: { label: "1 failing", tone: "danger" } },
		{ id: "insights", label: "Insights", icon: "table", href: "#insights", current: current === "insights", count: 3 },
		{ id: "apps", label: "Apps", icon: "globe", href: "#apps", current: current === "apps", note: { label: "2 running", tone: "neutral" } },
		{ id: "feedback", label: "Feedback", icon: "feedback", href: "#feedback", current: current === "feedback", note: { label: "5 new", tone: "warn" } },
	]);
	/** The content sections: every doc, prototype and piece of research of the workspace, across boards. */
	let kindFolded = $state<Record<string, boolean>>({ research: true });
	const kinds = $derived<NavKindSection[]>([
		{ id: "docs", label: "Docs", folded: kindFolded.docs, addLabel: "New doc", onadd: () => (navNote = "new doc"), items: [{ id: "d1", title: "Launch plan", href: "#doc-d1", icon: "file-text", current: current === "doc-d1", menu: true }, { id: "d2", title: "Onboarding notes", href: "#doc-d2", icon: "file-text", chats: 2, menu: true }] },
		{ id: "prototypes", label: "Prototypes", folded: kindFolded.prototypes, addLabel: "New prototype", onadd: () => (navNote = "new prototype"), items: [{ id: "p1", title: "Checkout flow", href: "#proto-p1", icon: "monitor", kind: "prototype", current: current === "proto-p1", mark: { icon: "layers", label: "In a project" }, menu: true }] },
		{ id: "research", label: "Investigate", folded: kindFolded.research, addLabel: "New investigation", onadd: () => (navNote = "new research"), items: [{ id: "r1", title: "How do teams use boards?", href: "#research-r1", icon: "search", kind: "research", menu: true }] },
	]);
	const foot: NavFootRow[] = [
		{ id: "repositories", label: "Repositories", icon: "repo", count: 1 },
		{ id: "people", label: "People", icon: "users", count: 3 },
		{ id: "settings", label: "Settings", icon: "gear" },
	];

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
		onnavigate={(href) => (current = href.slice(1))}
		itemMenu={navItemMenu}
		onitemrename={(item, title) => (navNote = `rename ${item.id}: ${title}`)}
		onitemdrag={(item, event) => (event.dataTransfer?.setData("text/plain", item.title), (navNote = `drag ${item.id}`))}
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
