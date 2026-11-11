/**
 * The slim bar under the work: history, unsaved work and conflicts at its left, the quick actions (Files, Git, Terminal),
 * then Send feedback, the runner and how the connection is. What `WorkspaceFooter` draws.
 */
import { page } from "$app/state";
import { goto } from "$app/navigation";
import type { HealthTab, HistoryCommit, RunnerChipOther } from "@yard/shared/ui";
import { belowMinimum, loadSource } from "@yard/shared";
import { agoText, LAG_AFTER_MS } from "#lib/realtime/health.svelte.ts";
import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
import { openSettings } from "#lib/settings/tabs.ts";
import { CommitDiff } from "#lib/state/commit-diff.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { WorkspaceNav } from "./nav.svelte.ts";
import type { WorkspacePlace } from "./places.ts";
import { relativeTime } from "./time.ts";
import { runnerChip, runnerOther } from "./top-bar.ts";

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
}

const AWAY_TEXT = "The runner is offline. These changes are kept and can be saved to history once it is back.";
const LAG_TEXT = { reconnecting: "Reconnecting", "no-reply": "No reply from the API", "runner-quiet": "Runner not responding" };
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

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
	const unsavedLabel = $derived(away ? (phone ? `${dirty.length} waiting` : `${plural(dirty.length, "change")} waiting for the runner`) : `${dirty.length} unsaved`);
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
		if (!session.runnerOnline) return { label: "Runner offline", dot: "danger" };
		if (lag) return { label: "Lagging, read-only", dot: "warn" };
		// A warning, not a failure: red stays for offline, and nothing becomes read-only because of it.
		if (load) return { label: "Under load", dot: "warn" };
		// The runner's name stands beside it: "northport-gpu-01 online".
		return { label: "online", dot: "ok" };
	});

	// ── The runner ──────────────────────────────────────────────────────
	let checking = $state(false);
	const runner = $derived.by(() => {
		const chip = runnerChip({
			runner: workspace.runner,
			ready: workspace.status === "ready",
			online: session.runnerOnline,
			load: health.load,
			lastSyncedAt: session.lastSyncedAt ?? workspace.lastSyncedAt,
			storage: workspace.storageConnected,
			lag: lag ? { reason: lag, sinceReplyMs: health.sinceReplyMs } : null,
			host: health.host,
			rttMs: health.runnerRttMs,
		});
		if (!chip) return null;
		const row = nav.runners.runners.find((r) => r.id === workspace.runner?.id);
		const canMove = workspace.role === "owner" && (chip.kind !== "offline" || workspace.storageConnected);
		return {
			...chip,
			facts: [...(row ? [{ label: "Hosting", value: row.hosting.enabled ? `On · ${plural(props().appsRunning, "app")} running` : "Off" }, { label: "Workspaces on it", value: String(row.workspaceCount) }] : []), ...chip.facts],
			others: nav.runners.runners.filter((r) => r.id !== workspace.runner?.id).map((r): RunnerChipOther => runnerOther(r, runnerSettingsUrl(page.url.href, r.id))),
			allHref: `/${orgSlug}/runners`,
			connectHref: props().admin ? `/${orgSlug}/runners?register=1` : undefined,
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

	// ── What hangs from the bar: one at a time ──────────────────────────
	type Open = "history" | "save" | "runner" | "health" | "more";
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
		if (open?.what === "runner") void nav.runners.load();
	}
	const close = () => (open = null);
	const fromEvent = (what: Open) => (event: MouseEvent) => toggle(what, event.currentTarget as HTMLElement);
	/** A row of a phone's "…": it hangs what it opens from the same button. */
	const fromMore = (what: Open) => {
		open = null;
		// After the menu has closed itself, which clears what is open.
		if (moreButton) requestAnimationFrame(() => toggle(what, moreButton!));
	};

	// The chip goes away once everything is saved, and its popover with it.
	$effect(() => {
		if (dirty.length === 0 && open?.what === "save") open = null;
	});
	// The runner's card says what kind of machine this is as soon as the organisation's list is read.
	$effect(() => {
		void nav.runners.load();
	});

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
			if (code === "runner_offline" || code === "timeout" || code === "runner_timeout") session.toast("The runner did not answer. Your changes are kept and can be saved once it is back.", "error");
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
		if (!session.canEdit) return session.toast(session.runnerOnline ? "Viewers cannot revert the canvas." : "The runner is offline, so the canvas cannot be reverted.");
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
		get runner() { return runner; },
		get runnerName() { return workspace.runner?.name ?? "No runner"; },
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
		get emptyHistory() { return session.runnerOnline ? "No history yet." : "History is not available while the runner is offline."; },
		get canOpenCommit() { return session.runnerOnline; },
		get lastReply() { return health.apiRttMs !== null || health.stale ? `${agoText(health.sinceReplyMs)} ago` : null; },
		get replyAge() { return health.sinceReplyMs > LAG_AFTER_MS ? ("late" as const) : health.stale ? ("stale" as const) : ("fresh" as const); },
		get health() { return health; },
		get lagText() { return lag ? LAG_TEXT[lag] : null; },
		get synced() { return synced; },
		get sizeWarning() { return session.runnerOnline && health.host?.memTotalBytes ? belowMinimum({ memBytes: health.host.memTotalBytes }) : null; },
		goRunners: () => void goto(`/${orgSlug}/runners`),
		limits: () => {
			open = null;
			void openSettings("resources");
		},
		toggle, close, fromEvent, fromMore, save, openCommit, askRevert, revert,
	};
}
