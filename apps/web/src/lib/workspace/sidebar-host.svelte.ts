/**
 * The sidebar of a workspace on screen, around what `sidebar.svelte.ts` lists: the switcher, More, the account and its
 * links. What `SidebarHost` draws.
 */
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { untrack } from "svelte";
import type { AccountPanelLink, ContextOrg, IconName, NavKindSection, NavMenuAction, NavPlace, SidebarCustomizeItem } from "@yard/shared/ui";
import { FOLDER_ICON, FOLDER_LABEL, HIDEABLE } from "./nav-tree.svelte.ts";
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

import type { WorkspacePlace } from "./places.ts";
import type { SidebarState } from "./sidebar.svelte.ts";
import { ContextTrayState } from "./context-tray.svelte.ts";
import { messagesFor } from "#lib/messages/messages.svelte.ts";
import { messagesSection } from "./messages-section.ts";
import { withUnread } from "./unread-section.ts";
import { unreadFor } from "./unread.svelte.ts";
import { PlacesNotes } from "./places-notes.svelte.ts";
import { RepoData } from "#lib/repos/repo-data.svelte.ts";
import { relativeTime } from "./time.ts";

export interface SidebarHostProps {
	session: WorkspaceSession;
	sidebar: SidebarState;
	nav: WorkspaceNav;
	orgSlug: string;
	org: { id: string; name: string; role: string } | null;
	admin: boolean;
	base: string;
	place: WorkspacePlace;
	variant: "beside" | "drawer";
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
	const variant = $derived(props().variant);
	const appsRunning = $derived(props().appsRunning);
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
	const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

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
		{ id: "runners", label: nav.runners.loaded ? `Runners · ${nav.runners.runners.length}` : "Runners", icon: "server", href: `/${orgSlug}/runners` },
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
	// Every place the sidebar does not list itself (Feedback is a row of the foot), in groups under a heading: what the
	// workspace learns (Insights, History, Conflicts), what it is built from (Prototypes, Sheets, Repositories, Apps, Actions), making
	// something, and the workspace itself (Customize sidebar, People, Settings).
	let moreAnchor = $state<HTMLElement | null>(null);
	type MoreRow = { id: string; label: string; icon: IconName; href?: string; run?: () => void; aside?: string; current?: boolean };
	type MoreGroup = { label: string; rows: MoreRow[] };
	const moreRows = $derived.by<MoreGroup[]>(() => (<MoreGroup[]>[
		{
			label: "Workspace",
			rows: [

				{ id: "insights", label: "Insights", icon: "table", href: `${base}/insights`, current: place === "insights" },
				{ id: "history", label: "History", icon: "history", href: `${base}/history`, current: place === "history" },
				...(session.conflicts?.count ? [{ id: "conflicts", label: "Conflicts", icon: "alert" as const, href: session.conflictsHref(), aside: String(session.conflicts.count), current: place === "conflicts" }] : []),
			],
		},
		{
			label: "Build",
			rows: [
				{ id: "prototypes", label: "Prototypes", icon: FOLDER_ICON.prototypes, href: `${base}/prototypes`, current: place === "prototypes" || place === "prototype" },
				{ id: "sheets", label: "Sheets", icon: FOLDER_ICON.canvases, href: `${base}/canvases`, current: place === "canvases" || place === "sheet" },
				{ id: "repositories", label: "Repositories", icon: "repo", href: `${base}/repos`, aside: workspace.repoCount ? String(workspace.repoCount) : undefined, current: place === "repos" },
				{ id: "apps", label: "Apps", icon: "grid", href: `${base}/apps`, aside: appsRunning ? `${appsRunning} running` : undefined, current: place === "apps" },
				{ id: "actions", label: "Actions", icon: "zap", href: `${base}/actions`, current: place === "actions" },
			],
		},
		{ label: "New", rows: sidebar.newResource.map((entry) => ({ id: `new-${entry.id}`, label: entry.label, icon: entry.icon, run: entry.onselect })) },
		{
			label: "Settings",
			rows: [
				{ id: "customize", label: "Customize sidebar", icon: "sliders", run: () => (customizing = true) },
				{ id: "people", label: "People", icon: "users", run: onpeople, aside: peopleCount ? String(peopleCount) : undefined },
				{ id: "settings", label: "Workspace settings", icon: "gear", run: () => void openSettings("general") },
			],
		},
	]).filter((group) => group.rows.length > 0));
	function moreRow(row: MoreRow) {
		moreAnchor = null;
		onclose();
		if (row.run) row.run();
		else if (row.href) void goto(row.href);
	}

