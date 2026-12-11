/**
 * The sidebar of a workspace on screen, around what `sidebar.svelte.ts` lists: the switcher, More, the account and its
 * links. What `SidebarHost` draws.
 */
import { goto } from "$app/navigation";
import { plural } from "@yard/shared";
import { page } from "$app/state";
import { untrack } from "svelte";
import type { AccountPanelLink, ContextOrg, IconName, MenuPoint, NavKindSection, NavMenuAction, NavPlace, SidebarCustomizeItem, SidebarPlacementItem } from "@yard/shared/ui";
import { preferences } from "#lib/state/preferences.svelte.ts";
import { arrangeSections, moveSection } from "./sidebar-sections.ts";

/** Each section's icon in Customize sidebar; a mod's section has the puzzle. */
const SECTION_ICON: Partial<Record<string, IconName>> = { recent: "history", active: "layers", messages: "inbox", docs: "file-text", unread: "bell" };
import { accountUrl, openAccount } from "#lib/account/tabs.ts";
import { formatKeys, KEYS } from "#lib/hotkeys.svelte.ts";
import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
import { HOTKEYS_DOCS } from "#lib/palette/palette.svelte.ts";
import { openSettings } from "#lib/settings/tabs.ts";
import { appearance } from "#lib/state/appearance.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { ROLE_LABEL } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import type { WorkspaceNav } from "./nav.svelte.ts";

import type { FeatureKey } from "@yard/shared/mod";
import type { ViewRegistry } from "#lib/views/registry.svelte.ts";
import type { WorkspacePlace } from "./places.ts";
import type { SidebarState } from "./sidebar.svelte.ts";
import { ContextTrayState } from "./context-tray.svelte.ts";
import { messagesFor } from "#lib/messages/messages.svelte.ts";
import { messagesSection, newConversationHref } from "./messages-section.ts";
import { docsSection } from "./docs-section.ts";
import { withUnread } from "./unread-section.ts";
import { unreadFor } from "./unread.svelte.ts";
import { RepoData } from "#lib/repos/repo-data.svelte.ts";
import { relativeTime } from "./time.ts";
import { usageBadge } from "#lib/accounts/usage-badge.svelte.ts";
import { badgeText, placeRows, withPlacement, type NavRow } from "./mod-nav.ts";

export interface SidebarHostProps {
	session: WorkspaceSession;
	sidebar: SidebarState;
	nav: WorkspaceNav;
	orgSlug: string;
	org: { id: string; name: string; role: string } | null;
	admin: boolean;
	base: string;
	place: WorkspacePlace;
	/** `top`: the Sidebar mod is off, and a compact switcher at the top stands in for it (the switcher and the places). */
	variant: "beside" | "drawer" | "top";
	width?: number;
	resize?: { min: number; max: number; onresize: (width: number) => void; onend: () => void; onreset: () => void };
	appsRunning: number;
	peopleCount: number;
	onnew?: () => void;
	onsearch: () => void;
	onpeople: () => void;
	onfeedback: () => void;
	onquickstart?: () => void;
	onclose?: () => void;
	onnavigate: (href: string) => void;
	/** Something is being dragged in the workspace: the context box takes drops. */
	dragging?: boolean;
	/** Yard's features whose mod is off here (plan 05): Messages, and the ways of making a doc or a prototype, go. */
	featuresOff?: ReadonlySet<FeatureKey>;
	/** The rows the mods on here add (`mod-nav.ts`): places at the top, rows of More. */
	navRows?: readonly NavRow[];
	/** The views the app knows (`viewRegistry`): a mod's `sidebar.section` views are sections. */
	registry: ViewRegistry;
}


