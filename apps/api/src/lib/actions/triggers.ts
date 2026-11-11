import type { ActionManifest, ActionTrigger } from "@yard/shared/contract";
import { nextFireAt } from "@yard/monitors";
import { and, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { action, actionRun, actionTrigger, repo, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { ActionRow, Actions } from "./index.ts";

const TICK_MS = 30_000;
/** How often `files` triggers look at their folders. */
const FILES_EVERY_MS = 60_000;

/** `v*` style patterns on tag names: `*` is any run of characters, `?` one. */
export function tagMatches(pattern: string, tag: string): boolean {
	const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
	return re.test(tag);
}

/** The `version` a tag gives a run: `v0.9.3` → `0.9.3`. */
export const versionOfTag = (tag: string) => tag.replace(/^v(?=\d)/, "");

/**
 * What starts actions by themselves: a schedule, a tag pushed to a repository of the workspace, files added to a
 * `files/` folder. Trigger rows follow the current version's manifest; a paused or archived action's never fire.
 */
export class ActionTriggers {
	private timer: ReturnType<typeof setInterval> | null = null;
	private lastFiles = 0;

	constructor(
		private readonly deps: AppDeps,
		private readonly actions: Actions,
	) {}

	install(): void {
		this.deps.githubWebhook.push((event, payload) => {
			if (event !== "push") return;
			const p = payload as { ref?: string; deleted?: boolean; repository?: { full_name?: string }; sender?: { login?: string } };
			if (p.deleted || !p.ref?.startsWith("refs/tags/") || !p.repository?.full_name) return;
			void this.tagPushed(p.repository.full_name, p.ref.slice("refs/tags/".length)).catch((err) => console.error(JSON.stringify({ tag: "action_tag_trigger_failed", error: String(err) })));
		});
	}

	/** The trigger rows of an action, made again from its manifest. */
	async sync(row: ActionRow, manifest: ActionManifest): Promise<void> {
		const { db } = this.deps;
		await db.delete(actionTrigger).where(eq(actionTrigger.actionId, row.id));
		const rows = manifest.triggers.map((t) => ({
			workspaceId: row.workspaceId,
			actionId: row.id,
			kind: t.kind,
			config: t,
			nextRunAt: t.kind === "schedule" ? nextFireAt(t.cron, { timezone: t.timezone }) : null,
			lastSeen: null,
		}));
		if (rows.length) await db.insert(actionTrigger).values(rows);
	}

	/** A tag pushed to GitHub: every live, unpaused action with a matching `tag` trigger on that repository runs. */
	async tagPushed(fullName: string, tag: string): Promise<number> {
		const { db } = this.deps;
		const repos = await db.select({ workspaceId: workspaceRepo.workspaceId, slug: repo.slug, fullName: repo.fullName }).from(repo).innerJoin(workspaceRepo, eq(workspaceRepo.repoId, repo.id)).where(eq(repo.fullName, fullName));
		let started = 0;
		for (const r of repos) {
			const triggers = await db
				.select({ trigger: actionTrigger, action })
				.from(actionTrigger)
				.innerJoin(action, eq(action.id, actionTrigger.actionId))
				.where(and(eq(actionTrigger.workspaceId, r.workspaceId), eq(actionTrigger.kind, "tag"), isNull(action.pausedAt), isNull(action.archivedAt), isNotNull(action.liveAt)));
			for (const { trigger, action: row } of triggers) {
				const t = trigger.config as Extract<ActionTrigger, { kind: "tag" }>;
				const names = [t.repo, t.repo.split("/").pop()];
				if (!names.includes(r.slug) && !names.includes(r.fullName) && !names.includes(r.fullName.split("/").pop())) continue;
				if (!tagMatches(t.pattern, tag) || trigger.lastSeen === tag) continue;
				await db.update(actionTrigger).set({ lastSeen: tag }).where(eq(actionTrigger.id, trigger.id));
				const v = await this.actions.current(row);
				const inputs: Record<string, string> = {};
				if (v?.manifest?.inputs.some((i) => i.name === "version")) inputs.version = versionOfTag(tag);
				if (v?.manifest?.inputs.some((i) => i.name === "tag")) inputs.tag = tag;
				await this.actions.runs.start(row, { inputs, skip: [], preview: false }, { userId: row.createdBy ?? "", trigger: "tag", label: `tag ${tag}` }).then(
					() => started++,
					(err) => console.error(JSON.stringify({ tag: "action_tag_run_failed", actionId: row.id, error: String(err) })),
				);
			}
		}
		return started;
	}

	/** Schedules that are due, `files` folders with new files, and old run folders. */
	async tick(now = new Date()): Promise<void> {
		const { db } = this.deps;
		const due = await db
			.select({ trigger: actionTrigger, action })
			.from(actionTrigger)
			.innerJoin(action, eq(action.id, actionTrigger.actionId))
			.where(and(eq(actionTrigger.kind, "schedule"), lte(actionTrigger.nextRunAt, now), isNull(action.pausedAt), isNull(action.archivedAt), isNotNull(action.liveAt)));
		for (const { trigger, action: row } of due) {
			const t = trigger.config as Extract<ActionTrigger, { kind: "schedule" }>;
			await db.update(actionTrigger).set({ nextRunAt: nextFireAt(t.cron, { from: now, timezone: t.timezone }) }).where(eq(actionTrigger.id, trigger.id));
			await this.actions.runs.start(row, { inputs: {}, skip: [], preview: false }, { userId: row.createdBy ?? "", trigger: "schedule" }).catch((err) => console.error(JSON.stringify({ tag: "action_schedule_failed", actionId: row.id, error: String(err) })));
		}
		if (now.getTime() - this.lastFiles >= FILES_EVERY_MS) {
			this.lastFiles = now.getTime();
			await this.filesTick();
			await this.sweep();
			await this.actions.runs.resumeOrphans();
		}
	}

	/**
	 * `files` triggers: the folder's files are listed on the runner; files not seen before start one run for the batch,
	 * given to the trigger's input (or the action's first files input). The first look only notes what is there.
	 */
	async filesTick(): Promise<void> {
		const { db } = this.deps;
		const rows = await db
			.select({ trigger: actionTrigger, action })
			.from(actionTrigger)
			.innerJoin(action, eq(action.id, actionTrigger.actionId))
			.where(and(eq(actionTrigger.kind, "files"), isNull(action.pausedAt), isNull(action.archivedAt), isNotNull(action.liveAt)));
		for (const { trigger, action: row } of rows) {
			const t = trigger.config as Extract<ActionTrigger, { kind: "files" }>;
			try {
				const runnerId = await this.actions.runnerOf(row.workspaceId);
				const folder = t.folder.replace(/\/+$/, "");
				const { files } = await this.actions.call(runnerId, "actions.outputs", { workspaceId: row.workspaceId, patterns: [`${folder}/${t.glob || "*"}`] });
				const now = files.map((f) => f.path);
				const seen: string[] | null = trigger.lastSeen ? JSON.parse(trigger.lastSeen) : null;
				await db.update(actionTrigger).set({ lastSeen: JSON.stringify(now.slice(0, 2000)) }).where(eq(actionTrigger.id, trigger.id));
				if (!seen) continue;
				const fresh = now.filter((p) => !seen.includes(p));
				if (!fresh.length) continue;
				const v = await this.actions.current(row);
				const input = t.input ?? v?.manifest?.inputs.find((i) => i.type === "files")?.name;
				await this.actions.runs.start(row, { inputs: input ? { [input]: fresh } : {}, skip: [], preview: false }, { userId: row.createdBy ?? "", trigger: "files", label: `${fresh.length} file${fresh.length === 1 ? "" : "s"} in ${folder}/` });
			} catch (err) {
				console.error(JSON.stringify({ tag: "action_files_trigger_failed", actionId: row.id, error: String(err) }));
			}
		}
	}

	/** Run folders on the runner, and run rows, older than each workspace's "Keep run files and logs". */
	async sweep(): Promise<void> {
		const { db } = this.deps;
		const workspaces = await db.selectDistinct({ id: action.workspaceId }).from(action);
		for (const { id } of workspaces) {
			const s = await this.actions.settings(id);
			await db.delete(actionRun).where(and(eq(actionRun.workspaceId, id), inArray(actionRun.status, ["succeeded", "failed", "cancelled"]), sql`${actionRun.createdAt} < now() - make_interval(days => ${s.keepRunsDays})`));
			try {
				const runnerId = await this.actions.runnerOf(id);
				await this.actions.call(runnerId, "actions.sweep", { workspaceId: id, olderThanDays: s.keepRunsDays });
			} catch {
				// offline: next time
			}
			await this.actions.toolbox.measure(id);
		}
	}

	start(leader: (name: string, job: () => Promise<void>) => Promise<void>): void {
		if (this.timer) return;
		const run = () => void leader("actions", () => this.tick()).catch((err) => console.error(JSON.stringify({ tag: "action_scheduler_failed", error: String(err) })));
		this.timer = setInterval(run, TICK_MS);
		this.timer.unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}
}