	// ── Customize sidebar ───────────────────────────────────────────────
	// Which folders Resources shows, and in which order: More in workspace opens it, so hidden folders can always come back.
	let customizing = $state(false);
	const customizable = $derived<SidebarCustomizeItem[]>(
		sidebar.tree
			.sorted(HIDEABLE.map((id) => ({ id, label: FOLDER_LABEL[id], icon: FOLDER_ICON[id] })))
			.map((entry) => ({ ...entry, hidden: sidebar.tree.isHidden(entry.id) })),
	);

	// ── The places ──────────────────────────────────────────────────────
	// Inbox counts unread messages live, from the person's own channel.
	const messages = $derived(workspace && auth.user ? messagesFor(workspace.id, auth.user.id) : null);
	$effect(() => messages?.start());
	// Calendar's "2 today" and Plan's current cycle, read once per workspace.
	const notes = $derived(workspace ? new PlacesNotes(workspace.id) : null);
	$effect(() => void notes?.load());
	// What is new in the docs, tasks, cycles and projects the person follows: bold rows with a dot, and an Unread section.
	const unread = $derived(workspace && auth.user ? unreadFor(workspace.id, auth.user.id) : null);
	$effect(() => unread?.start());
	const messagesList = $derived(
		messages?.loaded
			? {
					...messagesSection(messages.conversations, `${base}/inbox`, place === "inbox" ? page.url.searchParams.get("c") : null, () => {
						onclose();
						void goto(`${base}/inbox?new=dm`);
					}),
					folded: sidebar.tree.folded("messages"),
				}
			: null,
	);
	// Every heading folds: Unread (added around the sidebar's own sections) too.
	const folding = (sections: NavKindSection[]) => sections.map((section) => (section.id === "unread" && section.folded === undefined ? { ...section, folded: sidebar.tree.folded("unread") } : section));
	// Search is a bar at the top: clicking it opens the palette.
	const search = $derived({ label: "Search", keys: phone ? undefined : formatKeys(KEYS.palette), onselect: () => props().onsearch() });
	const places = $derived<NavPlace[]>([
		{ id: "home", label: "Home", icon: "home", href: base, current: place === "home" },
		{ id: "inbox", label: "Inbox", icon: "inbox", href: `${base}/inbox`, count: messages?.unread || undefined, current: place === "inbox", data: { "data-sidebar-inbox": "" } },
		{ id: "calendar", label: "Calendar", icon: "calendar", href: `${base}/calendar`, count: notes?.todayCount ? `${notes.todayCount} today` : undefined, current: place === "calendar", data: { "data-sidebar-calendar": "" } },
		{ id: "plan", label: "Plan", icon: "sliders", href: `${base}/plan`, count: notes?.cycleName ?? undefined, current: place === "plan", data: { "data-sidebar-plan": "" } },
		{ id: "files", label: "Files", icon: "folder", href: `${base}/files`, count: sidebar.fileCount, current: place === "files" },
	]);
	$effect(() => {
		sidebar.appsRunning = appsRunning;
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
		get search() { return search; },
		/** The Messages section, above the sidebar's own sections, once conversations are loaded. */
		get messagesList() { return messagesList; },
		/** The sidebar's sections with what is new for the person marked, and their Unread section. */
		withUnread: (sections: NavKindSection[]) => folding(unread?.loaded ? withUnread(sections, unread.items, base, page.url.searchParams.get("ref")) : sections),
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
		get moreAnchor() { return moreAnchor; },
		set moreAnchor(value) { moreAnchor = value; },
		get moreRows() { return moreRows; },
		get customizing() { return customizing; },
		set customizing(value) { customizing = value; },
		get customizable() { return customizable; },
		orgActions: () => nav.orgActions(admin, orgSettingsUrl(page.url.href, "general")),
		previewOrg: (id: string) => void nav.previewOrg(auth.orgs.find((a) => a.id === id) ?? null),
		openSettings: (tab: Parameters<typeof openSettings>[0]) => void openSettings(tab),
		openProfile: () => void openAccount("profile"),
		context,
		moreRow, signOut,
	};
}
