<script lang="ts">
	/*
	 * The paper pane beside a project's canvas: spec.md as a collaborative
	 * document, the agent's plan and criteria progress while it works, and the
	 * bar that moves the project on (Work, Stop, Push, PRs, Close).
	 * Once the work is done the bar always names the next step: see `doneBar`.
	 */
	import { untrack } from "svelte";
	import { isContextual } from "@yard/shared/canvas";
	import { modelFor } from "@yard/shared/contract";
	import { Banner, Button, Icon, CommentThread, ConfirmDialog, criteriaSentence, ConflictCard, CriteriaProgress, GitOperationDialog, Menu, MenuDivider, MenuItem, OpenCriteriaCard, PaperPane, PlanCard, Skeleton, SpecActionBar, SpecSkeleton, Spinner, type PlanPhase, type PlanStep } from "@yard/shared/ui";
	import { noteDnd, noteFiles } from "#lib/canvas/note-dnd.ts";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import { summarizeProgress } from "@yard/shared";
	import { activityLine, agentAtWork, backgroundCaption, doneBar, openCriteria, prStage, statusCriteria, type ContainerDto, type DoneAction } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { SpecReferences } from "./spec-refs.svelte.ts";
	import type { ContainerView } from "./view.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { api, unwrap } from "#lib/api.ts";
	import { baseName, operationName } from "./git-ladder.ts";
	import { filesToResolve } from "#lib/code/resolve-files.ts";
	import QueueMergeDialog from "#lib/workspace/QueueMergeDialog.svelte";
	import { openSettings } from "#lib/settings/tabs.ts";

	let specRoot = $state<HTMLElement | null>(null);

	interface Props {
		session: WorkspaceSession;
		/** Null until the project's document may be opened (the runner is still setting the project up). */
		view: ContainerView | null;
		container: ContainerDto;
		/** "View merged PRs", "Review changes": the page shows its Git tab, on the worktree `repo` when one is meant. */
		ongit: (repo?: string) => void;
		/** Something referenced in the spec opens on the canvas: the page shows the canvas where it is not beside the spec. */
		oncanvas?: () => void;
		/** A referenced file opens in the Files view: of the project, or of the worktree `repo`. Without a path, the view itself. */
		onfile?: (path: string | null, repo?: string) => void;
	}

	let { session, view, container, ongit, oncanvas, onfile }: Props = $props();

	const containers = $derived(session.containerState!);
	const canvas = $derived(view?.canvas ?? null);
	const canEdit = $derived(session.canEdit);
	const busy = $derived(containers.isBusy(container.id));
	const worktreeCount = $derived(container.repos.filter((repo) => repo.mode === "worktree").length);

	// ── References ──────────────────────────────────────────────────────
	// The spec points at what is on the canvas beside it: one lookup per open project document.
	const references = $derived.by(() => {
		const current = view;
		return current
			? untrack(
					() =>
						new SpecReferences({
							canvas: current.canvas,
							container: () => container,
							link: async (blockIds) => {
								if (!(await containers.link(container.id, blockIds))) throw new Error(containers.error ?? "The block could not be linked to this task.");
							},
							showCanvas: () => oncanvas?.(),
							openFile: (path, repo) => onfile?.(path, repo),
						}),
				)
			: null;
	});
	$effect(() => {
		const current = references;
		return () => current?.destroy();
	});

	/** Why the last action here failed. */
	let failure = $state.raw<{ text: string; code: string | null } | null>(null);
	/** The merge waiting for its confirm: merging alone, or merging and then closing the project. */
	let confirmMerge = $state<"merge" | "merge-close" | null>(null);
	/** "Open PRs" with spec criteria open: confirmed first, then they open as drafts. */
	let confirmPrs = $state(false);
	/** "Queue for merge" waits for its confirm. */
	let confirmQueue = $state(false);

	async function act(run: () => Promise<boolean>, done?: string): Promise<boolean> {
		failure = null;
		const ok = await run();
		if (ok) {
			if (done) session.toast(done);
		} else failure = { text: containers.error ?? "That did not work.", code: containers.errorCode };
		return ok;
	}

	// ── The plan ────────────────────────────────────────────────────────
	const AGENT_NAME: Record<string, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor", fake: "Scripted agent" };
	// A project started without a choice of its own runs with the workspace's default agent.
	const agent = $derived(container.agent.provider ? container.agent : { provider: session.workspace?.defaultAgent ?? null, model: session.workspace?.defaultModel ?? null, effort: session.workspace?.defaultEffort ?? null });
	const planMeta = $derived([agent.provider ? (AGENT_NAME[agent.provider] ?? agent.provider) : "Default agent", modelFor(agent.provider, agent.model), agent.effort ? `${agent.effort} effort` : null].filter(Boolean).join(", "));
	// A done project with an agent at work again counts as working: done is only what it falls back to.
	// Work the agent left running in the box counts too: its turn waits on it, it has not stopped.
	const working = $derived((container.status === "ready" || container.status === "done") && agentAtWork(container));
	const inBackground = $derived(working && container.agentState === "background");
	const running = $derived(container.status === "ready" && container.agentState === "running");
	/** What the agent is doing right now, when it says. */
	const live = $derived(activityLine(container));
	const currentStep = $derived(container.plan.findIndex((step) => step.status !== "completed"));
	const steps = $derived<PlanStep[]>(
		container.plan.map((step, i) => ({
			id: `s${i}`,
			text: step.text,
			// Only one step spins, and only while the agent is actually at work. A done project draws only what was completed as done.
			state: step.status === "completed" ? "done" : running && i === currentStep ? "running" : "pending",
			kind: i === 0 ? "read" : i === 1 ? "plan" : i === container.plan.length - 1 ? "verify" : "edit",
		})),
	);
	// The agent's progress file, when it keeps one: its steps by phase, kept across turns. The CLI's to-do list is the fallback.
	const file = $derived(container.progress && summarizeProgress(container.progress).total > 0 ? container.progress : null);
	const fileSummary = $derived(file ? summarizeProgress(file) : null);
	const phased = $derived(!!file?.phases.some((phase) => phase.title));
	const filePhases = $derived<PlanPhase[]>(
		(file?.phases ?? []).map((phase, p) => ({
			id: `p${p}`,
			title: phase.title ?? "Steps",
			commit: phase.steps.findLast((step) => step.commit)?.commit ?? null,
			current: fileSummary?.phase?.current === p + 1 && fileSummary.done < fileSummary.total,
			steps: phase.steps.map((step, i) => ({
				id: `p${p}s${i}`,
				text: step.n !== null ? `${step.n}. ${step.text}` : step.text,
				state: step.status === "done" ? "done" : step.status === "blocked" ? "blocked" : working && !inBackground && step === fileSummary?.current ? "running" : "pending",
				note: step.note,
			})),
		})),
	);
	const fileStepText = $derived(fileSummary ? `${fileSummary.phase ? `Phase ${fileSummary.phase.current}/${fileSummary.phase.total}, step` : "Step"} ${Math.min(fileSummary.total, fileSummary.done + 1)}/${fileSummary.total}: ${live ?? fileSummary.current?.text ?? ""}` : null);
	const stepText = $derived(fileStepText ?? (container.status === "done" ? (live ?? "Working on your message") : container.plan.length === 0 ? (live ?? "Reading the spec") : `Step ${Math.min(container.plan.length, (currentStep < 0 ? container.plan.length - 1 : currentStep) + 1)}/${container.plan.length}: ${container.plan[currentStep < 0 ? container.plan.length - 1 : currentStep]?.text ?? ""}`));
	// "12 min" moves on while the pane stays open: no server event says a minute has passed.
	let now = $state(Date.now());
	$effect(() => {
		if (!inBackground) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(timer);
	});
	/** What the working bar says: the work left running in the box while only that runs, else the step the agent is on. */
	const barText = $derived((inBackground ? backgroundCaption(container, now) : null) ?? stepText);
	// The open document knows which to-dos are ticked right now; the server's numbers are the fallback until it is read.
	const criteria = $derived(view && canvas?.sync === "synced" && view.criteria && view.criteria.total > 0 ? view.criteria : container.criteria);
	/** The base commits blocked criteria were compared against, one per repository, shown beside the criteria count. */
	const baselines = $derived.by(() => {
		const seen = new Map<string, { repo: string; branch: string; sha: string; count: number }>();
		for (const item of container.criteria.open) {
			const b = item.blocked;
			if (b && !seen.has(b.repo)) seen.set(b.repo, { repo: b.repo, branch: baseName(b.branch), sha: b.baseSha, count: b.count });
		}
		return [...seen.values()];
	});
	const showProgress = $derived((container.status === "ready" || container.status === "done") && criteria.total > 0);
	const showPlan = $derived((container.status === "ready" || container.status === "done") && (filePhases.length > 0 || steps.length > 0));

	// ── Done ────────────────────────────────────────────────────────────
	const pr = $derived(prStage(container));
	const prs = $derived(pr.worktrees.flatMap((repo) => (repo.pr ? [{ slug: repo.slug, ...repo.pr }] : [])));
	/** Spec criteria the done project still has open that nobody accepted: until they are worked on or accepted, merging waits. */
	const openCount = $derived(openCriteria(container));
	/** What the bar says and offers once the work is done: the next step, whatever state git is in. */
	const done = $derived(doneBar(container, openCount > 0 ? statusCriteria(container) : null));
	/** "Continue working": on the open criteria, when there are any. */
	const continueWork = () => act(() => containers.start(container.id, openCount > 0 ? { focus: "open-criteria" } : {}));
	/** The button the "More" menu of the done bar hangs from, while it is open. */
	let moreAnchor = $state<HTMLElement | null>(null);

	// ── Conflicts and half-done merges ──────────────────────────────────
	type WorktreeRepo = ContainerDto["repos"][number];
	const gitParams = (repo: WorktreeRepo) => ({ path: { ws: container.workspaceId }, query: { scope: "worktree" as const, container: container.slug, repo: repo.slug } });
	/** The worktrees whose pull request conflicts with its base, with the files (once worked out). */
	const conflicting = $derived(container.status === "done" ? pr.worktrees.filter((repo) => repo.pr?.state === "open" && repo.pr.mergeable === "conflicting" && !repo.operation) : []);
	/**
	 * The files each conflicting worktree's card lists, by `conflictKey`: read again whenever the branch or its base
	 * moves (a push, a fetch, a merge), not once per repository.
	 */
	let conflictFiles = $state.raw<Record<string, string[] | null>>({});
	const conflictKey = (repo: WorktreeRepo) => `${repo.slug}@${repo.pr?.number ?? ""}:${repo.aheadBase}/${repo.behindBase}/${repo.commits}/${repo.pushed ? 1 : 0}`;
	$effect(() => {
		for (const repo of conflicting) {
			const key = conflictKey(repo);
			if (untrack(() => key in conflictFiles)) continue;
			conflictFiles = { ...untrack(() => conflictFiles), [key]: null };
			void unwrap(api.GET("/v1/workspaces/{ws}/git/conflicts", { params: untrack(() => gitParams(repo)) }))
				.then((found) => (conflictFiles = { ...conflictFiles, [key]: found.files }))
				.catch(() => (conflictFiles = { ...conflictFiles, [key]: [] }));
		}
	});
	const resolvingRepo = $derived(containers.resolving[container.id] ?? null);
	/** More than one card above the done bar: they start collapsed, so the spec stays in view. A lone card is always open. */
	const stacked = $derived(conflicting.length + (openCount > 0 ? 1 : 0) > 1);
	/** Which stacked cards were opened here ("conflict:<repo>", "criteria"), while the pane is open. */
	let openedCards = $state<Record<string, boolean>>({});
	const cardExpanded = (key: string) => !stacked || !!openedCards[key];
	const cardToggle = (key: string) => (stacked ? (expanded: boolean) => (openedCards = { ...openedCards, [key]: expanded }) : undefined);
	/** The worktree whose half-done operation the dialog is about. */
	let finishing = $state<string | null>(null);
	const finishingRepo = $derived(finishing ? (pr.worktrees.find((repo) => repo.slug === finishing && repo.operation) ?? null) : null);
	let gitBusy = $state<"resolve" | "abort" | null>(null);

	/** "Resolve with the agent": the base is fetched first, so the agent merges what is on GitHub now. */
	async function resolve(repo: WorktreeRepo) {
		if (gitBusy) return;
		gitBusy = "resolve";
		failure = null;
		const inProgress = !!repo.operation;
		try {
			const fetch = async () => {
				try {
					await unwrap(api.POST("/v1/workspaces/{ws}/git/fetch", { params: gitParams(repo) }));
					return true;
				} catch (err) {
					const code = (err as { code?: string }).code ?? null;
					// A dropped connection says "Failed to fetch", which reads like git's own words: say what happened.
					const why = code === "network" ? "the connection to Yard dropped (the fetch may have taken too long). Try again." : ((err as Error).message ?? "the request failed");
					failure = { text: `Could not fetch ${baseName(repo.base)}: ${why}`, code };
					return false;
				}
			};
			// The files are read again after the fetch: it may have moved the base.
			const conflicts = async () => {
				const found = await unwrap(api.GET("/v1/workspaces/{ws}/git/conflicts", { params: gitParams(repo) }))
					.then((result) => result.files)
					.catch(() => conflictFiles[conflictKey(repo)] ?? []);
				conflictFiles = { ...conflictFiles, [conflictKey(repo)]: found };
				return found;
			};
			const files = await filesToResolve({ inProgress, conflicted: repo.conflicted, fetch, conflicts });
			if (!files) return;
			if (await session.resolveWithAgent(container.id, repo, files, inProgress, { workspaceId: container.workspaceId, container: container.slug })) finishing = null;
		} catch (err) {
			failure = { text: `Could not start the agent: ${(err as Error).message ?? "the request failed"}`, code: (err as { code?: string }).code ?? null };
		} finally {
			gitBusy = null;
		}
	}

	async function abort(repo: WorktreeRepo) {
		if (gitBusy) return;
		gitBusy = "abort";
		failure = null;
		try {
			const { aborted } = await unwrap(api.POST("/v1/workspaces/{ws}/git/abort", { params: gitParams(repo) }));
			session.toast(`Aborted the ${operationName(aborted)} in ${repo.slug}`);
			finishing = null;
			await containers.refresh(container.id);
		} catch (err) {
			failure = { text: `Could not abort: ${(err as Error).message ?? "the request failed"}`, code: (err as { code?: string }).code ?? null };
		} finally {
			gitBusy = null;
		}
	}

	// GitHub works out in the background whether a pull request merges: while it has not said, the project is read again.
	$effect(() => {
		if (container.status !== "done" || done.kind !== "checking") return;
		const id = container.id;
		const timer = setInterval(() => void containers.refresh(id), 4000);
		return () => clearInterval(timer);
	});

	function doneAction(id: string) {
		const action = id as DoneAction["id"];
		const target = done.actions.find((item) => item.id === action)?.repo;
		const repo = target ? pr.worktrees.find((item) => item.slug === target) : undefined;
		if (action === "finish") finishing = target ?? null;
		else if (action === "resolve" && repo) void resolve(repo);
		else if (action === "git") ongit(target);
		else if (action === "push") void act(() => containers.push(container.id), "Pushed to GitHub");
		else if (action === "prs" && openCount > 0) confirmPrs = true;
		else if (action === "prs") void act(() => containers.openPrs(container.id), "Pull requests opened");
		else if (action === "merge" || action === "merge-close") confirmMerge = action;
		else if (action === "view-prs") ongit();
		else if (action === "take-files") session.takeFiles(container.id);
		else if (action === "close") session.closeContainer(container.id, container.slug);
		else if (action === "queue") confirmQueue = true;
		else if (action === "dequeue") void act(() => containers.dequeueMerge(container.id), "Removed from the merge queue");
		else if (action === "queue-retry") void act(() => containers.retryMerge(container.id), "Back in the merge queue");
		else if (action === "queue-pause") void act(() => containers.pauseMergeQueue(), "Merge queue paused");
		else if (action === "queue-resume") void act(() => containers.resumeMergeQueue(), "Merge queue resumed");
	}

	async function queue(options: { method: "merge" | "squash" | "rebase"; closeAfter: boolean }) {
		failure = null;
		const skipped = await containers.enqueueMerge([container.id], options);
		confirmQueue = false;
		if (!skipped) failure = { text: containers.error ?? "It could not be queued.", code: containers.errorCode };
		else if (skipped.length) failure = { text: `Not queued: ${skipped[0]!.reason}`, code: null };
		else session.toast("Queued for merge");
	}

	/** "Start a new project…": the Create spec dialog, from this project, with the blocks it linked from the workspace. */
	function newProject() {
		const current = canvas;
		const linked = current ? current.topLevel.filter((block) => isContextual(block) && !!block.origin) : [];
		session.createSpec(linked, container.slug);
		if (session.specRequest) session.specRequest = { ...session.specRequest, linked: true };
	}

	// Viewers only watch; while the spec is being written there is nothing to press.
	const hasBar = $derived(failure !== null || (canEdit ? container.status !== "creating" : working));

	const openChat = () => session.layout.setRightOpen(true);

	/** The agent stopped because the provider refused the account's sign-in: it needs signing in, not a retry. */
	const signedOut = $derived(container.agentState === "error" && container.errorAuth);

	const LINK = "min-h-6 border-none bg-transparent p-0 text-small text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg disabled:opacity-55";
