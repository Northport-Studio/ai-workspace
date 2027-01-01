import { RequestError } from "@yard/shared";
import { parseDocId } from "@yard/shared/canvas";
import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { container, containerRepo, repo, user, workspace } from "../db/schema/index.ts";
import { settle, subjects } from "./notify.ts";
import { sameProgress } from "./containers/helpers.ts";
import { ContainersClose } from "./containers/close.ts";

export { type ContainerRow, sameProgress, countCriteria, isBlockedCriterion, openCriteriaText, finishedTitle, openCriteriaMessage, MAX_CARRY_ONS, setupErrorText, checkedOutBranch, onWorkspaceBranch, gitLine, storedDetail } from "./containers/helpers.ts";

/** What a project cut off mid-setup by a restart says. It is set up again by itself once its runner is back. */
const INTERRUPTED = "Yard restarted while this project was being set up. It continues when the computer is back; Retry if it does not.";
/** A project created without starting starts once its spec.md has been left alone this long after an edit. */
const SPEC_EDIT_START_MS = 5_000;

/**
 * Task containers: an isolated directory, box and set of worktrees per task,
 * with a spec the agent drafts and then implements, or (`direct`) with no
 * spec, worked on as soon as it is set up. This class owns the
 * rows and the stage machine; the runner owns the files.
 */
export class Containers extends ContainersClose {
	/** Drops pending work at shutdown. */
	shutdown(): void {
		for (const timer of this.refreshing.values()) clearTimeout(timer);
		this.refreshing.clear();
		for (const timer of this.specEdits.values()) clearTimeout(timer);
		this.specEdits.clear();
		this.prRecheck.stop();
		this.prSweep?.();
		this.prSweep = null;
		this.retentionSweep?.();
		this.retentionSweep = null;
		this.deletingSweep?.();
		this.deletingSweep = null;
	}

