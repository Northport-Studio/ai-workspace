<script lang="ts">
	import { Icon, IconButton, Logo, NavItemMenu, Sidebar, type NavDoc, type NavItemMenuArgs, type NavItemTarget, type NavKindSection, type NavPlace } from "@yard/shared/ui";

	let { pinsOpen = false, failing = true, drawer = false, viewer = false, selected = false, unread = false }: { pinsOpen?: boolean; failing?: boolean; drawer?: boolean; viewer?: boolean; selected?: boolean; unread?: boolean } = $props();

	let current = $state("c1");
	let navNote = $state("nothing yet");
	/** The width the list was dragged to. */
	let navWidth = $state(264);
	/** Active unfolded past its first rows ("Show less"). */
	let activeAll = $state(false);
	// svelte-ignore state_referenced_locally
	let pinsFolded = $state(!pinsOpen);
	/** The headings folded with their chevron: every one folds. */
	let folded = $state<Record<string, boolean>>({});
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
		{ id: "files", label: "Files", icon: "folder", href: "#files", count: 42, current: current === "files" },
	]);
	/** Projects' heading: how many are working, and which in its hover card. */
	const working: NavKindSection["aside"] = {
		label: "2 working",
		tone: "info",
		spin: true,
		card: { kind: "Projects", title: "2 projects working", facts: [{ label: "Dark mode for settings", value: "working", tone: "info" }, { label: "Invite links expire", value: "working", tone: "info" }] },
	};
	const sections = $derived<NavKindSection[]>([
		{
			id: "active",
			label: "Projects",
			href: "#projects",
			folded: !!folded.active,
			total: 7,
			aside: working,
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
					{ id: "messages", label: "Messages", href: "#inbox", folded: !!folded.messages, add: { label: "New message", onselect: () => (navNote = "new message") }, items: [row("m1", "#design", "hash", { menu: false, ...news.m1 }), row("m2", "Mia Chen", "user", { menu: false, ...news.m2 })] } satisfies NavKindSection,
					{ id: "unread", label: "Unread", folded: !!folded.unread, items: [row("t1", "T-12 Checkout copy", "check-circle", { menu: false, unread: true, mentions: 1 }), row("y1", "Cycle 14", "refresh", { menu: false, unread: true })] } satisfies NavKindSection,
				]
			: []),
		{ id: "pinned", label: "Pinned", total: 3, folded: pinsFolded, pins: true, items: [row("d1", "Main spec", "file-text", { pinned: true }), row("p1", "Bulk bar prototype", "monitor", { kind: "prototype", pinned: true }), row("r1", "atlas", "repo", { kind: "repo", pinned: true, branch: "main" })] },
		{
			id: "runs",
			label: "Runs",
			folded: !!folded.runs,
			items: [
				row("monitors", "Monitors", "activity", {
					kind: "monitor",
					menu: false,
					...(failing ? { note: { label: "1 failing", tone: "danger" as const } } : {}),
					card: { kind: "Monitors", title: "3 monitors", facts: [...(failing ? [{ label: "Checkout flow", value: "Failing", tone: "danger" as const }] : []), { label: "Nightly backup", value: "Healthy", tone: "ok" }, { label: "Sign-in", value: "Healthy", tone: "ok" }] },
				}),
			],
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
		search={{ label: "Search", keys: "⌘K", onselect: () => (navNote = "search") }}
		{sections}
		onnavigate={(href) => (current = href.slice(1))}
		itemMenu={navItemMenu}
		onitemrename={(item, title) => (navNote = `rename ${item.id}: ${title}`)}
		onitemdrag={(item, event) => (event.dataTransfer?.setData("text/plain", item.title), (navNote = `drag ${item.id}`))}
		onkindfold={(kind) => (kind === "pinned" ? (pinsFolded = !pinsFolded) : (folded = { ...folded, [kind]: !folded[kind] }))}
		onclose={drawer ? () => (navNote = "close") : undefined}
		width={navWidth}
		resize={{ min: 200, max: 480, onresize: (width) => (navWidth = width), onend: () => (navNote = `width ${navWidth}`), onreset: () => (navWidth = 264) }}
	>
		{#snippet switcher()}
			<button type="button" class="flex h-9 w-full min-w-0 items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-body font-bold text-fg hover:bg-surface-hover" aria-label="Asset library, switch workspace" data-tip="Switch workspace" onclick={() => (navNote = "switcher")}>
				<Logo markOnly size={20} />
				<span class="min-w-0 flex-1 truncate">Asset library</span>
				<Icon name="chevron-down" size={16} class="flex-none text-fg-muted" />
			</button>
		{/snippet}
		{#snippet foot()}
			<button type="button" class="mx-2 flex min-h-8 items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg hover:bg-surface-hover" onclick={() => (navNote = "feedback")}>
				<Icon name="feedback" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Feedback</span><span class="flex-none text-small font-normal text-info-text">2 new</span>
			</button>
			<div class="flex items-center gap-1 pr-2">
				<button type="button" class="mx-2 mr-0 flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg hover:bg-surface-hover" onclick={() => (navNote = "settings")}>
					<Icon name="gear" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Workspace settings</span>
				</button>
				<IconButton label="More in workspace" onclick={() => (navNote = "more")}><Icon name="dots" size={16} /></IconButton>
			</div>
			<div class="mx-2 flex items-center gap-1">
				<button type="button" class="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg hover:bg-surface-hover" onclick={() => (navNote = "account")}>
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
