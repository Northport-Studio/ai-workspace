/**
 * What moves a project on: every action of the next-step bar and what they need (conflict files, confirmations, the
 * sign-in of a signed-out account). What `ProjectNextStep` draws. Created while that component starts, so its effects
 * run for as long as it is there.
 */
import { untrack } from "svelte";
import { progressFinished } from "@yard/shared";
import { contextual } from "@yard/shared/canvas";
import { criteriaRanked, criteriaSentence, type QueueMergeOptions } from "@yard/shared/ui";
import { baseName, operationName } from "#lib/container/git-ladder.ts";
import { compareUrl } from "#lib/container/done-bar.ts";
import { planCurrent, planLine, projectPlan } from "#lib/container/progress.ts";
import { abortOperation, conflictingFiles, fetchBase, startMerge, type Worktree } from "#lib/container/worktree-git.ts";
import { filesToResolve } from "#lib/code/resolve-files.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { openSettings } from "#lib/settings/tabs.ts";
import { activityLine, agentAtWork, backgroundCaption, doneBar, openCriteria, projectTestRuns, prStage, statusCriteria, testCaption, testsFailing, type ContainerDto, type DoneAction } from "#lib/state/containers.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { ContainerView } from "#lib/container/view.svelte.ts";
import { openAccount } from "#lib/account/tabs.ts";
import type { PrototypePageState } from "#lib/prototypes/prototype-page.svelte.ts";
import { freshSuggestion, nextStep, REFINE, signInTarget, SUGGESTED, type NextStepView } from "./next-step.ts";
import { detailText } from "./setup-failure.ts";
import { copyText } from "#lib/format/nav.ts";

type WorktreeRepo = ContainerDto["repos"][number];

export interface NextStepDeps {
	session: () => WorkspaceSession;
	view: () => ContainerView | null;
	container: () => ContainerDto;
	ongit: (repo?: string) => void;
	onanswer: () => void;
	/** "Review criteria": Plan, narrowed to what holds the merge. */
	oncriteria: () => void;
	/** The prototype the Screens tab shows (the first one unless another is picked), or null: its open comments are offered as Refine. */
	prototype?: () => PrototypePageState | null;
}

export class NextStepSystem {
	failure = $state.raw<{ text: string; code: string | null } | null>(null);
	/** The merge waiting for its confirm: merging alone, or merging and then closing the project. */
	confirmMerge = $state<"merge" | "merge-close" | null>(null);
	confirmPrs = $state(false);
	confirmQueue = $state(false);
	conflictFiles = $state.raw<Record<string, string[] | null>>({});
	openedCards = $state<Record<string, boolean>>({});
	/** The failed setup's Details are open, and Copy just worked. */
	setupDetailOpen = $state(true);
	setupDetailCopied = $state(false);
	finishing = $state<string | null>(null);
	gitBusy = $state<"resolve" | "manual" | "abort" | null>(null);
	now = $state(Date.now());
	/** The person's accounts that were signed out when the bar first said so: one of them signed in again is what fixes it. */
	refused = $state<{ id: string; provider: string }[] | null>(null);

