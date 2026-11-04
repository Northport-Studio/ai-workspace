/**
 * The sidebar of a workspace on screen, around what `sidebar.svelte.ts` lists: the switcher, More, the account and its
 * links. What `SidebarHost` draws.
 */
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { untrack } from "svelte";
import type { AccountPanelLink, ContextOrg, IconName, NavMenuAction, SidebarCustomizeItem } from "@yard/shared/ui";
import { accountUrl, openAccount } from "#lib/account/tabs.ts";
import { formatKeys, KEYS } from "#lib/hotkeys.svelte.ts";
import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
import { HOTKEYS_DOCS } from "#lib/palette/palette.svelte.ts";
import { openSettings } from "#lib/settings/tabs.ts";
import { appearance } from "#lib/state/appearance.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { ROLE_LABEL } from "#lib/format/nav.ts";
import { findOrgState } from "#lib/state/orgs.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import type { WorkspaceNav } from "./nav.svelte.ts";
import { HIDEABLE, type NavItemId } from "./nav-tree.svelte.ts";

const FOLDER_LABEL: Record<NavItemId, string> = { docs: "Docs", prototypes: "Prototypes", canvases: "Sheets", repos: "Repos", research: "Research" };
const FOLDER_ICON: Record<NavItemId, IconName> = { docs: "file-text", prototypes: "square-dashed", canvases: "grid", repos: "repo", research: "search" };
import type { WorkspacePlace } from "./places.ts";
import type { SidebarState } from "./sidebar.svelte.ts";
import { ContextTrayState } from "./context-tray.svelte.ts";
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
	const orgState = findOrgState();
	const billing = $derived(orgState?.billing.billing ?? null);
	const standing = $derived(!billing?.enabled ? null : billing.enterprise ? "Enterprise" : billing.caller.licensed ? "Licensed" : billing.caller.free ? "Owner" : "Read-only");
	const accountOrg = $derived(org ? { id: org.id, name: orgName, detail: [roleLabel(org.role), standing].filter(Boolean).join(" · ") } : null);
	const orgLinks = $derived<AccountPanelLink[]>([
		{ id: "members", label: "Members", icon: "users", href: orgSettingsUrl(page.url.href, "members") },
		{ id: "runners", label: nav.runners.loaded ? `Runners · ${nav.runners.runners.length}` : "Runners", icon: "server", href: `/${orgSlug}/runners` },
		...(admin ? [{ id: "billing", label: "Billing", icon: "key" as const, href: orgSettingsUrl(page.url.href, "billing") }, { id: "org-settings", label: "Settings", icon: "gear" as const, href: orgSettingsUrl(page.url.href, "general") }] : []),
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

	// ── More ────────────────────────────────────────────────────────────
	let moreAnchor = $state<HTMLElement | null>(null);
	type MoreRow = { id: string; label: string; icon: IconName; href?: string; run?: () => void; aside?: string; current?: boolean };
	const moreRows = $derived.by<MoreRow[][]>(() => [
		[
			{ id: "repositories", label: "Manage repositories", icon: "repo", href: `${base}/repos`, aside: workspace.repoCount ? String(workspace.repoCount) : undefined, current: place === "repos" },
			{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, aside: session.monitorsNav?.note?.label, current: place === "monitors" },
			{ id: "insights", label: "Insights", icon: "table", href: `${base}/insights`, current: place === "insights" },
			{ id: "apps", label: "Apps", icon: "globe", href: `${base}/apps`, aside: appsRunning ? String(appsRunning) : undefined, current: place === "apps" },
			{ id: "feedback", label: "Feedback", icon: "feedback", href: `${base}/feedback`, aside: session.feedbackNew ? String(session.feedbackNew) : undefined, current: place === "feedback" },
		],
		[
			{ id: "people", label: "People", icon: "users", run: onpeople, aside: peopleCount ? String(peopleCount) : undefined },
			{ id: "settings", label: "Settings", icon: "gear", run: () => void openSettings("general") },
		],
	]);
	function moreRow(row: MoreRow) {
		moreAnchor = null;
		onclose();
		if (row.run) row.run();
		else if (row.href) void goto(row.href);
	}

	// ── Projects' filter menu ───────────────────────────────────────────
	let filterAnchor = $state<HTMLElement | null>(null);
	let addAnchor = $state<HTMLElement | null>(null);
	let customizing = $state(false);
	const customizable = $derived<SidebarCustomizeItem[]>(
		sidebar.tree
			// The folders of Resources, in the person's order (the names the folders show).
			.sorted(HIDEABLE.map((id) => ({ id, label: FOLDER_LABEL[id], icon: FOLDER_ICON[id] })))
			.map((entry) => ({ ...entry, hidden: sidebar.tree.isHidden(entry.id) })),
	);

	// ── Goals ───────────────────────────────────────────────────────────
	let goalsAnchor = $state<HTMLElement | null>(null);
	function goalsRow(event: MouseEvent) {
		const goals = sidebar.goalRows;
		if (goals.length === 1) {
			onnavigate(goals[0]!.href);
			return;
		}
		goalsAnchor = goalsAnchor ? null : (event.currentTarget as HTMLElement);
	}
	const goalsWaiting = $derived((session.goals?.items ?? []).filter((goal) => goal.needsYou).length);
	const goalsRunning = $derived((session.goals?.items ?? []).filter((goal) => goal.state === "running" || goal.state === "waiting").length);
	const onGoal = $derived(sidebar.goalRows.some((row) => row.current));

	$effect(() => sidebar.use());
	$effect(() => sidebar.sync());
	$effect(() => sidebar.reveal());
	$effect(() => {
		if (variant === "beside") sidebar.recordCurrent();
	});

	return {
		searchKeys: formatKeys(KEYS.palette),
		appearance,
		auth,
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
		get addAnchor() { return addAnchor; },
		set addAnchor(value) { addAnchor = value; },
		get filterAnchor() { return filterAnchor; },
		set filterAnchor(value) { filterAnchor = value; },
		get customizing() { return customizing; },
		set customizing(value) { customizing = value; },
		get customizable() { return customizable; },
		get goalsAnchor() { return goalsAnchor; },
		set goalsAnchor(value) { goalsAnchor = value; },
		get goalsWaiting() { return goalsWaiting; },
		get goalsRunning() { return goalsRunning; },
		get onGoal() { return onGoal; },
		orgActions: () => nav.orgActions(admin, orgSettingsUrl(page.url.href, "general")),
		previewOrg: (id: string) => void nav.previewOrg(auth.orgs.find((a) => a.id === id) ?? null),
		openSettings: (tab: Parameters<typeof openSettings>[0]) => void openSettings(tab),
		openProfile: () => void openAccount("profile"),
		context,
		moreRow, goalsRow, signOut,
	};
}
