<script lang="ts">
	import { Icon, IconButton, Logo, NavItemMenu, Sidebar, type NavDoc, type NavItemMenuArgs, type NavItemTarget, type NavKindSection, type NavPlace } from "@yard/shared/ui";

	let { pinsOpen = false, failing = true, drawer = false, viewer = false, selected = false, unread = false }: { pinsOpen?: boolean; failing?: boolean; drawer?: boolean; viewer?: boolean; selected?: boolean; unread?: boolean } = $props();

	let current = $state("c1");
	let navNote = $state("nothing yet");
	/** The width the list was dragged to. */
	let navWidth = $state(264);
	/** Active unfolded past its first rows ("Show less"). */
	let activeAll = $state(false);
	/** Recents and Active folded by their chevron, as in the app. */
	let recentsFolded = $state(false);
	let activeFolded = $state(false);
	// svelte-ignore state_referenced_locally
	let pinsFolded = $state(!pinsOpen);
	$effect(() => {
		pinsFolded = !pinsOpen;
	});

	/** Picked with ⌘/Ctrl-click for a bulk action: the open project and one more, each with its check. */
	const picked = $derived(selected ? new Set([current, "c4"]) : new Set<string>());
	const row = (id: string, title: string, icon: NavDoc["icon"], extra: Partial<NavDoc> = {}): NavDoc => ({ id, title, href: `#${id}`, icon, current: current === id, selected: extra.kind === "project" && picked.has(id), menu: true, ...extra });
	/** What is new for you: unread rows bold with a dot (and an `@` count), read ones muted. */
	const news: Record<string, Partial<NavDoc>> = { c2: { unread: true }, c3: { unread: false }, c5: { unread: true, mentions: 2 }, m1: { unread: true, count: 3 }, m2: { unread: false } };
	const project = (id: string, title: string, word: string, status: NavDoc["status"]) => row(id, title, "layers", { kind: "project", status, note: { label: word }, ...(unread ? news[id] : {}) });

	const places = $derived<NavPlace[]>([
		{ id: "home", label: "Home", icon: "home", href: "#home", current: current === "home" },
		{ id: "projects", label: "Projects", icon: "layers", href: "#projects", count: 24, current: current === "projects" },
		{ id: "files", label: "Files", icon: "folder", href: "#files", count: 42, current: current === "files" },
		{ id: "search", label: "Search", icon: "search", onselect: () => (navNote = "search"), keys: "⌘K" },
	]);
	const sections = $derived<NavKindSection[]>([
		{ id: "recent", label: "Recents", folded: recentsFolded, items: [row("rc1", "Main spec", "file-text", { menu: false }), row("rc2", "Bulk bar prototype", "monitor", { kind: "prototype", menu: false })] },
		{
			id: "active",
			label: "Active",
			href: "#projects",
			total: 7,
			folded: activeFolded,
			items: [
				project("c1", "Bulk select for assets", "asks", { label: "Needs input", tone: "warn" }),
				project("c2", "Fix flaky upload test", "asks", { label: "Needs input", tone: "warn" }),
				project("c3", "Rename buckets to spaces", "asks", { label: "Needs input", tone: "warn" }),
				project("c4", "Dark mode for settings", "working", { label: "Working", tone: "ok", spin: true }),
				project("c5", "Search across sheets", "ready", { label: "Ready to review", tone: "ok" }),
				...(activeAll ? [project("c6", "Invite links expire", "draft", { label: "Draft", tone: "neutral" }), project("c7", "Webhook retries", "stopped", { label: "Stopped", tone: "neutral" })] : []),
			],
			more: { label: activeAll ? "Show less" : "Show 2 more", expanded: activeAll, onselect: () => (activeAll = !activeAll) },
		},
		...(unread
			? [
					{ id: "messages", label: "Messages", add: { label: "New message", onselect: () => {} }, menu: [{ id: "dm", label: "New direct message", icon: "at-sign", onselect: () => {} }, { id: "channel", label: "New channel", icon: "hash", onselect: () => {} }], items: [row("m1", "#design", "hash", { menu: false, ...news.m1 }), row("m2", "Mia Chen", "user", { menu: false, ...news.m2 })] } satisfies NavKindSection,
					{ id: "unread", label: "Unread", items: [row("t1", "T-12 Checkout copy", "check-circle", { menu: false, unread: true, mentions: 1 }), row("y1", "Cycle 14", "refresh", { menu: false, unread: true })] } satisfies NavKindSection,
				]
			: []),
		{ id: "pinned", label: "Pinned", total: 3, folded: pinsFolded, pins: true, items: [row("d1", "Main spec", "file-text", { pinned: true }), row("p1", "Bulk bar prototype", "monitor", { kind: "prototype", pinned: true }), row("r1", "atlas", "repo", { kind: "repo", pinned: true, branch: "main" })] },
		{
			id: "runs",
			label: "Runs",
			items: [row("monitors", "Monitors", "activity", { kind: "monitor", menu: false, ...(failing ? { note: { label: "1 failing", tone: "danger" as const } } : {}) }), row("apps", "Apps", "grid", { kind: "app", menu: false, count: 3 })],
		},
	]);

	// NavItemMenu
	const TARGETS: NavItemTarget[] = [
		{ id: "d1", title: "Rethinking the board", kind: "doc", icon: "file-text", group: "Open now" },
		{ id: "d2", title: "Design 1: How to work", kind: "doc", icon: "file-text", group: "On Development" },
	];
