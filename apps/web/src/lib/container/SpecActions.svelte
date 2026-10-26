<script lang="ts">
	/*
	 * The footer of a project's Spec section: everything that moves the project on, in every state. Start work and
	 * Discard while the spec is reviewed; Stop while the agent works or waits for an answer; Resume, Mark done and Back
	 * to draft when it stopped; and once the work is done the next step of the road (`doneBar`): commit, push, open and
	 * merge pull requests, finish. A conflict or open criteria show as a card above the step they hold back. There is
	 * no other action bar on the page.
	 */
	import { untrack } from "svelte";
	import { progressFinished } from "@yard/shared";
	import { contextual } from "@yard/shared/canvas";
	import { Banner, Button, Icon, ConfirmDialog, criteriaRanked, criteriaSentence, ConflictCard, GitOperationDialog, Menu, MenuDivider, MenuItem, OpenCriteriaCard, QueueMergeDialog, SpecActionBar, Spinner } from "@yard/shared/ui";
	import { planCurrent, planLine, projectPlan } from "./progress.ts";
	import { activityLine, agentAtWork, backgroundCaption, doneBar, openCriteria, projectTestRuns, prStage, statusCriteria, testCaption, testsFailing, type ContainerDto, type DoneAction } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { ContainerView } from "./view.svelte.ts";
	import { baseName, operationName } from "./git-ladder.ts";
	import { startSentence } from "./project-page.ts";
	import { abortOperation, conflictingFiles, fetchBase, type Worktree } from "./worktree-git.ts";
	import { filesToResolve } from "#lib/code/resolve-files.ts";
	import { openSettings } from "#lib/settings/tabs.ts";

	interface Props {
		session: WorkspaceSession;
		/** Null until the project's document may be opened (the runner is still setting the project up). */
		view: ContainerView | null;
		container: ContainerDto;
		/** "View merged PRs", "Review changes": the page shows its Git view, on the worktree `repo` when one is meant. */
		ongit: (repo?: string) => void;
		/**
		 * The foot of the spec's own page instead of a section's footer: while the spec waits for its review, the sentence
		 * about what starting does, "Discard" and the one primary "Start work", as a bar under the page.
		 */
		foot?: boolean;
	}

	let { session, view, container, ongit, foot = false }: Props = $props();

	const containers = $derived(session.containerState!);
	const canvas = $derived(view?.canvas ?? null);
	const canEdit = $derived(session.canEdit);
	const busy = $derived(containers.isBusy(container.id));
	const worktreeCount = $derived(container.repos.filter((repo) => repo.mode === "worktree").length);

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
		} else if (containers.errorCode !== "outputs_cancelled") failure = { text: containers.error ?? "That did not work.", code: containers.errorCode };
		// Asked what happens to its unmerged monitors, the person chose neither: nothing failed, so nothing is said.
		return ok;
	}


	// ── What the agent is at ──────────────────────────────────────────
	// A done project with an agent at work again counts as working: done is only what it falls back to. So does a draft
	// whose agent runs a chat turn (after a Stop, say): draft is what it falls back to.
	// Work the agent left running in the box counts too: its turn waits on it, it has not stopped.
	const working = $derived(container.status !== "creating" && agentAtWork(container));
	const inBackground = $derived(working && container.agentState === "background");
	/** What the agent is doing right now, when it says. */
	const live = $derived(activityLine(container));
	// The project's plan (`projectPlan`: its progress file, else the CLI's to-do list), counted as everywhere else: how many steps are done and how many are in progress, not one "current" step.
	// A chat turn of a done project or a draft only counts against its progress file: a to-do list there is that one message's.
	const found = $derived(projectPlan(container));
	const plan = $derived(found && (found.source === "file" || container.status === "ready") ? found : null);
	const doing = $derived(plan ? (live ?? planCurrent(plan)) : live);
	const stepText = $derived(plan ? `${planLine(plan)}${doing ? `: ${doing}` : ""}` : (live ?? (container.status !== "ready" ? "Working on your message" : "Reading the spec")));
	/** A test run is going: its line counts time, and says when it has gone quiet. */
	const testing = $derived(working && projectTestRuns(container).some((run) => run.state === "running"));
	// "12 min" moves on while the pane stays open: no server event says a minute has passed.
	let now = $state(Date.now());
	$effect(() => {
		if (!inBackground && !testing) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), testing ? 10_000 : 60_000);
		return () => clearInterval(timer);
	});
	/** What the working bar says: the work left running in the box while only that runs, else the step the agent is on. */
	// A test run that is going says how far it is, during the agent's own turn too.
	const testText = $derived(working ? testCaption(container, now) : null);
	const failing = $derived(working && testsFailing(container));
	const barText = $derived(testText ?? (inBackground ? backgroundCaption(container, now) : null) ?? stepText);

	// ── Done ────────────────────────────────────────────────────────────
	const pr = $derived(prStage(container));
	const prs = $derived(pr.worktrees.flatMap((repo) => (repo.pr ? [{ slug: repo.slug, ...repo.pr }] : [])));
	/** Spec criteria the done project still has open that nobody accepted: until they are worked on or accepted, merging waits. */
	const openCount = $derived(openCriteria(container));
	/** The spec ranks its criteria: only its open must-haves hold the merge, and only they are listed here. */
	const ranked = $derived(criteriaRanked(container.criteria));
	/** What the bar says and offers once the work is done: the next step, whatever state git is in. */
	/** Plan steps not done: finishing them is the primary action before merging. */
	const unfinishedSteps = $derived.by(() => {
		const plan = projectPlan(container);
		return plan ? Math.max(0, plan.total - plan.done) : 0;
	});
	const done = $derived(doneBar(container, statusCriteria(container), unfinishedSteps));
	/** "Continue working": on the open criteria, when there are any. */
	const continueWork = () => act(() => containers.start(container.id, openCount > 0 ? { focus: "open-criteria" } : {}));
	/** The button the "More" menu of the done bar hangs from, while it is open. */
	let moreAnchor = $state<HTMLElement | null>(null);

	// ── Conflicts and half-done merges ──────────────────────────────────
	type WorktreeRepo = ContainerDto["repos"][number];
	const worktreeOf = (repo: WorktreeRepo): Worktree => ({ workspaceId: container.workspaceId, container: container.slug, repo: repo.slug });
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
			void conflictingFiles(untrack(() => worktreeOf(repo)))
				.then((files) => (conflictFiles = { ...conflictFiles, [key]: files }))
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
					await fetchBase(worktreeOf(repo));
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
				const found = await conflictingFiles(worktreeOf(repo)).catch(() => conflictFiles[conflictKey(repo)] ?? []);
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
			const { aborted } = await abortOperation(worktreeOf(repo));
			session.toast(`Aborted the ${operationName(aborted)} in ${repo.slug}`);
			finishing = null;
			await containers.refresh(container.id);
		} catch (err) {
			const code = (err as { code?: string }).code ?? null;
			if (code === "nothing_to_abort") {
				// What the page showed was old: the merge was finished meanwhile. Read again, so the banner goes.
				session.toast(`No ${operationName(repo.operation)} is in progress in ${repo.slug} any more`);
				finishing = null;
				await containers.refresh(container.id);
			} else failure = { text: `Could not abort: ${(err as Error).message ?? "the request failed"}`, code };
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
		if (action === "continue") void continueWork();
		else if (action === "finish") finishing = target ?? null;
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
		const linked = current ? current.topLevel.filter((block) => contextual(block) && !!block.origin) : [];
		session.createSpec(linked, container.slug);
		if (session.specRequest) session.specRequest = { ...session.specRequest, linked: true };
	}

	/** Whether there is anything to say or press: viewers only watch, and while the spec is being written there is nothing yet. */
	const shown = $derived(failure !== null || (canEdit ? container.status !== "creating" : working));

	const openChat = () => session.layout.setRightOpen(true);

	/**
	 * Stopped, but its progress file says every step is done (the turn ended with a to-do of its CLI still open, say):
	 * nothing is left to resume, so Mark done is the step offered.
	 */
	const finished = $derived(container.status === "ready" && !container.error && progressFinished(container.progress));

	/** The agent stopped because the provider refused the account's sign-in: it needs signing in, not a retry. */
	const signedOut = $derived(container.agentState === "error" && container.errorAuth);
	/** The chat sidebar's sign-in, when it is on the page: "Sign in again" opens its dialog here rather than Account. */
	const signIn = $derived(session.agentSignIn);
	/** The person's accounts that were signed out when the bar first said so: one of them signed in again is what fixes it. */
	let refused = $state<{ id: string; provider: string }[] | null>(null);
	$effect(() => {
		const accounts = signIn?.accounts;
		if (!signedOut) refused = null;
		else if (refused === null && accounts?.loaded) refused = accounts.accounts.filter((a) => a.status === "expired" && a.auth === "login").map((a) => ({ id: a.id, provider: a.provider }));
	});
	const signedInAgain = $derived(signedOut && !!refused?.length && !!signIn?.accounts.accounts.some((a) => a.status === "active" && refused!.some((r) => r.id === a.id)));
	/** Resume stays second to signing in until that is done. */
	const quiet = $derived(signedOut && !signedInAgain);


	const LINK = "min-h-6 border-none bg-transparent p-0 text-small text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg disabled:opacity-55 max-sm:min-h-11";