	constructor(private readonly deps: NextStepDeps) {
		// "12 min" moves on while the bar stays open: no server event says a minute has passed.
		$effect(() => {
			if (!this.inBackground && !this.testing) return;
			this.now = Date.now();
			const timer = setInterval(() => (this.now = Date.now()), this.testing ? 10_000 : 60_000);
			return () => clearInterval(timer);
		});
		$effect(() => {
			for (const repo of this.conflicting) {
				const key = this.conflictKey(repo);
				if (untrack(() => key in this.conflictFiles)) continue;
				this.conflictFiles = { ...untrack(() => this.conflictFiles), [key]: null };
				void conflictingFiles(untrack(() => this.#worktreeOf(repo)))
					.then((files) => (this.conflictFiles = { ...this.conflictFiles, [key]: files }))
					.catch(() => (this.conflictFiles = { ...this.conflictFiles, [key]: [] }));
			}
		});
		$effect(() => {
			const accounts = this.signIn?.accounts;
			if (!this.signedOut) this.refused = null;
			else if (this.refused === null && accounts?.loaded) this.refused = accounts.accounts.filter((a) => a.status === "expired" && a.auth === "login").map((a) => ({ id: a.id, provider: a.provider }));
		});
	}

	get session(): WorkspaceSession {
		return this.deps.session();
	}
	get container(): ContainerDto {
		return this.deps.container();
	}
	get containers() {
		return this.session.containerState!;
	}
	get canEdit(): boolean {
		return this.session.canEdit;
	}
	get busy(): boolean {
		// A merge from the bar counts until it is over, the close after "Merge and finish" included.
		return !!this.containers.isBusy(this.container.id) || !!this.containers.mergingOf(this.container.id);
	}

	async act(run: () => Promise<boolean>, done?: string): Promise<boolean> {
		this.failure = null;
		const ok = await run();
		if (ok) {
			if (done) this.session.toast(done);
		} else if (this.containers.errorCode !== "outputs_cancelled") this.failure = { text: this.containers.error ?? "That did not work.", code: this.containers.errorCode };
		// Asked what happens to its unmerged monitors, the person chose neither: nothing failed, so nothing is said.
		return ok;
	}

	// ── What the agent is at ──────────────────────────────────────────
	// A done project with an agent at work again counts as working: done is only what it falls back to. So does a draft
	// whose agent runs a chat turn (after a Stop, say). Work the agent left running in the box counts too.
	readonly working = $derived(this.container.status !== "creating" && agentAtWork(this.container));
	readonly inBackground = $derived(this.working && this.container.agentState === "background");
	readonly #live = $derived(activityLine(this.container));
	readonly #plan = $derived.by(() => {
		const found = projectPlan(this.container);
		return found && (found.source === "file" || this.container.status === "ready") ? found : null;
	});
	readonly testing = $derived(this.working && projectTestRuns(this.container).some((run) => run.state === "running"));
	readonly #stepText = $derived.by(() => {
		const plan = this.#plan;
		const doing = plan ? (this.#live ?? planCurrent(plan)) : this.#live;
		return plan ? `${planLine(plan)}${doing ? `: ${doing}` : ""}` : (this.#live ?? (this.container.status !== "ready" ? "Working on your message" : "Reading the spec"));
	});
	readonly #barText = $derived((this.working ? testCaption(this.container, this.now) : null) ?? (this.inBackground ? backgroundCaption(this.container, this.now) : null) ?? this.#stepText);

	// ── Done ────────────────────────────────────────────────────────────
	readonly pr = $derived(prStage(this.container));
	readonly prs = $derived(this.pr.worktrees.flatMap((repo) => (repo.pr ? [{ slug: repo.slug, ...repo.pr }] : [])));
	readonly openCount = $derived(openCriteria(this.container));
	readonly ranked = $derived(criteriaRanked(this.container.criteria));
	readonly done = $derived.by(() => {
		const plan = projectPlan(this.container);
		return doneBar(this.container, statusCriteria(this.container), plan ? Math.max(0, plan.total - plan.done) : 0);
	});
	readonly criteriaWords = $derived(criteriaSentence(this.container.criteria, this.container.criteria.open));
	continueWork = () => this.act(() => this.containers.start(this.container.id, this.openCount > 0 ? { focus: "open-criteria" } : {}));

