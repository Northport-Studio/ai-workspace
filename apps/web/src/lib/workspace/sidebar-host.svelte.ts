/**
 * The sidebar of a workspace on screen, around what `sidebar.svelte.ts` lists: the switcher with the runner in it, More,
 * the account and its links, unsaved work and history. What `SidebarHost` draws.
 */
import { goto } from "$app/navigation";
import { page } from "$app/state";
import type { AccountPanelLink, ContextOrg, HealthTab, IconName, NavMenuAction, SidebarCustomizeItem } from "@yard/shared/ui";
import { belowMinimum } from "@yard/shared";
import { accountUrl, openAccount } from "#lib/account/tabs.ts";
import { formatKeys, KEYS } from "#lib/hotkeys.svelte.ts";
import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
import { HOTKEYS_DOCS } from "#lib/palette/palette.svelte.ts";
import { agoText, LAG_AFTER_MS } from "#lib/realtime/health.svelte.ts";
import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
import { openSettings } from "#lib/settings/tabs.ts";
import { appearance } from "#lib/state/appearance.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { errorText, ROLE_LABEL } from "#lib/state/nav.ts";
import { findOrgState } from "#lib/state/orgs.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import type { WorkspaceNav } from "./nav.svelte.ts";
import { HIDEABLE } from "./nav-tree.svelte.ts";
import type { WorkspacePlace } from "./places.ts";
import type { SidebarState } from "./sidebar.svelte.ts";
import { runnerChip, runnerOther } from "./top-bar.ts";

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
	canTerminal: boolean;
	appsRunning: number;
	peopleCount: number;
	onnew?: () => void;
	onsearch: () => void;
	onpeople: () => void;
	onfeedback: () => void;
	onquickstart?: () => void;
	onclose?: () => void;
	onnavigate: (href: string) => void;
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
	const canTerminal = $derived(props().canTerminal);
	const appsRunning = $derived(props().appsRunning);
	const peopleCount = $derived(props().peopleCount);
	const onpeople = () => props().onpeople();
	const onclose = () => props().onclose?.();
	const onnavigate = (href: string) => props().onnavigate(href);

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

	// ── The runner, in the switcher: a dot on the button ────────────────
	let checking = $state(false);
	let runnerRow = $state<HTMLElement | null>(null);
	let healthOpen = $state(false);
	const runner = $derived.by(() => {
		const chip = runnerChip({
			runner: workspace.runner,
			ready: workspace.status === "ready",
			online: session.runnerOnline,
			load: session.health.load,
			lastSyncedAt: session.lastSyncedAt ?? workspace.lastSyncedAt,
			storage: workspace.storageConnected,
			lag: session.health.lagReason ? { reason: session.health.lagReason, sinceReplyMs: session.health.sinceReplyMs } : null,
			host: session.health.host,
			rttMs: session.health.runnerRttMs,
		});
		if (!chip) return null;
		const row = nav.runners.runners.find((r) => r.id === workspace.runner?.id);
		const canMove = workspace.role === "owner" && (chip.kind !== "offline" || workspace.storageConnected);
		return {
			...chip,
			facts: [...(row ? [{ label: "Hosting", value: row.hosting.enabled ? `On · ${plural(appsRunning, "app")} running` : "Off" }, { label: "Workspaces on it", value: String(row.workspaceCount) }] : []), ...chip.facts],
			others: nav.runners.runners.filter((r) => r.id !== workspace.runner?.id).map((r) => runnerOther(r, runnerSettingsUrl(page.url.href, r.id))),
			allHref: `/${orgSlug}/runners`,
			connectHref: admin ? `/${orgSlug}/runners?register=1` : undefined,
			retrying: checking,
			onretry: chip.kind === "ok" ? undefined : async () => {
				checking = true;
				try {
					await session.refresh();
				} finally {
					checking = false;
				}
			},
			onmove: canMove ? () => void openSettings("runner") : undefined,
			settingsHref: workspace.runner ? runnerSettingsUrl(page.url.href, workspace.runner.id) : undefined,
		};
	});
	const dot = $derived(runner?.kind === "offline" ? ("danger" as const) : runner?.kind === "lagging" || runner?.kind === "busy" ? ("warn" as const) : runner ? ("ok" as const) : undefined);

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
			{ id: "history", label: "History", icon: "clock", href: `${base}/history`, current: place === "history" },
			...(canTerminal ? [{ id: "terminal", label: "Terminal", icon: "terminal" as const, href: `${base}/terminal`, current: place === "terminal" }] : []),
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
	let customizing = $state(false);
	const customizable = $derived<SidebarCustomizeItem[]>(
		sidebar.tree
			.sorted(HIDEABLE.map((id) => ({ id, label: { pinned: "Pinned", docs: "Docs", uploads: "Uploads", repos: "Repositories", prototypes: "Prototypes", research: "Research", canvases: "Sheets" }[id], icon: { pinned: "pin", docs: "file-text", uploads: "upload", repos: "repo", prototypes: "square-dashed", research: "search", canvases: "grid" }[id] as IconName })))
			.map((entry) => ({ ...entry, group: "content" as const, hidden: sidebar.tree.isHidden(entry.id) })),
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

	// ── Unsaved work and history, at the head of Resources ──────────────
	const dirty = $derived(session.dirty);
	const conflictCount = $derived(session.conflicts?.count ?? 0);
	const away = $derived(session.ready && !session.runnerOnline && workspace.role !== "viewer");
	const AWAY_TEXT = "The runner is offline. These changes are kept and can be saved to history once it is back.";
	let saveAnchor = $state<HTMLElement | null>(null);
	let message = $state("");
	$effect(() => {
		if (dirty.length === 0) saveAnchor = null;
	});
	async function save() {
		const history = session.history;
		if (!history || away) return;
		try {
			await history.save(message);
			message = "";
			saveAnchor = null;
			session.toast("Saved to history");
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (code === "runner_offline" || code === "timeout" || code === "runner_timeout") session.toast("The runner did not answer. Your changes are kept and can be saved once it is back.", "error");
			else session.toast(errorText(err), "error");
		}
	}

	const health = $derived(session.health);
	const lag = $derived(health.lagReason);
	const LAG_TEXT = { reconnecting: "Reconnecting", "no-reply": "No reply from the API", "runner-quiet": "Runner not responding" };
	let healthTab = $state<HealthTab>("connection");

	$effect(() => sidebar.use());
	$effect(() => sidebar.sync());
	$effect(() => sidebar.reveal());
	$effect(() => {
		if (variant === "beside") sidebar.recordCurrent();
	});
	$effect(() => {
		void sidebar.readChangedFiles(sidebar.openProject);
	});
	// The child threads under the open project: read as its chat moves on.
	$effect(() => {
		const chat = session.chat;
		if (!sidebar.openProject) return void (sidebar.threads = []);
		void chat?.messages.length;
		void chat?.status;
		void sidebar.readThreads(chat?.id ?? null);
	});

	const LAG_LABEL = LAG_TEXT;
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
		get runner() { return runner; },
		get dot() { return dot; },
		get accountOrg() { return accountOrg; },
		get orgLinks() { return orgLinks; },
		get accountLinks() { return accountLinks; },
		get accountOpen() { return accountOpen; },
		set accountOpen(value) { accountOpen = value; },
		get runnerRow() { return runnerRow; },
		set runnerRow(value) { runnerRow = value; },
		get healthOpen() { return healthOpen; },
		set healthOpen(value) { healthOpen = value; },
		get healthTab() { return healthTab; },
		set healthTab(value) { healthTab = value; },
		get health() { return health; },
		get lag() { return lag; },
		get lagText() { return lag ? LAG_LABEL[lag] : null; },
		get moreAnchor() { return moreAnchor; },
		set moreAnchor(value) { moreAnchor = value; },
		get moreRows() { return moreRows; },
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
		get dirty() { return dirty; },
		get conflictCount() { return conflictCount; },
		get away() { return away; },
		get saveAnchor() { return saveAnchor; },
		set saveAnchor(value) { saveAnchor = value; },
		get message() { return message; },
		set message(value) { message = value; },
		AWAY_TEXT,
		lastReply: () => (health.apiRttMs !== null || health.stale ? `${agoText(health.sinceReplyMs)} ago` : null),
		replyAge: () => (health.sinceReplyMs > LAG_AFTER_MS ? ("late" as const) : health.stale ? ("stale" as const) : ("fresh" as const)),
		sizeWarning: () => (session.runnerOnline && health.host?.memTotalBytes ? belowMinimum({ memBytes: health.host.memTotalBytes }) : null),
		orgActions: () => nav.orgActions(admin, orgSettingsUrl(page.url.href, "general")),
		previewOrg: (id: string) => void nav.previewOrg(auth.orgs.find((a) => a.id === id) ?? null),
		openSettings: (tab: Parameters<typeof openSettings>[0]) => void openSettings(tab),
		openProfile: () => void openAccount("profile"),
		moreRow, goalsRow, save, signOut,
	};
}