</script>

{#if shown}
	<!-- One column: what holds the next step back (a failure, a conflict, open criteria), then the step itself. -->
	<div class="flex min-w-0 flex-col" data-spec-actions data-spec-footer={container.status}>
		{#if failure}
			<div class={foot ? "border-t border-line px-6 pt-3 max-sm:px-4" : "px-4 pt-3"}>
				<Banner tone="red">
					{failure.text}
					{#if failure.code === "github_not_connected"}<a href="/account#github" class="underline hover:text-fg">Connect GitHub under Account</a>{/if}
					{#if failure.code === "agent_not_connected"}<a href="/account#agents" class="underline hover:text-fg">Connect an agent under Account</a>{/if}
				</Banner>
			</div>
		{/if}
		{#if !canEdit}
			{#if working}
				<div class="flex items-center gap-2.5 px-4 py-3 text-body text-fg" data-working-line={container.agentState}><Spinner /><span><b class="font-bold text-fg">Agent working:</b> <span class={failing ? "text-danger-text" : undefined}>{barText}</span></span></div>
			{/if}
		{:else if container.status === "draft" && !working && foot}
			<footer class={["flex flex-none flex-wrap items-center gap-x-3 gap-y-2 bg-bg-subtle px-6 py-3 max-sm:px-4", !failure && "border-t border-line"]} data-spec-foot>
				<p class="m-0 min-w-0 flex-1 basis-[240px] text-small text-fg-muted" data-spec-foot-text>{startSentence(container.repos)}</p>
				<Button variant="ghost" disabled={busy} onclick={() => session.deleteContainer(container.id, container.slug)}>Discard</Button>
				<span class="flex max-sm:flex-1 [&>*]:max-sm:w-full"><Button variant="primary" loading={containers.isBusy(container.id, "start")} disabled={busy} onclick={() => void act(() => containers.start(container.id))}>Start work</Button></span>
			</footer>
		{:else if container.status === "draft" && !working}
			<SpecActionBar flat state="draft" {worktreeCount} {busy} onstart={() => void act(() => containers.start(container.id))} ondiscard={() => session.deleteContainer(container.id, container.slug)} />
		{:else if working}
			<!-- Also a done project whose agent is at it again, and work it left running in the box: nothing is merged or closed while files change. -->
			<div class={foot && !failure ? "border-t border-line" : undefined} data-working-bar={container.status} data-working-agent={container.agentState}>
				<SpecActionBar flat state="working" stepText={barText} {failing} {busy} onstop={() => void act(() => containers.stop(container.id), container.status === "ready" ? "Stopped, back to draft" : "Stopped")} />
			</div>
		{:else if container.agentState === "awaiting_input" && (container.status === "ready" || container.status === "done")}
			<SpecActionBar flat state="needs-input" {busy} onstop={() => void act(() => containers.stop(container.id), container.status === "done" ? "Stopped" : "Stopped, back to draft")} />
			<div class="flex justify-end px-4 py-2"><button type="button" class={LINK} onclick={openChat}>Answer the agent</button></div>
		{:else if container.status === "ready"}
			<!-- The agent is not running although the work is not marked done: it failed, or stopped short of its plan. -->
			<div class="flex flex-wrap items-center gap-2.5 px-4 py-3 text-fg" data-spec-stopped>
				<span class="min-w-[160px] flex-1 break-words text-body text-fg">
					{#if finished}
						<b class="font-bold text-fg">Every step is done</b>, but the project was not marked done
					{:else if signedInAgain}
						<b class="font-bold text-fg" data-spec-signed-in>Signed in again</b>: Try again carries the work on.
					{:else}
						<b class="font-bold text-danger-text">{signedOut ? "The agent account needs signing in again" : container.agentState === "error" ? "The agent stopped with an error" : "The agent stopped"}</b>
						{#if container.error}: {container.error}{:else}, before every step was finished{/if}
					{/if}
				</span>
				<Button variant="secondary" size="sm" disabled={busy} onclick={() => void act(() => containers.stop(container.id), "Back to draft")}>Back to draft</Button>
				{#if finished}
					<Button variant="secondary" size="sm" loading={containers.isBusy(container.id, "start")} disabled={busy} onclick={() => void act(() => containers.start(container.id))}>Resume</Button>
					<span class="flex max-sm:w-full [&>*]:max-sm:w-full"><Button variant="primary" disabled={busy} onclick={() => void act(() => containers.markDone(container.id))}>Mark done</Button></span>
				{:else}
					<Button variant="secondary" size="sm" disabled={busy} onclick={() => void act(() => containers.markDone(container.id))}>Mark done</Button>
					<!-- Resuming with credentials the provider refused fails the same way: sign in first, then resume. -->
					{#if signedOut && !signedInAgain}
						<span class="max-sm:w-full [&>*]:max-sm:w-full" data-spec-sign-in>
							{#if signIn && refused?.[0]}<Button variant="primary" onclick={() => signIn.signIn(refused![0]!.provider, refused![0]!.id)}>Sign in again</Button>
							{:else}<Button variant="primary" href="/account#agents">Sign in again</Button>{/if}
						</span>
					{/if}
					<span class={["flex", !quiet && "max-sm:w-full [&>*]:max-sm:w-full"]}><Button variant={quiet ? "secondary" : "primary"} size={quiet ? "sm" : "md"} loading={containers.isBusy(container.id, "start")} disabled={busy} onclick={() => void act(() => containers.start(container.id))}>{signedInAgain ? "Try again" : "Resume"}</Button></span>
				{/if}
			</div>
		{:else if container.status === "done"}
			{#if conflicting.length > 0 || openCount > 0}
				<div class="flex flex-col gap-2 px-4 pt-3">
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
							total={ranked ? container.criteria.breakdown!.priorities.must.total : container.criteria.total}
							unit={ranked ? "must-haves" : "criteria"}
							items={ranked ? container.criteria.open.filter((item) => (item.priority ?? "must") === "must") : container.criteria.open}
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
				</div>
			{/if}
			<div data-done-bar={done.kind}>
				<SpecActionBar flat state="done" doneHead={done.head} doneText={done.text} actions={done.actions} {busy} onaction={doneAction} onmore={(anchor) => (moreAnchor = moreAnchor ? null : anchor)} />
			</div>
			<div class="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-line px-4 py-2">
				{#each prs as item (item.slug)}
					<a href={item.url} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-6 items-center gap-1 text-small text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg max-sm:min-h-11" data-pr-link={item.state}>{item.slug} #{item.number}, {item.state}<Icon name="external" size={14} /></a>
				{/each}
				<span class="flex-1"></span>
				<!-- Done is not the end of the workspace: another project starts from what this one linked. -->
				<button type="button" class={LINK} data-done-new-project onclick={newProject}>Start a new project…</button>
				{#if openCount === 0}<button type="button" class={LINK} disabled={busy} onclick={() => void continueWork()}>Continue working</button>{/if}
			</div>
		{/if}
	</div>
{/if}

{#if moreAnchor}
	<Menu anchor={moreAnchor} placement="top-end" width={228} label="More actions" onclose={() => (moreAnchor = null)}>
		<MenuItem onselect={() => void session.chatLogToCanvas(container.id)}>{container.chatLogBlockId ? "Show chat log in the workspace" : "Add chat log to the workspace"}</MenuItem>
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
		title={andClose ? `Merge ${count} pull request(s) and finish the project?` : `Merge ${count} pull request(s)?`}
		body={`Squashes ${container.repos.find((repo) => repo.pr?.state === "open")?.branch ?? "the project's branch"} into its base branch on GitHub, as you.${andClose ? "\nThen the project is finished: its worktrees and its box are removed, and it stays readable under Done on the Projects page, where it can be reopened." : ""}`}
		confirmLabel={andClose ? "Merge and finish" : "Merge PRs"}
		onconfirm={() => {
			confirmMerge = null;
			void act(() => containers.merge(container.id), andClose ? undefined : "Merged").then(async (merged) => {
				if (!merged || !andClose) return;
				const { slug, title } = container;
				const next = session.nextAfterClose(container.id);
				if (await act(() => containers.close(container.id))) session.containerClosed(slug, `Merged and finished "${title}". It is under Done on the Projects page, to read or reopen.`, next);
			});
		}}
		oncancel={() => (confirmMerge = null)}
	/>
{/if}