</script>

{#snippet bar()}
	<!-- `--spec-bar-inset`: the room the open chat panel takes on the right, so it never covers the next step. -->
	<div class="flex flex-col gap-[8px]" style="padding-right:var(--spec-bar-inset, 0px)" data-spec-actions>
		{#if failure}
			<Banner tone="red">
				{failure.text}
				{#if failure.code === "github_not_connected"}<a href="/account#github" class="underline hover:text-fg">Connect GitHub under Account</a>{/if}
				{#if failure.code === "agent_not_connected"}<a href="/account#agents" class="underline hover:text-fg">Connect an agent under Account</a>{/if}
			</Banner>
		{/if}
		{#if !canEdit}
			{#if working}
				<div class="flex items-center gap-[10px] rounded-panel bg-bg-subtle px-[14px] py-[12px] text-body text-fg" data-working-line={container.agentState}><Spinner /><span><b class="font-bold text-fg">Agent working:</b> {barText}</span></div>
			{/if}
		{:else if container.status === "draft"}
			<SpecActionBar state="draft" {worktreeCount} {busy} onstart={() => void act(() => containers.start(container.id))} ondiscard={() => session.deleteContainer(container.id, container.slug)} />
		{:else if working}
			<!-- Also a done project whose agent is at it again, and work it left running in the box: nothing is merged or closed while files change. -->
			<div data-working-bar={container.status} data-working-agent={container.agentState}>
				<SpecActionBar state="working" stepText={barText} {busy} onstop={() => void act(() => containers.stop(container.id), container.status === "done" ? "Stopped" : "Stopped, back to draft")} />
			</div>
		{:else if container.status === "ready" && container.agentState === "awaiting_input"}
			<SpecActionBar state="needs-input" {busy} onstop={() => void act(() => containers.stop(container.id), "Stopped, back to draft")} />
			<div class="flex justify-end px-[4px]"><button type="button" class={LINK} onclick={openChat}>Answer the agent</button></div>
		{:else if container.status === "ready"}
			<!-- The agent is not running although the work is not marked done: it failed, or stopped short of its plan. -->
			<div class="flex flex-wrap items-center gap-[10px] rounded-panel border border-danger bg-bg-subtle px-[14px] py-[12px] text-fg" data-spec-stopped>
				<span class="min-w-[160px] flex-1 break-words text-body text-fg">
					<b class="font-bold text-fg">{signedOut ? "The agent account needs signing in again" : container.agentState === "error" ? "The agent stopped with an error" : "The agent stopped"}</b>
					{#if container.error}: {container.error}{:else}, before every step was finished{/if}
				</span>
				<Button variant="secondary" size="sm" disabled={busy} onclick={() => void act(() => containers.stop(container.id), "Back to draft")}>Back to draft</Button>
				<Button variant="secondary" size="sm" disabled={busy} onclick={() => void act(() => containers.markDone(container.id))}>Mark done</Button>
				<!-- Resuming with credentials the provider refused fails the same way: sign in first, then resume. -->
				{#if signedOut}<span data-spec-sign-in><Button variant="primary" size="sm" href="/account#agents">Sign in again</Button></span>{/if}
				<Button variant={signedOut ? "secondary" : "primary"} size="sm" loading={containers.isBusy(container.id, "start")} disabled={busy} onclick={() => void act(() => containers.start(container.id))}>Resume</Button>
			</div>
		{:else if container.status === "done" && container.agentState === "awaiting_input"}
			<SpecActionBar state="needs-input" {busy} onstop={() => void act(() => containers.stop(container.id), "Stopped")} />
			<div class="flex justify-end px-[4px]"><button type="button" class={LINK} onclick={openChat}>Answer the agent</button></div>
		{:else if container.status === "done"}
			{#each conflicting as repo (repo.slug)}
				<ConflictCard
					title={`${repo.slug} #${repo.pr!.number} conflicts with ${baseName(repo.base)}`}
					files={conflictFiles[conflictKey(repo)] ?? []}
					loading={conflictFiles[conflictKey(repo)] == null}
					resolving={resolvingRepo === repo.slug}
					busy={gitBusy === "resolve"}
					expanded={cardExpanded(`conflict:${repo.slug}`)}
					ontoggle={cardToggle(`conflict:${repo.slug}`)}
					onresolve={() => void resolve(repo)}
				/>
			{/each}
			{#if openCount > 0}
				<OpenCriteriaCard
					open={openCount}
					total={container.criteria.total}
					items={container.criteria.open}
					drafts={prs.filter((item) => item.state === "open" && item.draft).length}
					{busy}
					continuing={containers.isBusy(container.id, "start")}
					accepting={containers.isBusy(container.id, "accept")}
					expanded={cardExpanded("criteria")}
					ontoggle={cardToggle("criteria")}
					oncontinue={() => void continueWork()}
					onaccept={() => void act(() => containers.acceptCriteria(container.id), "Accepted as it is, merging is open")}
				/>
			{/if}
			<div data-done-bar={done.kind}>
				<SpecActionBar state="done" doneHead={done.head} doneText={done.text} actions={done.actions} {busy} onaction={doneAction} onmore={(anchor) => (moreAnchor = moreAnchor ? null : anchor)} />
			</div>
			<div class="flex flex-wrap items-center gap-x-[14px] gap-y-[4px] px-[4px]">
				{#each prs as item (item.slug)}
					<a href={item.url} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-6 items-center gap-1 text-small text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg" data-pr-link={item.state}>{item.slug} #{item.number}, {item.state}<Icon name="external" size={14} /></a>
				{/each}
				<span class="flex-1"></span>
				<!-- Done is not the end of the workspace: another project starts from what this one linked. -->
				<button type="button" class={LINK} data-done-new-project onclick={newProject}>Start a new project…</button>
				{#if openCount === 0}<button type="button" class={LINK} disabled={busy} onclick={() => void continueWork()}>Continue working</button>{/if}
			</div>
		{/if}
	</div>
{/snippet}

<div class="flex h-full min-h-0 flex-col" data-spec-pane data-spec-state={container.status}>
	<PaperPane path={`~/${container.slug}/spec.md`} class="min-h-0 flex-1" footer={hasBar ? bar : undefined}>
		{#if container.status === "creating"}
			{#if container.agentState === "error"}
				<div class="mt-[10px] flex flex-col gap-[10px]" data-spec-error>
					<span class="text-h3 font-semibold text-fg">The project could not be set up</span>
					<p class="m-0 break-words text-body text-danger-text">{container.error ?? "The runner reported a failure."}</p>
					{#if canEdit}
						<div><Button variant="primary" size="sm" loading={containers.isBusy(container.id, "retry")} onclick={() => void act(() => containers.retry(container.id))}>Retry</Button></div>
					{/if}
				</div>
			{:else if container.agentState === "awaiting_input"}
				<SpecSkeleton title="The agent has a question" />
				<p class="m-0 text-body text-fg-muted">It needs an answer before it can {container.flow === "direct" ? "go on" : "write spec.md"}. Reply in the chat and it carries on.</p>
				<div><Button variant="primary" size="sm" onclick={openChat}>Answer the agent</Button></div>
			{:else if container.flow === "direct"}
				<SpecSkeleton title="Setting up the worktrees…" />
				<p class="m-0 text-body text-fg-muted">The agent starts working as soon as the project is ready. There is no spec; it works from the instructions.</p>
			{:else}
				<SpecSkeleton title={container.activity?.writingSpec ? "Writing spec.md…" : "Reading the repositories…"} line={live} steps={container.activity?.steps ?? []} />
			{/if}
		{:else}
			{#if showProgress}<div data-criteria={`${criteria.done}/${criteria.total}`}><CriteriaProgress done={criteria.done} total={criteria.total} {baselines} ticks={container.criteria.ticks} lastCheck={container.criteria.lastCheck} /></div>{/if}
			{#if showPlan}<div data-plan-card data-plan-source={file ? "file" : "plan"}>{#if file}<PlanCard meta={planMeta} label="Progress" steps={phased ? [] : (filePhases[0]?.steps ?? [])} phases={phased ? filePhases : []} />{:else}<PlanCard meta={planMeta} {steps} />{/if}</div>{/if}
			{#if container.status === "draft" && container.agentState === "error"}
				<Banner tone="red">The agent stopped before the spec was finished: {container.error ?? "unknown error"}. Write it by hand, or ask the agent again in the chat.</Banner>
			{:else if container.status === "draft" && container.agentState === "awaiting_input"}
				<Banner tone="amber">The agent has a question about the spec. Reply in the chat.</Banner>
			{/if}

			{#if container.flow === "direct" && criteria.total === 0}
				<!-- Started without a spec: what the agent works from is the instructions. -->
				<div class="flex flex-col gap-[4px]" data-spec-instructions>
					<span class="text-small font-medium text-fg-muted">Instructions (no spec)</span>
					<p class="m-0 whitespace-pre-wrap text-body text-fg">{container.instructions}</p>
				</div>
			{/if}

			{#if view && canvas?.sync === "synced"}
				<!-- Keyed: the document is opened again after the runner comes back, and the editor is bound to one document. -->
				{#key canvas.doc}
					<div class="max-w-[72ch] text-reading" data-spec-editor bind:this={specRoot}>
						<RichEditor
							label="Spec"
							fragment={view.specFragment}
							provider={canvas.provider}
							user={canvas.user}
							editable={!canvas.readOnly}
							files={noteFiles(canvas)}
							{references}
							dnd={noteDnd(canvas)}
							criteria={container.criteria.open}
							placeholder={canvas.readOnly ? "spec.md is empty." : container.flow === "direct" ? "No spec: the agent works from the instructions. Write one here if you want to steer it." : "Write the spec…"}
						/>
					</div>
				{/key}
				{@const comments = canvas.comments}
				{#if comments.specThreads.length || !canvas.readOnly}
					<!-- Comments on passages of the spec: select text, then Comment. Each thread quotes what it is about. -->
					<section class="mt-[22px] flex flex-col gap-[14px] border-t border-line pt-[14px]" data-spec-comments>
						<div class="flex items-center justify-between gap-[10px]">
							<span class="text-small font-medium text-fg-muted">Comments{comments.specThreads.length ? `, ${comments.specThreads.filter((t) => !t.resolved).length} open` : ""}</span>
							{#if !canvas.readOnly}
								<Button variant="ghost" size="sm" onclick={() => comments.quoteSelection(specRoot) || (comments.specQuote = "")}>Comment on the selected text</Button>
							{/if}
						</div>
						{#each comments.specThreads as thread (thread.id)}
							<CommentThread
								quote={thread.anchor.kind === "text" ? thread.anchor.quote : undefined}
								comments={thread.comments.filter((c) => !c.deleted).map((c) => ({ id: c.id, author: c.author?.name ?? "Someone who left", when: relativeTime(c.createdAt), body: c.body, edited: !!c.editedAt, removable: c.author?.id === canvas.host.user.id }))}
								resolved={thread.resolved}
								resolvedBy={thread.resolvedBy?.name}
								canWrite={!canvas.readOnly}
								draft={comments.drafts[thread.id] ?? ""}
								busy={comments.busy?.endsWith(thread.id) ?? false}
								ondraft={(text) => (comments.drafts = { ...comments.drafts, [thread.id]: text })}
								onreply={() => void comments.reply(thread.id)}
								onresolve={(resolved) => void comments.setResolved(thread.id, resolved)}
								ondelete={(id) => void comments.remove(id)}
							/>
						{/each}
						{#if comments.specQuote !== null && !canvas.readOnly}
							<CommentThread
								quote={comments.specQuote || undefined}
								comments={[]}
								canWrite
								draft={comments.drafts["new:spec"] ?? ""}
								busy={comments.busy === "start:new:spec"}
								ondraft={(text) => (comments.drafts = { ...comments.drafts, "new:spec": text })}
								onreply={() =>
									void comments.startThread({ kind: "text", doc: "spec", quote: comments.specQuote ?? "" }, "new:spec").then((ok) => {
										if (ok) comments.specQuote = null;
									})}
							/>
						{/if}
						{#if comments.error}<span class="text-small text-danger-text" role="alert">{comments.error}</span>{/if}
					</section>
				{/if}
			{:else if canvas?.sync === "unavailable"}
				<p class="m-0 text-body text-fg-muted">spec.md cannot be opened right now{session.runnerOnline ? "." : ": the runner is offline."}</p>
			{:else}
				<div class="flex flex-col gap-[10px]" aria-busy="true">
					{#each [62, 90, 74, 48] as width (width)}<Skeleton tone="paper" width="{width}%" />{/each}
				</div>
			{/if}
		{/if}

	</PaperPane>
</div>

{#if moreAnchor}
	<Menu anchor={moreAnchor} placement="top-end" width={228} label="More actions" onclose={() => (moreAnchor = null)}>
		<MenuItem onselect={() => void session.chatLogToCanvas(container.id)}>{container.chatLogBlockId ? "Show chat log on canvas" : "Add chat log to canvas"}</MenuItem>
		<MenuDivider />
		<MenuItem tone="danger" onselect={() => session.deleteContainer(container.id, container.slug)}>Delete project…</MenuItem>
	</Menu>
{/if}

{#if finishingRepo}
	<GitOperationDialog repo={finishingRepo.slug} operation={operationName(finishingRepo.operation)} files={finishingRepo.conflicted} busy={gitBusy} onresolve={() => void resolve(finishingRepo)} onabort={() => void abort(finishingRepo)} onclose={() => (finishing = null)} />
{/if}

{#if confirmQueue}
	<QueueMergeDialog
		titles={[container.title]}
		waitForChecks={!!session.workspace?.mergeQueueWaitForChecks}
		busy={containers.isBusy(container.id, "queue")}
		onconfirm={(options) => void queue(options)}
		oncancel={() => (confirmQueue = false)}
		onsettings={() => {
			confirmQueue = false;
			void openSettings("general");
		}}
	/>
{/if}

{#if confirmPrs}
	<ConfirmDialog
		title="Open draft pull requests?"
		body={`${criteriaSentence(container.criteria, container.criteria.open)}. Pull requests open as drafts, with these criteria listed first; Yard marks them ready for review once the criteria are ticked or accepted.`}
		confirmLabel="Open draft PRs"
		onconfirm={() => {
			confirmPrs = false;
			void act(() => containers.openPrs(container.id, { allowOpenCriteria: true }), "Draft pull requests opened");
		}}
		oncancel={() => (confirmPrs = false)}
	/>
{/if}

{#if confirmMerge}
	{@const count = prs.filter((item) => item.state === "open").length}
	{@const andClose = confirmMerge === "merge-close"}
	<ConfirmDialog
		title={andClose ? `Merge ${count} pull request(s) and close the project?` : `Merge ${count} pull request(s)?`}
		body={`Squashes ${container.repos.find((repo) => repo.pr?.state === "open")?.branch ?? "the project's branch"} into its base branch on GitHub, as you.${andClose ? "\nThen the project is closed: it is archived and can be reopened from Closed in the sidebar." : ""}`}
		confirmLabel={andClose ? "Merge & close" : "Merge PRs"}
		onconfirm={() => {
			confirmMerge = null;
			void act(() => containers.merge(container.id), andClose ? undefined : "Merged").then(async (merged) => {
				if (!merged || !andClose) return;
				const { slug, title } = container;
				if (await act(() => containers.close(container.id))) session.containerClosed(slug, `Merged and closed "${title}". Reopen it from Closed in the sidebar.`);
			});
		}}
		oncancel={() => (confirmMerge = null)}
	/>
{/if}

<style>
	/* The spec reads at 18px with a measure of about 72ch. */
	:global([data-spec-editor] .paper-doc) {
		font-size: var(--text-reading);
		line-height: var(--text-reading--line-height);
	}
	/* The design's spec leaves 5px more under a paragraph than under a heading or a criterion. */
	:global([data-spec-editor] .paper-doc > p) {
		margin-bottom: 5px;
	}
</style>