</script>

<div class={["flex h-[740px] items-stretch border border-line", drawer && "w-[300px]"]} data-nav-note={navNote}>
	<Sidebar
		variant={drawer ? "drawer" : "beside"}
		onnew={viewer ? undefined : () => (navNote = "new")}
		newKeys="⌘J"
		{places}
		{sections}
		onnavigate={(href) => (current = href.slice(1))}
		itemMenu={navItemMenu}
		onitemrename={(item, title) => (navNote = `rename ${item.id}: ${title}`)}
		onitemdrag={(item, event) => (event.dataTransfer?.setData("text/plain", item.title), (navNote = `drag ${item.id}`))}
		onkindfold={(kind) => (kind === "pinned" ? (pinsFolded = !pinsFolded) : kind === "recent" ? (recentsFolded = !recentsFolded) : kind === "active" && (activeFolded = !activeFolded))}
		onclose={drawer ? () => (navNote = "close") : undefined}
		width={navWidth}
		resize={{ min: 200, max: 480, onresize: (width) => (navWidth = width), onend: () => (navNote = `width ${navWidth}`), onreset: () => (navWidth = 264) }}
	>
		{#snippet switcher()}
			<button type="button" class="flex h-9 w-full min-w-0 items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-md)/(--lh) font-bold text-fg hover:bg-(--hover)" aria-label="Asset library, switch workspace" data-tip="Switch workspace" onclick={() => (navNote = "switcher")}>
				<Logo markOnly size={20} />
				<span class="min-w-0 flex-1 truncate">Asset library</span>
				<Icon name="chevron-down" size={16} class="flex-none text-(--text-2)" />
			</button>
		{/snippet}
		{#snippet foot()}
			<div class="flex items-center gap-1 pr-2">
				<button type="button" class="mx-2 mr-0 flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)" onclick={() => (navNote = "settings")}>
					<Icon name="settings" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Workspace settings</span>
				</button>
				<IconButton label="More in workspace" onclick={() => (navNote = "more")}><Icon name="ellipsis" size={16} /></IconButton>
			</div>
			<div class="mx-2 flex items-center gap-1">
				<button type="button" class="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)" onclick={() => (navNote = "account")}>
					<Icon name="user" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Alex Kim</span>
				</button>
				<IconButton label="Notifications" onclick={() => (navNote = "notifications")}><Icon name="bell" size={16} /></IconButton>
			</div>
		{/snippet}
	</Sidebar>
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
