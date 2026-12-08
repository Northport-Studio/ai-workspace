/**
 * The slim bar under the work: history, unsaved work and conflicts at its left, the quick actions (Files, Git, Terminal),
 * then Send feedback and how the connection is (the runner itself is in the Runners pill, at the end of the tab strip).
 * What `WorkspaceFooter` draws.
 */
import { page } from "$app/state";
import { goto } from "$app/navigation";
import type { HealthTab, HistoryCommit } from "@yard/shared/ui";
import { belowMinimum, loadSource, plural } from "@yard/shared";
import { agoText, LAG_AFTER_MS } from "#lib/realtime/health.svelte.ts";
import { connectUrl, runnersPanelUrl } from "#lib/runners/settings-param.ts";
import { DESKTOP_DOCS, desktopDownloads } from "#lib/runners/register-steps.ts";
import { openSettings } from "#lib/settings/tabs.ts";
import { CommitDiff } from "#lib/state/commit-diff.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { WorkspaceNav } from "./nav.svelte.ts";
import type { WorkspacePlace } from "./places.ts";
import { relativeTime } from "./time.ts";
import { everySecond } from "./clock.svelte.ts";


export interface WorkspaceFooterProps {
	session: WorkspaceSession;
	nav: WorkspaceNav;
	orgSlug: string;
	admin: boolean;
	base: string;
	place: WorkspacePlace;
	canTerminal: boolean;
	appsRunning: number;
	onfeedback: () => void;
	/** The chats list (plan 8): on a desktop its button is in the bar, so nothing floats over a pane's composer. */
	chats?: { unread: number; open: boolean; toggle: () => void };
}

const AWAY_TEXT = "The computer is offline. These changes are kept and can be saved to history once it is back.";
const LAG_TEXT = { reconnecting: "Reconnecting", "no-reply": "No reply from the API", "runner-quiet": "Computer not responding" };

type Commit = HistoryCommit & { author: string };