	/** Wires the stage machine to chat turns and to what runners report. Called once at boot. */
	install(): void {
		// A clone a project being set up waits for moved on: its setup step says how far it is.
		this.deps.repos.progressed.push((workspaceId, slug) => {
			for (const [id, step] of this.setupSteps) if (step.workspaceId === workspaceId && step.clone === slug) void this.byId(id).then((row) => row && this.announce(row, false, true)).catch(() => {});
		});
		// A project's test runs moved on: its status line and its chat's list show how far they are.
		this.deps.testRuns.changed.push((workspaceId, containerId, testRuns) => {
			if (containerId) this.deps.broker.publish(`ws:${workspaceId}`, "container.tests", { workspaceId, containerId, testRuns });
		});
		// A run of the agent's ended, or its check on the base branch came back: the open pull request says so.
		this.deps.testRuns.changed.push((_workspaceId, containerId, _runs, run) => {
			const repo = run.repo;
			if (!containerId || !repo || run.origin !== "agent" || run.state === "running" || run.base?.state === "checking") return;
			this.pullsSoon(containerId, "test_pulls_failed", async () => {
				const row = await this.byId(containerId);
				if (row) await this.syncTestPulls(row, repo);
			});
		});
		this.deps.containerRemoving.push(async (row) => this.deps.testRuns.forget(row.workspaceId, row.id));
		// A block linked from the workspace and then deleted on the project's canvas is no longer linked: the
		// workspace must stop saying it is "in 1 project".
		const pruning = new Map<string, ReturnType<typeof setTimeout>>();
		// A project created without starting starts when its spec.md is written in, once the writing pauses.
		const specEdits = this.specEdits;
		this.deps.rooms.changed.push((docId, runnerId) => {
			const ref = parseDocId(docId);
			if (!ref?.container) return;
			clearTimeout(specEdits.get(docId));
			const timer = setTimeout(() => {
				specEdits.delete(docId);
				void this.startOnSpecEdit(ref.workspaceId, ref.container!, runnerId).catch((err) => console.error(JSON.stringify({ tag: "spec_edit_start_failed", docId, error: String(err instanceof Error ? err.message : err) })));
			}, SPEC_EDIT_START_MS);
			timer.unref?.();
			specEdits.set(docId, timer);
		});
		this.deps.rooms.changed.push((docId, runnerId) => {
			const ref = parseDocId(docId);
			if (!ref?.container || pruning.has(docId)) return;
			pruning.set(
				docId,
				setTimeout(() => {
					pruning.delete(docId);
					void this.pruneLinks(ref.workspaceId, ref.container!, runnerId).catch(() => {});
				}, 1_000),
			);
		});
		// A runner back in step with an open project document: ticks it lost while it was away are put back.
		this.deps.rooms.resynced.push(async (docId) => {
			const ref = parseDocId(docId);
			if (!ref?.container) return;
			const row = await this.bySlug(ref.workspaceId, ref.container);
			if (row && !row.closedAt) await this.reapplyTicks(row);
		});
		const { db, chats, links, workspaces } = this.deps;

		chats.turnEnded.push((end) => this.onTurnEnd(end));
		chats.statusChanged.push(async (row, status) => {
			if (!row.containerId) return;
			// A turn kept open only for the CLI's background shells reads as in the background, and as running once the agent is back at it.
			if (status === "background" && chats.isRunning(row.id)) {
				const current = await this.byId(row.containerId);
				if (current && current.agentState === "running") await this.set(current.id, { agentState: "background" });
				return;
			}
			if (status !== "running" && status !== "idle") return;
			const current = await this.byId(row.containerId);
			if (!current) return;
			if (status === "running" && current.agentState !== "running") {
				await this.set(current.id, { agentState: "running", error: null });
				// At work again: its question was answered (here, by someone else or from the CLI) and its error is behind it.
				await this.settleAsks(current.id);
			}
			// A cut-off turn queued to carry on (it may wait for the runner): no longer the project's error.
			else if (status === "idle" && current.agentState === "error" && (await chats.resuming(row.id))) {
				await this.set(current.id, { agentState: "idle", error: null });
				await settle(this.deps, subjects.containerError(current.id));
			}
			// What it was left waiting on turned out to be servers (they listen on a port): nothing is waited for any more.
			else if (status === "idle" && current.agentState === "background" && !chats.busy(current.id) && !(await chats.resumingIn(current.id)) && !(await chats.containerWaitsOn(current.id)).length) {
				await this.set(current.id, { agentState: "idle" });
			}
		});
		chats.backgroundChanged.push(async (row) => {
			if (!row.containerId) return;
			this.backgrounds.set(row.containerId, await chats.containerBackground(row.containerId));
			const current = await this.byId(row.containerId);
			if (current) this.announce(current);
		});
		chats.activityChanged.push((row, step) => {
			if (row.containerId) this.onActivity(row.containerId, step);
		});
		chats.planChanged.push(async (row, todos) => {
			if (!row.containerId) return;
			const current = await this.byId(row.containerId);
			if (!current) return;
			await this.set(current.id, { plan: todos }, { quiet: true });
			this.onPlan(current.id, todos);
			this.deps.broker.publish(`ws:${row.workspaceId}`, "container.plan", { workspaceId: row.workspaceId, containerId: current.id, plan: todos });
			this.refreshSoon(current.id);
		});

		// The agent's progress file changed on disk: stored, and shown at once to everyone viewing the workspace.
		links.on("container.progress", async (runnerId, p) => {
			if (!(await workspaces.hostedBy(runnerId, p.workspaceId))) return;
			const row = await this.bySlug(p.workspaceId, p.container);
			if (!row || sameProgress(p.progress, row.progress)) return;
			this.publishProgress(await this.set(row.id, { progress: p.progress }, { quiet: true }));
		});

		// The agent's report was written or changed: kept with the project. A closed project's files are gone, not its report.
		links.on("container.report", async (runnerId, p) => {
			if (!(await workspaces.hostedBy(runnerId, p.workspaceId))) return;
			const row = await this.bySlug(p.workspaceId, p.container);
			if (!row || row.closedAt || (row.report ?? null) === p.report) return;
			this.reportChanged(row, await this.set(row.id, { report: p.report, reportAt: p.report === null ? null : new Date() }, { quiet: true }));
		});

		// Commits and edits inside a container change what its cards show.
		const touched = async (runnerId: string, p: { workspaceId: string; container: string | null }) => {
			if (!p.container || !(await workspaces.hostedBy(runnerId, p.workspaceId))) return;
			const row = await this.bySlug(p.workspaceId, p.container);
			if (row) this.refreshSoon(row.id);
		};
		links.on("git.changed", touched);
		links.on("canvas.dirty", touched);

		this.deps.repoUnmountGuards.push(async (workspaceId, repoId) => {
			const [used] = await db
				.select({ title: container.title })
				.from(containerRepo)
				.innerJoin(container, eq(container.id, containerRepo.containerId))
				.where(and(eq(containerRepo.repoId, repoId), eq(container.workspaceId, workspaceId), isNull(container.deletedAt)));
			if (used) throw new RequestError(409, "repo_in_use", `“${used.title}” still uses this repository. Close or delete that project first.`);
		});

		// A runner coming back picks up what was left waiting without anyone having the page open: queued chat
		// messages, and projects whose setup a restart cut off.
		links.onStatus(async (runnerId, online) => {
			if (!online) return;
			try {
				const hosted = await db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.runnerId, runnerId), eq(workspace.status, "ready")));
				const ids = hosted.map((w) => w.id);
				if (!ids.length) return;
				const stuck = await db.select().from(container).where(and(inArray(container.workspaceId, ids), eq(container.status, "creating"), eq(container.agentState, "error"), eq(container.error, INTERRUPTED), isNull(container.deletedAt), isNull(container.closedAt)));
				for (const row of stuck) {
					const [creator] = row.createdBy ? await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, row.createdBy)) : [];
					if (creator) await this.retry(row, creator).catch((err) => console.error(JSON.stringify({ tag: "container_resume_failed", containerId: row.id, error: String(err) })));
				}
				await chats.resume(ids);
				// Checkouts made while nobody was looking (an agent's own git, a restart in between) become the
				// projects' now, not only when something happens to refresh each one.
				this.scanUnsupported.delete(runnerId);
				const open = await db.select().from(container).where(and(inArray(container.workspaceId, ids), isNull(container.deletedAt), isNull(container.closedAt)));
				for (const row of open) await this.refresh(row).catch(() => {});
			} catch (err) {
				console.error(JSON.stringify({ tag: "runner_resume_failed", runnerId, error: String(err) }));
			}
		});

		// A pull request merged or closed on GitHub is noticed without anyone opening the project: from GitHub's
		// webhook where the app is installed, and by looking now and then otherwise.
		this.deps.githubWebhook.push(async (event, payload) => {
			if (event !== "pull_request") return;
			const p = payload as { pull_request?: { number: number; html_url: string; state: string; merged?: boolean; head?: { ref?: string; repo?: { full_name?: string } | null } }; repository?: { full_name?: string }; sender?: { login?: string } };
			const pr = p.pull_request;
			if (!pr?.head?.ref || !p.repository?.full_name) return;
			// A fork's contribution is on its parent (`repository`), from the fork (`head.repo`).
			const headRepo = pr.head.repo?.full_name;
			const onRepo = or(and(eq(repo.fullName, p.repository.full_name), or(isNull(repo.parent), eq(repo.pullsToParent, false))), headRepo ? and(eq(repo.parent, p.repository.full_name), eq(repo.pullsToParent, true), eq(repo.fullName, headRepo)) : undefined);
			const matches = await db
				.select({ c: container, repoId: repo.id, branch: containerRepo.branch })
				.from(containerRepo)
				.innerJoin(repo, eq(repo.id, containerRepo.repoId))
				.innerJoin(container, eq(container.id, containerRepo.containerId))
				.where(and(onRepo, eq(containerRepo.branch, pr.head.ref), eq(containerRepo.mode, "worktree"), isNull(container.deletedAt)));
			const state = pr.merged ? "merged" : pr.state === "open" ? "open" : "closed";
			for (const { c, repoId, branch } of matches) await this.recordPr(c.workspaceId, c.slug, repoId, { number: pr.number, url: pr.html_url, state }, { name: p.sender?.login ?? null, onGitHub: true }, branch).catch(() => {});
		});
		if (this.deps.env.NODE_ENV !== "test") {
			this.prSweep = this.deps.scheduler.every("pr-sweep", 10 * 60_000, () => this.sweepPrs());
			// Closed projects past their workspace's retention are deleted by one process at a time.
			this.retentionSweep = this.deps.scheduler.every("closed-retention", 60 * 60_000, () => this.sweepRetention());
			// A delete whose background half was cut short (the API restarted) is finished by one process at a time.
			this.deletingSweep = this.deps.scheduler.every("deleting-resume", 5 * 60_000, () => this.sweepDeleting());
		}

		workspaces.counters.push(async (workspaceId) => {
			// Closed projects stay listed in the sidebar's folded section, but the count is of the open ones.
			const rows = await db.select({ agentState: container.agentState }).from(container).where(and(eq(container.workspaceId, workspaceId), isNull(container.deletedAt), isNull(container.closedAt)));
			return { containerCount: rows.length, agentWorking: rows.some((r) => r.agentState === "running") };
		});
	}

	/** Looks up every open pull request of open projects again, as the person who started or made the project. */
	async sweepPrs(): Promise<void> {
		const rows = await this.deps.db
			.selectDistinct({ c: container })
			.from(container)
			.innerJoin(containerRepo, eq(containerRepo.containerId, container.id))
			.where(and(eq(containerRepo.prState, "open"), isNull(container.deletedAt)));
		for (const { c } of rows) {
			const actor = c.startedBy ?? c.createdBy;
			if (!actor) continue;
			await this.syncPrs(c, actor).catch(() => {});
			this.announce((await this.byId(c.id)) ?? c);
		}
	}

	/**
	 * After a restart no turn is live, whatever the rows say; run after `chats.recover()`, which says what carries on.
	 * A project cut off while it was being built or its spec drafted says so, so Retry (or a chat message) takes it on
	 * from there without anyone having watched. Any other project that was at work reads as its chats do: `running`
	 * while a cut-off turn is queued to carry on (it does by itself once the runner is connected, and Stop ends it),
	 * `background` while only work left running in the box is followed, `idle` when neither is left (a turn nobody
	 * can carry on, or CLI shells that went with their turn).
	 */
	async recover(): Promise<void> {
		const { db, chats } = this.deps;
		const interrupted = await db
			.update(container)
			.set({ agentState: "error", error: INTERRUPTED, errorAuth: false })
			.where(and(eq(container.status, "creating"), isNull(container.deletedAt), isNull(container.closedAt), inArray(container.agentState, ["idle", "running"])))
			.returning({ id: container.id });
		for (const row of interrupted) await this.followItem(row.id);
		const atWork = await db
			.select({ id: container.id, agentState: container.agentState })
			.from(container)
			.where(and(ne(container.status, "creating"), inArray(container.agentState, ["running", "background"])));
		for (const row of atWork) {
			const agentState = (await chats.resumingIn(row.id)) ? "running" : (await chats.containerWaitsOn(row.id)).length > 0 ? "background" : "idle";
			if (agentState !== row.agentState) {
				await db.update(container).set({ agentState }).where(eq(container.id, row.id));
				await this.followItem(row.id);
			}
		}
		// A project being set up that the rule above left alone (closed or deleted meanwhile) has no agent either.
		const stopped = await db.update(container).set({ agentState: "idle" }).where(and(eq(container.status, "creating"), eq(container.agentState, "running"))).returning({ id: container.id });
		for (const row of stopped) await this.followItem(row.id);
	}
}
