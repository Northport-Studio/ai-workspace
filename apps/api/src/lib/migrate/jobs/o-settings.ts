/**
 * Plan O's settings backfills (O11, O12, O13, O17). Each only fills what is missing, so running one again writes nothing.
 *
 * - `o-notification-prefs`: a person's old email switches become their Notifications table's email rows.
 * - `o-github-default`: someone with GitHub connections but no default gets their oldest as the default.
 * - `o-agent-default`: per person and agent, the oldest unpinned account becomes the default when none is.
 * - `o-main-repo`: a project with repositories but no main one gets its oldest as main.
 */
import { and, asc, eq, notExists, sql } from "drizzle-orm";
import { agentAccount, agentAccountWorkspace, githubConnection, notificationPref, projectRepo, user } from "../../../db/schema/index.ts";
import { EMAIL_CATEGORIES, NOTIFICATION_EVENT_IDS, NOTIFICATION_EVENTS } from "../../email-preferences.ts";
import type { MigrationJob } from "../registry.ts";

const BATCH = 200;

export const oNotificationPrefsJob: MigrationJob = {
	name: "o-notification-prefs",
	scope: "global",
	async scopes({ db }) {
		const [row] = await db
			.select({ id: user.id })
			.from(user)
			.where(notExists(db.select({ x: sql`1` }).from(notificationPref).where(and(eq(notificationPref.userId, user.id), eq(notificationPref.channel, "email")))))
			.limit(1);
		return row ? [null] : [];
	},
	async run({ deps, progress }) {
		const { db } = deps;
		const people = await db
			.select()
			.from(user)
			.where(notExists(db.select({ x: sql`1` }).from(notificationPref).where(and(eq(notificationPref.userId, user.id), eq(notificationPref.channel, "email")))))
			.orderBy(asc(user.id));
		let done = 0;
		for (let i = 0; i < people.length; i += BATCH) {
			const rows = people.slice(i, i + BATCH).flatMap((p) =>
				NOTIFICATION_EVENT_IDS.flatMap((event) => {
					const def: { category: keyof typeof EMAIL_CATEGORIES | null } = NOTIFICATION_EVENTS[event];
					return def.category ? [{ userId: p.id, event, channel: "email" as const, enabled: p[EMAIL_CATEGORIES[def.category].column] }] : [];
				}),
			);
			if (rows.length) await db.insert(notificationPref).values(rows).onConflictDoNothing();
			done = Math.min(people.length, i + BATCH);
			await progress(done, people.length);
		}
	},
};

export const oGithubDefaultJob: MigrationJob = {
	name: "o-github-default",
	scope: "global",
	async scopes({ db }) {
		return (await usersWithoutGithubDefault(db)).length ? [null] : [];
	},
	async run({ deps, progress }) {
		const ids = await usersWithoutGithubDefault(deps.db);
		let done = 0;
		for (const userId of ids) {
			const [first] = await deps.db.select({ id: githubConnection.id }).from(githubConnection).where(eq(githubConnection.userId, userId)).orderBy(asc(githubConnection.createdAt), asc(githubConnection.id)).limit(1);
			if (first) await deps.db.update(githubConnection).set({ isDefault: true }).where(eq(githubConnection.id, first.id));
			await progress(++done, ids.length);
		}
	},
};

async function usersWithoutGithubDefault(db: MigrationJobDb): Promise<string[]> {
	const rows = await db
		.selectDistinct({ userId: githubConnection.userId })
		.from(githubConnection)
		.where(notExists(db.select({ x: sql`1` }).from(sql`github_connection d`).where(sql`d.user_id = ${githubConnection.userId} and d.is_default`)));
	return rows.map((r) => r.userId);
}

type MigrationJobDb = Parameters<MigrationJob["scopes"]>[0]["db"];

/** Unpinned accounts (a pinned one runs only where it is pinned and is never the default). */
const unpinned = (db: MigrationJobDb) => notExists(db.select({ x: sql`1` }).from(agentAccountWorkspace).where(eq(agentAccountWorkspace.accountId, agentAccount.id)));

async function agentGapsOf(db: MigrationJobDb): Promise<{ userId: string; provider: string }[]> {
	return db
		.selectDistinct({ userId: agentAccount.userId, provider: agentAccount.provider })
		.from(agentAccount)
		.where(and(unpinned(db), notExists(db.select({ x: sql`1` }).from(sql`agent_account a2`).where(sql`a2.user_id = ${agentAccount.userId} and a2.provider = ${agentAccount.provider} and a2.is_active`))));
}

export const oAgentDefaultJob: MigrationJob = {
	name: "o-agent-default",
	scope: "global",
	async scopes({ db }) {
		return (await agentGapsOf(db)).length ? [null] : [];
	},
	async run({ deps, progress }) {
		const gaps = await agentGapsOf(deps.db);
		let done = 0;
		for (const g of gaps) {
			const [first] = await deps.db
				.select({ id: agentAccount.id })
				.from(agentAccount)
				.where(and(eq(agentAccount.userId, g.userId), sql`${agentAccount.provider} = ${g.provider}`, unpinned(deps.db)))
				.orderBy(asc(agentAccount.createdAt), asc(agentAccount.id))
				.limit(1);
			if (first) await deps.db.update(agentAccount).set({ isActive: true }).where(eq(agentAccount.id, first.id));
			await progress(++done, gaps.length);
		}
	},
};

async function projectsWithoutMain(db: MigrationJobDb): Promise<string[]> {
	const main = db.select({ x: sql`1` }).from(sql`project_repo m`).where(sql`m.workspace_id = ${projectRepo.workspaceId} and m.is_main`);
	return (await db.selectDistinct({ id: projectRepo.workspaceId }).from(projectRepo).where(notExists(main))).map((r) => r.id);
}

export const oMainRepoJob: MigrationJob = {
	name: "o-main-repo",
	scope: "global",
	async scopes({ db }) {
		return (await projectsWithoutMain(db)).length ? [null] : [];
	},
	async run({ deps, progress }) {
		const ids = await projectsWithoutMain(deps.db);
		let done = 0;
		for (const workspaceId of ids) {
			// A repository the project edits is a better main than a reference one; the oldest of those.
			const [first] = await deps.db
				.select({ repoId: projectRepo.repoId })
				.from(projectRepo)
				.where(eq(projectRepo.workspaceId, workspaceId))
				.orderBy(sql`case when ${projectRepo.mode} = 'edit' then 0 else 1 end`, asc(projectRepo.createdAt), asc(projectRepo.repoId))
				.limit(1);
			if (first) await deps.db.update(projectRepo).set({ isMain: true }).where(and(eq(projectRepo.workspaceId, workspaceId), eq(projectRepo.repoId, first.repoId)));
			await progress(++done, ids.length);
		}
	},
};

export const O_JOBS: readonly MigrationJob[] = [oNotificationPrefsJob, oGithubDefaultJob, oAgentDefaultJob, oMainRepoJob];