/** Call while the component starts: the effects run for as long as it is there. */
export function workspaceFooter(props: () => WorkspaceFooterProps) {
	const session = $derived(props().session);
	const nav = $derived(props().nav);
	const orgSlug = $derived(props().orgSlug);
	const workspace = $derived(session.workspace!);
	const layout = $derived(session.layout!);
	const history = $derived(session.history);
	const dirty = $derived(session.dirty);
	const conflictCount = $derived(session.conflicts?.count ?? 0);
	const phone = $derived(viewport.phone);
	/** The runner is away: what was changed waits for it, so Save says why it cannot rather than trying and failing. */
	const away = $derived(session.ready && !session.runnerOnline && workspace.role !== "viewer");
	const unsavedLabel = $derived(away ? (phone ? `${dirty.length} waiting` : `${plural(dirty.length, "change")} waiting for the computer`) : `${dirty.length} unsaved`);
	const commits = $derived<Commit[]>((history?.commits ?? []).map((commit) => ({ sha: commit.sha, short: commit.short, message: commit.message, author: commit.author, isHead: commit.isHead, when: relativeTime(commit.date) })));
	const headHash = $derived(history?.shortHead ?? session.head?.slice(0, 7) ?? null);
	const headLabel = $derived(`${headHash ?? "No history"} on main`);
	const synced = $derived(relativeTime(session.lastSyncedAt));

	// ── How the connection is ───────────────────────────────────────────
	const health = $derived(session.health);
	const lag = $derived(health.lagReason);
	/** Close to a limit (the machine's, or the workspace's own CPU and memory); null when it is not. */
	const load = $derived(session.ready && session.runnerOnline && health.load && health.load.level !== "normal" ? health.load : null);
	/** The one status the bar shows; the card behind it has the numbers. */
	const status = $derived.by((): { label: string; dot: "ok" | "warn" | "danger" | "neutral" } => {
		if (!session.ready) return { label: "Not set up", dot: "neutral" };
		if (!session.runnerOnline) return { label: "Computer offline", dot: "danger" };
		if (lag) return { label: "Lagging, read-only", dot: "warn" };
		// A warning, not a failure: red stays for offline, and nothing becomes read-only because of it.
		if (load) return { label: "Under load", dot: "warn" };
		return { label: "Connected", dot: "ok" };
	});

	// ── What hangs from the bar: one at a time ──────────────────────────
	type Open = "history" | "save" | "health" | "more" | "desktop";
	let open = $state.raw<{ what: Open; anchor: HTMLElement } | null>(null);
	let moreButton = $state<HTMLElement | null>(null);
	let healthTab = $state<HealthTab>("connection");
	let message = $state("");
	/** The commit a Revert was pressed on, waiting to be confirmed. */
	let reverting = $state<HistoryCommit | null>(null);
	/** The commit whose changes are shown large over the page. */
	let viewing = $state.raw<{ commit: Commit; diff: CommitDiff } | null>(null);

	function toggle(what: Open, anchor: HTMLElement) {
		open = open?.what === what ? null : { what, anchor };
		if (open?.what === "history" && session.runnerOnline) void history?.load();

	}
	const close = () => (open = null);
	const fromEvent = (what: Open) => (event: MouseEvent) => toggle(what, event.currentTarget as HTMLElement);
	/** A row of a phone's "…": it hangs what it opens from the same button. */
	const fromMore = (what: Open) => {
		open = null;
		// After the menu has closed itself, which clears what is open.
		if (moreButton) requestAnimationFrame(() => toggle(what, moreButton!));
	};

	// The health card counts the last reply in seconds while it is open.
	$effect(() => (open?.what === "health" ? everySecond() : undefined));
	// The chip goes away once everything is saved, and its popover with it.
	$effect(() => {
		if (dirty.length === 0 && open?.what === "save") open = null;
	});
	// The Runners pill counts the organisation's runners: read them once the workspace is open.
	$effect(() => {
		void nav.runners.load();
	});
	// Yard for desktop's downloads (public, cached a minute): the bar offers them only when this Yard publishes the app.
	$effect(() => {
		if (nav.runners.releases === null) void nav.runners.loadReleases();
	});
	const downloads = $derived(desktopDownloads(nav.runners.releases?.desktop, typeof navigator === "undefined" ? "" : navigator.userAgent));

	async function save() {
		if (!history || away) return;
		try {
			await history.save(message);
			message = "";
			open = null;
			session.toast("Saved to history");
		} catch (err) {
			// The runner went just now, and the server has not noticed yet: nothing is lost, it waits.
			const code = (err as { code?: string }).code;
			if (code === "runner_offline" || code === "timeout" || code === "runner_timeout") session.toast("The computer did not answer. Your changes are kept and can be saved once it is back.", "error");
			else session.toast(errorText(err), "error");
		}
	}

	function openCommit(sha: string) {
		const commit = commits.find((candidate) => candidate.sha === sha);
		if (!commit) return;
		const diff = new CommitDiff(workspace.id, null, sha);
		viewing = { commit, diff };
		open = null;
		void diff.load();
	}

	function askRevert(sha: string) {
		if (!session.canEdit) return session.toast(session.runnerOnline ? "Viewers cannot revert the canvas." : "The computer is offline, so the canvas cannot be reverted.");
		reverting = commits.find((commit) => commit.sha === sha) ?? null;
		open = null;
		viewing = null;
	}

	async function revert() {
		if (!history || !reverting) return;
		const target = reverting;
		try {
			await history.revert(target.sha);
			session.toast(`Reverted to ${target.short}`);
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			reverting = null;
		}
	}

	return {
		AWAY_TEXT,
		get session() { return session; },
		get layout() { return layout; },
		get phone() { return phone; },
		get dirty() { return dirty; },
		get canSave() { return dirty.length > 0 && (session.canEdit || away); },
		get conflictCount() { return conflictCount; },
		get away() { return away; },
		get unsavedLabel() { return unsavedLabel; },
		get headLabel() { return headLabel; },
		get headHash() { return headHash; },
		get commits() { return commits; },
		get canRevert() { return workspace.role !== "viewer"; },
		get status() { return status; },
		get lag() { return lag; },
		get load() { return load; },
		get loadSource() { return loadSource(load); },
		get runnersHref() { return runnersPanelUrl(page.url.href, true); },
		get downloads() { return downloads; },
		DESKTOP_DOCS,
		get connectHref() { return connectUrl(page.url.href, true, workspace.id); },
		get open() { return open; },
		get moreButton() { return moreButton; },
		set moreButton(value) { moreButton = value; },
		get healthTab() { return healthTab; },
		set healthTab(value) { healthTab = value; },
		get message() { return message; },
		set message(value) { message = value; },
		get reverting() { return reverting; },
		set reverting(value) { reverting = value; },
		get viewing() { return viewing; },
		set viewing(value) { viewing = value; },
		get saving() { return history?.saving ?? false; },
		get historyLoading() { return history?.loading ?? false; },
		get revertBusy() { return history?.reverting !== null; },
		get emptyHistory() { return session.runnerOnline ? "No history yet." : "History is not available while the computer is offline."; },
		get canOpenCommit() { return session.runnerOnline; },
		get lastReply() { return health.apiRttMs !== null || health.stale ? `${agoText(health.sinceReplyMs)} ago` : null; },
		get replyAge() { return health.sinceReplyMs > LAG_AFTER_MS ? ("late" as const) : health.stale ? ("stale" as const) : ("fresh" as const); },
		get health() { return health; },
		get lagText() { return lag ? LAG_TEXT[lag] : null; },
		get synced() { return synced; },
		get sizeWarning() { return session.runnerOnline && health.host?.memTotalBytes ? belowMinimum({ memBytes: health.host.memTotalBytes }) : null; },
		goRunners: () => void goto(runnersPanelUrl(page.url.href, true)),
		limits: () => {
			open = null;
			void openSettings("resources");
		},
		toggle, close, fromEvent, fromMore, save, openCommit, askRevert, revert,
	};
}
