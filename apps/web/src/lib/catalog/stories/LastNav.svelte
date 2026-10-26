<script lang="ts">
	import { ListRow, NavItemMenu, WorkspaceNav, type ListItem, type NavDoc, type NavItemMenuArgs, type NavItemTarget, type NavKindSection, type NavList, type RailFootItem, type RailPlace } from "@yard/shared/ui";

	let { open = true, runner = "connected", place: start = "home" }: { open?: boolean; runner?: string; place?: string } = $props();
	let navOpen = $derived(open);

	// svelte-ignore state_referenced_locally
	let place = $state(start);
	$effect(() => {
		place = start;
	});
	let current = $state("d1");
	let navNote = $state("nothing yet");
	/** The width the list was dragged to. */
	let navWidth = $state(264);
	let folded = $state<Record<string, boolean>>({ drafts: true });
	let query = $state("");
	let mine = $state(false);

	const rail = $derived<RailPlace[]>([
		{ id: "home", label: "Home", icon: "home", href: "#home", current: place === "home", badge: { kind: "warn", value: 3, label: "3 need you" } },
		{ id: "work", label: "Work", icon: "layers", href: "#work", current: place === "work", badge: { kind: "count", value: 3, label: "3 working" } },
		{ id: "library", label: "Library", icon: "hash", href: "#library", current: place === "library" || place === "canvas" },
		{ id: "chats", label: "Chats", icon: "chat", href: "#chats", current: place === "chats", badge: { kind: "count", value: 2, label: "2 unread" } },
		{ id: "files", label: "Files", icon: "folder", href: "#files", current: place === "files" },
		{ id: "live", label: "Live", icon: "activity", href: "#live", current: place === "live", badge: { kind: "mark", label: "1 failing" } },
		{ id: "feedback", label: "Feedback", icon: "feedback", href: "#feedback", current: place === "feedback", badge: { kind: "count", value: 4, label: "4 new" } },
	]);
	const foot: RailFootItem[] = [
		{ id: "repositories", label: "Repositories", icon: "repo" },
		{ id: "people", label: "People", icon: "users" },
		{ id: "settings", label: "Settings", icon: "gear" },
	];
	const row = (id: string, title: string, icon: NavDoc["icon"], extra: Partial<NavDoc> = {}): NavDoc => ({ id, title, href: `#${id}`, icon, current: current === id, menu: true, ...extra });
	const section = (id: NavKindSection["id"], label: string, items: NavDoc[], extra: Partial<NavKindSection> = {}): NavKindSection => ({ id, label, items, folded: !!folded[id], ...extra });

	const list = $derived.by<NavList>(() => {
		switch (place) {
			case "work":
				return {
					id: "work",
					title: "Work",
					onadd: () => (navNote = "new work"),
					addLabel: "New work",
					chips: [
						{ id: "all", label: "All", count: 6, active: !mine },
						{ id: "mine", label: "Mine", count: 3, active: mine },
					],
					onchip: (id) => {
						mine = id === "mine";
					},
					sections: [
						section("needs_you", "Needs you", [row("c1", "Publish a box port on a hosting runner", "layers", { kind: "project", detail: "Answer the agent · Maja" })]),
						section("working", "Working", [row("c2", "Consolidate duplicate components", "layers", { kind: "project", detail: "Codex · 12 min" }), row("c3", "Add Qwen Code and opencode agents", "layers", { kind: "project", detail: "Claude · 3 min" })], { dot: "info" }),
						section("ready", "Ready to merge", [row("c4", "Auto-delete closed projects", "layers", { kind: "project", detail: "Checks passed", mark: { icon: "check-circle", label: "Checks passed" } })]),
						section("drafts", "Drafts", [row("c5", "Billing export", "layers", { kind: "project", detail: "Draft" })]),
					],
					links: [{ id: "closed", label: "Closed projects", href: "#closed" }],
				};
			case "library":
				return {
					id: "library",
					title: "Library",
					addLabel: "New in the library",
					addMenu: [
						{ id: "doc", label: "New doc", icon: "file-text", onselect: () => (navNote = "new doc") },
						{ id: "canvas", label: "New canvas", icon: "grid", onselect: () => (navNote = "new canvas") },
					],
					filter: {
						placeholder: "Filter the library",
						value: query,
						oninput: (value) => {
							query = value;
						},
					},
					chips: ["All", "Goals", "Docs", "Prototypes", "Canvases", "Research"].map((label) => ({ id: label.toLowerCase(), label, active: label === "All" })),
					sections: [
						section("goals", "Goals", [row("g1", "Launch the team plan", "target", { kind: "goal", dot: "warn" }), row("g2", "Faster canvas", "target", { kind: "goal" })]),
						section("docs", "Docs", [row("d1", "Pricing notes", "file-text"), row("d2", "Onboarding checklist", "file-text", { chats: 2 }), row("d3", "Runner hosting FAQ", "file-text")], { total: 14, more: { label: "All 14 docs", href: "#docs" } }),
						section("prototypes", "Prototypes", [row("p1", "Goals, re-imagined", "square-dashed", { kind: "prototype", dot: "warn" }), row("p2", "One top bar everywhere", "square-dashed", { kind: "prototype", mark: { icon: "layers", label: "In a project" } })], { total: 31, more: { label: "All 31 prototypes", href: "#prototypes" } }),
						section("canvases", "Canvases", [row("v1", "Canvas", "grid", { kind: "canvas" })], { folded: true, total: 3 }),
					],
				};
			case "canvas":
				return { id: "canvas", title: "Canvas", back: { label: "Back to Library", href: "#library" }, onadd: () => (navNote = "new canvas"), addLabel: "New canvas", filter: { placeholder: "Find on this canvas", value: "", oninput: () => {} }, sections: [] };
			case "live":
				return {
					id: "live",
					title: "Live",
					sections: [
						section("monitors", "Monitors", [row("m1", "Checkout API", "activity", { kind: "monitor", menu: false, note: { label: "failing", tone: "danger" }, detail: "2 min ago · production" }), row("m2", "Nightly backup", "activity", { kind: "monitor", menu: false, dot: "ok" }), row("m3", "Hosting health", "activity", { kind: "monitor", menu: false, dot: "ok" })], { total: 6, more: { label: "All 6 monitors", href: "#monitors" } }),
						section("apps", "Apps", [row("a1", "web", "globe", { kind: "app", menu: false, note: { label: "running", tone: "ok" } }), row("a2", "api", "globe", { kind: "app", menu: false, note: { label: "running", tone: "ok" } })]),
						section("insights", "Insights", [row("i1", "Signups per week", "table", { kind: "insight", menu: false })]),
					],
				};
			default:
				return {
					id: "home",
					title: "Home",
					sections: [
						section("needs_you", "Needs you", [row("c1", "Publish a box port on a hosting runner", "layers", { kind: "project", detail: "Project · Answer the agent", dot: "warn" }), row("p1", "Goals, re-imagined", "square-dashed", { kind: "prototype", detail: "Prototype · waits for an answer", dot: "warn" })]),
						section("pinned", "Pinned", [row("d4", "Launch plan", "file-text", { pinned: true })]),
						section("recent", "Recent", [row("d1", "Pricing notes", "file-text"), { id: "workspace-chat", title: "Workspace chat", href: "#chat", icon: "chat", kind: "chat", count: 2, onselect: () => (navNote = "workspace chat") }]),
					],
				};
		}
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

<div class="flex h-[740px] items-stretch border border-line" data-nav-note={navNote}>
	<WorkspaceNav
		open={navOpen}
		{rail}
		onplace={(entry) => {
			place = entry.id;
			navOpen = true;
		}}
		{list}
		onnavigate={(href) => (current = href.slice(1))}
		itemMenu={navItemMenu}
		onitemrename={(item, title) => (navNote = `rename ${item.id}: ${title}`)}
		onitemdrag={(item, event) => (event.dataTransfer?.setData("text/plain", item.title), (navNote = `drag ${item.id}`))}
		onkindfold={(kind) => (folded = { ...folded, [kind]: !folded[kind] })}
		{foot}
		onfoot={(id) => (navNote = id)}
		runner={{ label: runner === "offline" ? "Runner offline" : "Runner connected", tone: runner === "offline" ? "danger" : "ok", title: "runner-hel-1" }}
		ontoggle={(o) => (navOpen = o)}
		toggleKeys={"Ctrl \\"}
		width={navWidth}
		resize={{ min: 200, max: 480, onresize: (width) => (navWidth = width), onend: () => (navNote = `width ${navWidth}`), onreset: () => (navWidth = 264) }}
		onstartwork={() => (navNote = "start work")}
		startWorkKeys="Ctrl J"
		outline={place === "canvas" ? tree : undefined}
		outlineCount={5}
		outlineFolded={!!folded.outline}
	/>
</div>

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