/** Call while the component starts: the effects run for as long as it is there. */
export function sidebarHost(props: () => SidebarHostProps) {
	const session = $derived(props().session);
	const sidebar = $derived(props().sidebar);
	const nav = $derived(props().nav);
	const orgSlug = $derived(props().orgSlug);
	const org = $derived(props().org);
	const admin = $derived(props().admin);
	const base = $derived(props().base);
	const place = $derived(props().place);
	const isOff = (feature: FeatureKey | undefined): boolean => !!feature && !!props().featuresOff?.has(feature);
	const variant = $derived(props().variant);
	const sidebarPrefs = $derived(preferences.value.sidebar ?? {});
	/** The mods' rows, each where the person put it (`sidebar.placement`), else where its mod did. */
	const navRows = $derived(placeRows(props().navRows ?? [], sidebarPrefs.placement));
	const peopleCount = $derived(props().peopleCount);
	const onpeople = () => props().onpeople();
	const onclose = () => props().onclose?.();
	const onnavigate = (href: string) => props().onnavigate(href);
	// The hover card of a repository row: its open pull requests and its last push to the default branch, read once each.
	const repoData = new RepoData(() => props().session.workspace!.id);
	$effect(() => {
		const current = props().sidebar;
		current.repoFacts = (repoId: string) => {
			const mount = current.mountedRepos.find((repo) => repo.id === repoId);
			const pulls = repoData.pullsOf(repoId);
			const pushed = mount ? repoData.pushesOf(mount.slug, mount.main).items[0]?.date : undefined;
			return [...(pulls.loaded && !pulls.error ? [{ label: "Open pull requests", value: String(pulls.items.length) }] : []), ...(pushed && mount ? [{ label: `Last push to ${mount.main}`, value: relativeTime(pushed) }] : [])];
		};
		for (const mount of current.mountedRepos)
			untrack(() => {
				void repoData.loadPulls(mount.id);
				void repoData.loadPushes(mount.slug, mount.main);
			});
	});
	const context = new ContextTrayState(() => props().session, () => props().sidebar, () => props().base, onnavigate);

	const workspace = $derived(session.workspace!);
	const phone = $derived(viewport.phone);
	const canEdit = $derived(session.canEdit);
	const store = $derived(session.containerState);
	const orgName = $derived(org?.name ?? orgSlug);
	const roleLabel = (role: string) => ROLE_LABEL[role as keyof typeof ROLE_LABEL] ?? role;

	// ── The switcher ────────────────────────────────────────────────────
	const query = $derived(nav.queries.workspace);
	const orgs = $derived<ContextOrg[]>(
		auth.orgs
			.filter((o) => !query.trim() || o.name.toLowerCase().includes(query.trim().toLowerCase()) || o.id === org?.id)
			.map((o) => ({
				id: o.id,
				name: o.id === org?.id ? orgName : o.name,
				href: `/${o.slug}`,
				detail: o.id === org?.id && nav.workspaces.loaded ? `${roleLabel(o.role)} · ${plural(nav.workspaces.workspaces.length, "workspace")}` : roleLabel(o.role),
				current: o.id === org?.id,
			})),
	);
	const workspaces = $derived(nav.workspaceGroups(workspace.id, workspace)[0]?.items ?? []);
	const switcherActions = $derived<NavMenuAction[]>([
		...nav.workspaceMenuActions(true).filter((action) => action.id !== "all"),
		{ id: "workspace-settings", label: "Workspace settings", short: "Settings", icon: "gear" },
		...(props().onquickstart && workspace.status === "ready" && !session.quickStart ? [{ id: "quick-start", label: "Show the quick start", icon: "check-circle" as const }] : []),
	]);

	// ── The account ─────────────────────────────────────────────────────
	let accountOpen = $state(false);
	const accountOrg = $derived(org ? { id: org.id, name: orgName, detail: roleLabel(org.role) } : null);
	const orgLinks = $derived<AccountPanelLink[]>([
		{ id: "members", label: "Members", icon: "users", href: orgSettingsUrl(page.url.href, "members") },
		{ id: "runners", label: nav.runners.loaded ? `Computers · ${nav.runners.runners.length}` : "Computers", icon: "server", href: `/${orgSlug}/runners` },
		...(admin ? [{ id: "org-settings", label: "Settings", icon: "gear" as const, href: orgSettingsUrl(page.url.href, "general") }] : []),
	]);
	const accountLinks = $derived<AccountPanelLink[]>([
		{ id: "profile", label: "Profile and account", icon: "user", href: accountUrl(page.url.href, "profile") },
		{ id: "email", label: "Notification settings", icon: "bell", href: accountUrl(page.url.href, "email") },
		{ id: "agents", label: "API tokens and agents", icon: "key", href: accountUrl(page.url.href, "agents") },
		...(auth.user?.isAdmin ? [{ id: "instance-admin", label: "Instance admin", icon: "lock" as const, href: "/admin" }] : []),
		{ id: "docs", label: "Docs", icon: "help", href: "/docs", external: true, divider: true },
		...(phone ? [] : [{ id: "shortcuts", label: "Keyboard shortcuts", icon: "grid" as const, href: HOTKEYS_DOCS }]),
		{ id: "feedback", label: "Send feedback", icon: "megaphone" },
	]);
	$effect(() => {
		if (accountOpen && org?.id) void nav.runners.load();
	});
	async function signOut() {
		if (await auth.signOut()) await goto("/signin");
	}

	// ── More in workspace ───────────────────────────────────────────────
	// Every place the old Workspace, Projects and Resources tree and its More menu reached: the mods' rows (Calendar,
	// Plan, Actions, Monitors, Apps…) in their group, Yard's own (Pinned, repositories, history), people, settings, and
	// making a doc or a prototype.
	let moreAnchor = $state<HTMLElement | null>(null);
	// ── A mod's row's card (`hover` in `mod.json`): after a moment on the row, gone as soon as the pointer leaves ──
	let navHover = $state<{ view: string; anchor: HTMLElement } | null>(null);
	let hoverTimer: ReturnType<typeof setTimeout> | undefined;
	function hoverNav(view: string, anchor: HTMLElement | null): void {
		clearTimeout(hoverTimer);
		if (!anchor) navHover = null;
		else if (!phone) hoverTimer = setTimeout(() => (navHover = { view, anchor }), 350);
	}
	/** `key`: a mod's row (`<mod>/<row>`), which a right-click moves to the sidebar. */
	type MoreRow = { id: string; key?: string; label: string; icon: IconName; href?: string; run?: () => void; aside?: string; current?: boolean; order?: number };
	/** A mod's rows of More's group `group`, among Yard's own there (each at its `order`). */
	const grouped = (group: number, own: MoreRow[]): MoreRow[] =>
		[...own, ...navRows.filter((row) => row.where === "more" && row.group === group).map((row) => ({ id: own.some((mine) => mine.id === row.id) ? row.key : row.id, key: row.key, label: row.label, icon: row.icon, href: row.href, aside: badgeText(row.badge), current: row.current, order: row.order }))].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
	const moreRows = $derived.by<MoreRow[][]>(() => (<MoreRow[][]>[
		grouped(1, [{ id: "pinned", label: "Pinned", icon: "pin", href: `${base}/pinned`, aside: sidebar.pinnedRows.length ? String(sidebar.pinnedRows.length) : undefined, order: 30 }]),
		grouped(2, [
			{ id: "repositories", label: "Manage repositories", icon: "repo", href: `${base}/repos`, aside: workspace.repoCount ? String(workspace.repoCount) : undefined, current: place === "repos", order: 10 },
			{ id: "history", label: "History", icon: "history", href: `${base}/history`, current: place === "history", order: 60 },
			...(session.conflicts?.count ? [{ id: "conflicts", label: "Conflicts", icon: "alert" as const, href: session.conflictsHref(), aside: String(session.conflicts.count), current: place === "conflicts", order: 70 }] : []),
		]),
		sidebar.newResource.filter((entry) => !isOff(entry.feature)).map((entry) => ({ id: `new-${entry.id}`, label: entry.label, icon: entry.icon, run: entry.onselect })),
		[
			{ id: "customize", label: "Customize sidebar", icon: "sliders", run: () => (customizing = true) },
			{ id: "people", label: "People", icon: "users", run: onpeople, aside: peopleCount ? String(peopleCount) : undefined },
			{ id: "settings", label: "Settings", icon: "gear", run: () => void openSettings("general") },
		],
	]).filter((group) => group.length > 0));
	/** Something under More is new (a row with a count): a dot on its button. */
	const moreNew = $derived(navRows.some((row) => row.where === "more" && !!row.badge?.count));
	function moreRow(row: MoreRow) {
		moreAnchor = null;
		onclose();
		if (row.run) row.run();
		else if (row.href) void goto(row.href);
	}

	// ── Where a mod's row shows ─────────────────────────────────────────
	// A right-click on a mod's place, or on its row in More, moves it between the two; Customize sidebar lists them all.
	let placeMenu = $state<{ row: NavRow; anchor: HTMLElement; point?: MenuPoint } | null>(null);
	function openPlaceMenu(key: string, anchor: HTMLElement, point?: MenuPoint): void {
		const row = navRows.find((one) => one.key === key);
		if (!row) return;
		clearTimeout(hoverTimer);
		navHover = null;
		placeMenu = { row, anchor, point };
	}
	function placeNav(key: string, where: NavRow["where"]): void {
		const row = navRows.find((one) => one.key === key);
		if (!row) return;
		preferences.update({ sidebar: { ...sidebarPrefs, placement: withPlacement(sidebarPrefs.placement, row, where) } });
	}
	/** Every mod's row with where it shows, in the sidebar's order: Customize sidebar's "Pages from mods". */
	const placementItems = $derived<SidebarPlacementItem[]>(navRows.map((row) => ({ key: row.key, label: row.label, icon: row.icon, where: row.where, defaultWhere: row.defaultWhere })));

	// ── Customize sidebar ───────────────────────────────────────────────
	// Which sections show, and in which order: More in workspace opens it, so hidden sections can always come back.
	let customizing = $state(false);
	/** The rows of Customize sidebar for these sections, in the person's order. */
	const customizable = (sections: NavKindSection[]): SidebarCustomizeItem[] =>
		arranged(sections).map((section) => ({ id: section.id, label: section.label, icon: SECTION_ICON[section.id] ?? "puzzle", hidden: (sidebarPrefs.hidden ?? []).includes(section.id) }));

	// ── The places ──────────────────────────────────────────────────────
	// Inbox counts unread messages live, from the person's own channel.
	const messages = $derived(workspace && auth.user ? messagesFor(workspace.id, auth.user.id) : null);
	$effect(() => messages?.start());

	// What is new in the docs, tasks, cycles and projects the person follows: bold rows with a dot, and an Unread section.
	const unread = $derived(workspace && auth.user ? unreadFor(workspace.id, auth.user.id) : null);
	$effect(() => unread?.start());
	const messagesList = $derived(messages?.loaded && !isOff("messages") ? messagesSection(messages.conversations, `${base}/inbox`, place === "inbox" ? page.url.searchParams.get("c") : null, (kind) => void goto(newConversationHref(`${base}/inbox`, kind))) : null);
	// The Docs section, while the Docs mod is on: the workspace's docs, and a "+" that makes one.
	const docsList = $derived(
		isOff("docs")
			? null
			: docsSection(sidebar.kinds.docs, {
					allHref: `${base}/everything?kind=doc`,
					folded: sidebar.tree.folded("docs"),
					add: session.canEdit && session.sheets?.loaded ? () => void sidebar.newDoc() : undefined,
				}),
	);
	// Plan 6: the ⌘K field, then Home, Inbox, the mods' places (Running, Studio, Everything) and AI accounts. Projects
	// is a section (its heading opens the list); Files and Search are Everything and ⌘K; the rest is under More.
	const places = $derived<NavPlace[]>([
		{ id: "search", label: "Search", icon: "search", onselect: () => props().onsearch(), keys: formatKeys(KEYS.palette), data: { "data-sidebar-search": "", "data-top-search": "" } },
		{ id: "home", label: "Home", icon: "home", href: base, current: place === "home" },
		{ id: "inbox", label: "Inbox", icon: "inbox", href: `${base}/inbox`, count: messages?.unread || undefined, current: place === "inbox", data: { "data-sidebar-inbox": "" } },
		...navRows.filter((row) => row.where === "top").map((row): NavPlace => ({
			id: ["search", "home", "inbox", "accounts"].includes(row.id) ? row.key : row.id,
			label: row.label,
			icon: row.icon,
			href: row.href,
			count: row.badge?.count || undefined,
			...(row.badge?.count && row.badge.tone && row.badge.tone !== "neutral" ? { dot: { tone: row.badge.tone, label: `${row.badge.count} in ${row.label}` } } : {}),
			...(row.hover ? { onhover: (anchor: HTMLElement | null) => hoverNav(row.hover!, anchor) } : {}),
			...(phone ? {} : { oncontextmenu: (anchor: HTMLElement, point?: MenuPoint) => openPlaceMenu(row.key, anchor, point) }),
			menu: placeMenu?.row.key === row.key ? { open: true } : undefined,
			current: row.current,
			data: { [`data-sidebar-${row.id}`]: "" },
		})),
		{ id: "accounts", label: "AI accounts", icon: "key", href: `${base}/accounts`, count: usageBadge.text(workspace?.id), current: place === "accounts", data: { "data-sidebar-accounts": "" } },
	]);

	// ── The sections, in the person's order ─────────────────────────────
	/** Every section, the person's order applied, hidden ones still in: Customize sidebar lists them all. */
	function arranged(sections: NavKindSection[]): NavKindSection[] {
		return arrangeSections(sections, sidebarPrefs.order ?? []);
	}
	function shownSections(sections: NavKindSection[]): NavKindSection[] {
		const hidden = new Set(sidebarPrefs.hidden ?? []);
		return arranged(sections).filter((section) => !hidden.has(section.id));
	}
	function moveSectionTo(ids: string[], id: string, by: -1 | 1): void {
		preferences.update({ sidebar: { ...sidebarPrefs, order: moveSection(ids, id, by) } });
	}
	function hideSection(id: string, hidden: boolean): void {
		const now = new Set(sidebarPrefs.hidden ?? []);
		if (hidden) now.add(id);
		else now.delete(id);
		preferences.update({ sidebar: { ...sidebarPrefs, hidden: [...now] } });
	}
	function resetSections(): void {
		preferences.update({ sidebar: { order: [], hidden: [], placement: {} } });
	}
	$effect(() => {
		sidebar.appsRunning = props().appsRunning;
	});

	$effect(() => sidebar.use());
	$effect(() => sidebar.sync());
	$effect(() => sidebar.reveal());
	$effect(() => {
		if (variant === "beside") sidebar.recordCurrent();
	});

	return {
		newKeys: formatKeys(KEYS.compose),
		appearance,
		auth,
		get places() { return places; },
		/** The Messages section, above the sidebar's own sections, once conversations are loaded. */
		get messagesList() { return messagesList; },
		/** The Docs section, while the Docs mod is on. */
		get docsList() { return docsList; },
		/** The sidebar's sections with what is new for the person marked, and their Unread section. */
		withUnread: (sections: NavKindSection[]) => (unread?.loaded ? withUnread(sections, unread.items, base, page.url.searchParams.get("ref")) : sections),
		get user() { return auth.user; },
		get phone() { return phone; },
		get canEdit() { return canEdit; },
		get store() { return store; },
		get workspace() { return workspace; },
		get orgName() { return orgName; },
		get query() { return query; },
		get orgs() { return orgs; },
		get workspaces() { return workspaces; },
		get switcherActions() { return switcherActions; },
		get accountOrg() { return accountOrg; },
		get orgLinks() { return orgLinks; },
		get accountLinks() { return accountLinks; },
		get accountOpen() { return accountOpen; },
		set accountOpen(value) { accountOpen = value; },
		get navHover() { return navHover; },
		get moreAnchor() { return moreAnchor; },
		set moreAnchor(value) { moreAnchor = value; },
		get moreRows() { return moreRows; },
		get moreNew() { return moreNew; },
		get placeMenu() { return placeMenu; },
		set placeMenu(value) { placeMenu = value; },
		openPlaceMenu,
		placeNav,
		get placementItems() { return placementItems; },
		get customizing() { return customizing; },
		set customizing(value) { customizing = value; },
		customizable,
		shownSections,
		moveSection: moveSectionTo,
		hideSection,
		resetSections,
		orgActions: () => nav.orgActions(admin, orgSettingsUrl(page.url.href, "general")),
		previewOrg: (id: string) => void nav.previewOrg(auth.orgs.find((a) => a.id === id) ?? null),
		openSettings: (tab: Parameters<typeof openSettings>[0]) => void openSettings(tab),
		openProfile: () => void openAccount("profile"),
		context,
		moreRow, signOut,
	};
}