	// ── Conflicts and half-done merges ──────────────────────────────────
	#worktreeOf(repo: WorktreeRepo): Worktree {
		return { workspaceId: this.container.workspaceId, container: this.container.slug, repo: repo.slug };
	}
	readonly conflicting = $derived(this.container.status === "done" ? this.pr.worktrees.filter((repo) => repo.pr?.state === "open" && repo.pr.mergeable === "conflicting" && !repo.operation) : []);
	conflictKey = (repo: WorktreeRepo) => `${repo.slug}@${repo.pr?.number ?? ""}:${repo.aheadBase}/${repo.behindBase}/${repo.commits}/${repo.pushed ? 1 : 0}`;
	readonly resolvingRepo = $derived(this.containers.resolving[this.container.id] ?? null);
	/** More than one card above the bar: they start collapsed. A lone card is always open. */
	readonly stacked = $derived(this.conflicting.length + (this.openCount > 0 ? 1 : 0) > 1);
	/** Copies a failed setup's detail; "Copied" shows for two seconds. */
	async copySetupDetail(): Promise<void> {
		const detail = this.container.errorDetail;
		if (!detail) return;
		if (!(await copyText(detailText(detail)))) {
			this.failure = { text: "The browser did not allow copying. Open Details and select the text instead.", code: null };
			return;
		}
		this.setupDetailCopied = true;
		setTimeout(() => (this.setupDetailCopied = false), 2000);
	}
	cardExpanded = (key: string) => !this.stacked || !!this.openedCards[key];
	cardToggle = (key: string) => (this.stacked ? (expanded: boolean) => (this.openedCards = { ...this.openedCards, [key]: expanded }) : undefined);
	readonly finishingRepo = $derived(this.finishing ? (this.pr.worktrees.find((repo) => repo.slug === this.finishing && repo.operation) ?? null) : null);
	operationName = operationName;
	baseName = baseName;

	/** "Resolve with the agent": the base is fetched first, so the agent merges what is on GitHub now. */
	async resolve(repo: WorktreeRepo): Promise<void> {
		if (this.gitBusy) return;
		this.gitBusy = "resolve";
		this.failure = null;
		// The chat shown now is where the agent is asked, even if another tab is opened while the base is fetched.
		const chatId = this.session.chatToAsk(this.container.id);
		const inProgress = !!repo.operation;
		try {
			const fetch = async () => {
				try {
					await fetchBase(this.#worktreeOf(repo));
					return true;
				} catch (err) {
					const code = (err as { code?: string }).code ?? null;
					// A dropped connection says "Failed to fetch", which reads like git's own words: say what happened.
					const why = code === "network" ? "the connection to Yard dropped (the fetch may have taken too long). Try again." : ((err as Error).message ?? "the request failed");
					this.failure = { text: `Could not fetch ${baseName(repo.base)}: ${why}`, code };
					return false;
				}
			};
			// The files are read again after the fetch: it may have moved the base.
			const conflicts = async () => {
				const found = await conflictingFiles(this.#worktreeOf(repo)).catch(() => this.conflictFiles[this.conflictKey(repo)] ?? []);
				this.conflictFiles = { ...this.conflictFiles, [this.conflictKey(repo)]: found };
				return found;
			};
			const files = await filesToResolve({ inProgress, conflicted: repo.conflicted, fetch, conflicts });
			if (!files) return;
			if (await this.session.resolveWithAgent(this.container.id, repo, files, inProgress, { workspaceId: this.container.workspaceId, container: this.container.slug }, chatId)) this.finishing = null;
		} catch (err) {
			this.failure = { text: `Could not start the agent: ${(err as Error).message ?? "the request failed"}`, code: (err as { code?: string }).code ?? null };
		} finally {
			this.gitBusy = null;
		}
	}

	/**
	 * "Resolve manually": the base is fetched and merged in with its conflicts left in the files, and the Changes tab
	 * opens on the worktree, where they are resolved by hand.
	 */
	async resolveByHand(repo: WorktreeRepo): Promise<void> {
		if (this.gitBusy) return;
		this.gitBusy = "manual";
		this.failure = null;
		try {
			const tree = this.#worktreeOf(repo);
			await fetchBase(tree);
			const result = await startMerge(tree);
			if (result.result !== "conflict") this.session.toast(result.result === "merged" ? `Merged ${baseName(repo.base)} into ${repo.slug} without conflicts. Push the branch to update the pull request.` : `${repo.slug} is already up to date with ${baseName(repo.base)}`);
			await this.containers.refresh(this.container.id);
			this.deps.ongit(repo.slug);
		} catch (err) {
			this.failure = { text: `Could not merge ${baseName(repo.base)} into ${repo.slug}: ${(err as Error).message ?? "the request failed"}`, code: (err as { code?: string }).code ?? null };
		} finally {
			this.gitBusy = null;
		}
	}

	/** "Resolve manually" for a merge already half done: its conflicts are in the files, the Changes tab has the editor. */
	openManual(repo: WorktreeRepo): void {
		this.finishing = null;
		this.deps.ongit(repo.slug);
	}

	async abort(repo: WorktreeRepo): Promise<void> {
		if (this.gitBusy) return;
		this.gitBusy = "abort";
		this.failure = null;
		try {
			const { aborted } = await abortOperation(this.#worktreeOf(repo));
			this.session.toast(`Aborted the ${operationName(aborted)} in ${repo.slug}`);
			this.finishing = null;
			await this.containers.refresh(this.container.id);
		} catch (err) {
			const code = (err as { code?: string }).code ?? null;
			if (code === "nothing_to_abort") {
				// What the page showed was old: the merge was finished meanwhile. Read again, so the banner goes.
				this.session.toast(`No ${operationName(repo.operation)} is in progress in ${repo.slug} any more`);
				this.finishing = null;
				await this.containers.refresh(this.container.id);
			} else this.failure = { text: `Could not abort: ${(err as Error).message ?? "the request failed"}`, code };
		} finally {
			this.gitBusy = null;
		}
	}

	#doneAction(action: DoneAction["id"]): void {
		const { container, containers, session, done } = this;
		const target = done.actions.find((item) => item.id === action)?.repo;
		const repo = target ? this.pr.worktrees.find((item) => item.slug === target) : undefined;
		if (action.startsWith("compare:")) {
			const from = this.pr.worktrees.find((item) => item.slug === action.slice("compare:".length));
			if (from) window.open(compareUrl(from), "_blank", "noopener,noreferrer");
		} else if (action === "continue") void this.continueWork();
		else if (action === "criteria") this.deps.oncriteria();
		else if (action === "accept") void this.act(() => containers.acceptCriteria(container.id), "Accepted as it is, merging is open");
		else if (action === "finish") this.finishing = target ?? null;
		else if (action === "resolve" && repo) void this.resolve(repo);
		else if (action === "resolve-manual") {
			// An option of "Resolve conflicts": its worktree is the one of that action.
			const of = done.actions.find((item) => item.id === "resolve")?.repo;
			const tree = of ? this.pr.worktrees.find((item) => item.slug === of) : undefined;
			if (tree) void this.resolveByHand(tree);
		}
		else if (action === "git") this.deps.ongit(target);
		else if (action === "push") void this.act(() => containers.push(container.id), "Pushed to GitHub");
		else if (action === "prs" && this.openCount > 0) this.confirmPrs = true;
		else if (action === "prs") void this.act(() => containers.openPrs(container.id), "Pull requests opened");
		else if (action === "merge" || action === "merge-close") this.confirmMerge = action;
		else if (action === "view-prs") this.deps.ongit();
		else if (action === "take-files") session.takeFiles(container.id);
		else if (action === "close") session.closeContainer(container.id, container.slug);
		else if (action === "queue") this.confirmQueue = true;
		else if (action === "ready") void this.act(() => containers.setReadyToMerge(container.id, true), "Ready to merge: it waits with the others to be queued");
		else if (action === "unready") void this.act(() => containers.setReadyToMerge(container.id, false), "Back in Ready to review");
		else if (action === "dequeue") void this.act(() => containers.dequeueMerge(container.id), "Removed from the merge queue");
		else if (action === "queue-retry") void this.act(() => containers.retryMerge(container.id), "Back in the merge queue");
		else if (action === "queue-pause") void this.act(() => containers.pauseMergeQueue(), "Merge queue paused");
		else if (action === "queue-resume") void this.act(() => containers.resumeMergeQueue(), "Merge queue resumed");
	}

	/** A button of the bar was pressed. */
	action(id: string): void {
		const { container, containers, session } = this;
		switch (id) {
			case "start":
				return void this.act(() => containers.start(container.id));
			case "stop":
				return void this.act(() => containers.stop(container.id), container.status === "ready" ? "Stopped, back to draft" : "Stopped");
			case "discard":
				return session.deleteContainer(container.id, container.slug);
			case "answer":
				return this.deps.onanswer();
			case "retry-setup":
				return void this.act(() => containers.retry(container.id), "Setting it up again");
			case "back":
				return void this.act(() => containers.stop(container.id), "Back to draft");
			case "mark-done":
				return void this.act(() => containers.markDone(container.id));
			case "sign-in":
				return this.signInAgain();
			case SUGGESTED:
				return void this.askSuggested();
			case REFINE:
				return this.deps.prototype?.()?.refineNow();
			default:
				return this.#doneAction(id as DoneAction["id"]);
		}
	}

	/** The agent's suggested step was pressed: its words go to the agent, in this person's chat of the project. */
	async askSuggested(): Promise<void> {
		const step = this.container.progress?.nextStep?.trim();
		if (!step) return;
		this.failure = null;
		if (!(await this.session.askProject(this.container.slug, step))) this.failure = { text: "The agent could not be asked. Open the chat and ask it there.", code: null };
	}

	async queue(options: QueueMergeOptions): Promise<void> {
		this.failure = null;
		const skipped = await this.containers.enqueueMerge([this.container.id], options);
		this.confirmQueue = false;
		if (!skipped) this.failure = { text: this.containers.error ?? "It could not be queued.", code: this.containers.errorCode };
		else if (skipped.length) this.failure = { text: `Not queued: ${skipped[0]!.reason}`, code: null };
		else this.session.toast("Queued for merge");
	}

	confirmedMerge(): void {
		const andClose = this.confirmMerge === "merge-close";
		this.confirmMerge = null;
		const { containers, session } = this;
		const container = this.container;
		const { slug, title } = container;
		// Read before the close: once closed, the project is no longer in the list it is the next one after.
		let next: string | null = null;
		void this.act(() => containers.mergeAndFinish(container.id, { close: andClose, beforeClose: () => (next = session.nextAfterClose(container.id)) }), andClose ? undefined : "Merged").then((done) => {
			if (done && andClose) session.containerClosed(slug, `Merged and finished "${title}". It is under Done on the Projects page, to read or reopen.`, next);
		});
	}

	queueSettings(): void {
		this.confirmQueue = false;
		void openSettings("general");
	}

	/** "Start a new project…": Home's composer, with the blocks this project linked from the workspace. */
	newProject(): void {
		const canvas = this.deps.view()?.canvas ?? null;
		const linked = canvas ? canvas.topLevel.filter((block) => contextual(block) && !!block.origin) : [];
		this.session.createSpec(linked, this.container.slug);
	}

	// ── Signing in ──────────────────────────────────────────────────────
	readonly signedOut = $derived(this.container.agentState === "error" && this.container.errorAuth);
	readonly signIn = $derived(this.session.agentSignIn);
	readonly signedInAgain = $derived(this.signedOut && !!this.refused?.length && !!this.signIn?.accounts.accounts.some((a) => a.status === "active" && this.refused!.some((r) => r.id === a.id)));
	/** "Sign in again": the sign-in dialog on this page when there is one, else Account → Agents over this page. Never another page. */
	signInAgain(): void {
		const signIn = this.signIn;
		const target = signInTarget({ canSignInHere: !!signIn, refused: this.refused, accounts: signIn?.accounts.accounts ?? [], provider: this.container.agent?.provider ?? null });
		if (target.kind === "dialog" && signIn) signIn.signIn(target.provider, target.accountId);
		else void openAccount("agents");
	}
	readonly finished = $derived(this.container.status === "ready" && !this.container.error && progressFinished(this.container.progress));

	/** While the project is set up: a repository of it whose clone still runs, which setup waits on. */
	readonly #waitingOn = $derived.by(() => {
		const container = this.container;
		if (container.status !== "creating" || container.agentState === "error") return null;
		const workspaceId = this.session.workspace?.id;
		if (!workspaceId) return null;
		const mounted = sourcesOf(workspaceId).repos;
		const cloning = container.repos.map((r) => mounted.find((m) => m.repo.id === r.repoId)).find((m) => m && m.status === "cloning");
		return cloning?.repo.fullName ?? null;
	});

	/** The prototype's open comments while they can be sent: not while a round is in the making, nor read only. */
	readonly #refine = $derived.by(() => {
		const proto = this.deps.prototype?.();
		if (!proto || !proto.canEdit || proto.making) return null;
		const count = proto.refineCount;
		return count > 0 ? { count, loading: proto.refining } : null;
	});

	// ── What the bar says ───────────────────────────────────────────────
	readonly bar = $derived.by((): NextStepView => {
		const container = this.container;
		return nextStep({
			container,
			canEdit: this.canEdit,
			working: this.working,
			barText: this.#barText,
			failing: this.working && testsFailing(container),
			finished: this.finished,
			signedOut: this.signedOut,
			signedInAgain: this.signedInAgain,
			starting: !!this.containers.isBusy(container.id, "start"),
			done: this.done,
			waitingOn: this.#waitingOn,
			resolving: this.gitBusy === "resolve" || !!this.resolvingRepo,
			suggested: freshSuggestion(container.progress?.nextStep, container.progress?.updated, this.#lastSentAt),
			refine: this.#refine,
		});
	});
	/**
	 * When a message last went to this project's agent, in the project's chats whose messages are loaded. A message after
	 * the progress file was saved means the agent's suggested step is stale (see `freshSuggestion`).
	 */
	readonly #lastSentAt = $derived.by((): string | null => {
		const chats = this.session.chats;
		let last: string | null = null;
		for (const summary of chats.tabs(this.container.id).chats) {
			const messages = chats.peek(summary.id)?.messages ?? [];
			for (let i = messages.length - 1; i >= 0; i--) {
				const message = messages[i]!;
				if (message.role !== "user") continue;
				if (!last || Date.parse(message.createdAt) > Date.parse(last)) last = message.createdAt;
				break;
			}
		}
		return last;
	});
	readonly showFooter = $derived(this.bar.state === "done");
}
