/**
 * A workspace's app environments (docs/hosting.md, Environments): named sets of instances of the workspace's apps with
 * no project behind them, each from a branch chosen per repository, with addresses, network, data and env of its own.
 * Their apps start, stop and reset through `Apps` with `{ workspace, environment }` as the owner.
 */
import { RequestError, slugify } from "@yard/shared";
import { APP_ENVIRONMENT_SLUG, APP_ENVIRONMENTS_MAX, type AppEnvironment, type CreateAppEnvironmentBody, type PatchAppEnvironmentBody } from "@yard/shared/contract";
import { and, count, eq, isNotNull } from "drizzle-orm";
import { appEnv, appEnvironment, appEnvironmentSource, hostedInstance, repo, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { deleteCustomerSecret } from "../vault.ts";
import { envSecretName } from "./env.ts";
import type { EnvironmentRow } from "./lifecycle.ts";

type WorkspaceRow = typeof workspace.$inferSelect;

export class AppEnvironments {
	constructor(private readonly deps: AppDeps) {}

	/** An environment of this workspace by id or slug; any other (another workspace's included) is a 404. */
	async find(ws: WorkspaceRow, idOrSlug: string): Promise<EnvironmentRow> {
		const { db } = this.deps;
		const [found] = await db
			.select()
			.from(appEnvironment)
			.where(and(eq(appEnvironment.workspaceId, ws.id), idOrSlug.startsWith("apenv_") ? eq(appEnvironment.id, idOrSlug) : eq(appEnvironment.slug, idOrSlug)));
		if (!found) throw new RequestError(404, "environment_not_found", "This workspace has no such environment.");
		return found;
	}

	private async repos(ws: WorkspaceRow) {
		return this.deps.db.select({ id: repo.id, slug: repo.slug, defaultBranch: repo.defaultBranch, branch: workspaceRepo.branch }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id)).orderBy(repo.slug);
	}

	async list(ws: WorkspaceRow): Promise<{ environments: AppEnvironment[]; max: number }> {
		const rows = await this.deps.db.select().from(appEnvironment).where(eq(appEnvironment.workspaceId, ws.id)).orderBy(appEnvironment.createdAt);
		const repos = await this.repos(ws);
		return { environments: await Promise.all(rows.map((r) => this.dto(r, repos))), max: APP_ENVIRONMENTS_MAX };
	}

	async dto(row: EnvironmentRow, given?: Awaited<ReturnType<AppEnvironments["repos"]>>): Promise<AppEnvironment> {
		const { db } = this.deps;
		const repos = given ?? (await this.repos({ id: row.workspaceId } as WorkspaceRow));
		const sources = await db.select().from(appEnvironmentSource).where(eq(appEnvironmentSource.environmentId, row.id));
		const instances = await db.select({ state: hostedInstance.state }).from(hostedInstance).where(eq(hostedInstance.environmentId, row.id));
		return {
			id: row.id,
			name: row.name,
			slug: row.slug,
			sources: repos.map((r) => {
				const own = sources.find((s) => s.repoId === r.id);
				return { repo: r.slug, branch: own?.branch ?? null, baseBranch: r.branch ?? r.defaultBranch ?? null, gone: !!own?.branch && !!own.goneAt };
			}),
			running: instances.filter((i) => i.state === "running").length,
			total: instances.length,
			createdAt: row.createdAt.toISOString(),
		};
	}

	/** Branch choices by repository slug, checked against the workspace's repositories; the base branch is stored as null. */
	private async resolveSources(ws: WorkspaceRow, given: { repo: string; branch: string | null }[]) {
		const repos = await this.repos(ws);
		const out = new Map<string, string | null>();
		for (const s of given) {
			const r = repos.find((x) => x.slug === s.repo);
			if (!r) throw new RequestError(400, "repo_not_found", `No repository ${s.repo} is in this workspace.`);
			if (out.has(r.id)) throw new RequestError(400, "invalid_sources", `${s.repo} is named twice.`);
			const base = r.branch ?? r.defaultBranch;
			out.set(r.id, s.branch && s.branch !== base ? s.branch : null);
		}
		return out;
	}

	async create(ws: WorkspaceRow, body: CreateAppEnvironmentBody, userId: string): Promise<EnvironmentRow> {
		const { db } = this.deps;
		const [held] = await db.select({ n: count() }).from(appEnvironment).where(eq(appEnvironment.workspaceId, ws.id));
		if ((held?.n ?? 0) >= APP_ENVIRONMENTS_MAX) throw new RequestError(409, "too_many_environments", `A workspace has at most ${APP_ENVIRONMENTS_MAX} environments. Delete one first.`);
		const slug = body.slug ?? slugify(body.name, 20);
		if (!APP_ENVIRONMENT_SLUG.test(slug)) throw new RequestError(400, "invalid_slug", "Give the environment a name with letters or numbers in it, or a slug of 1 to 20 lowercase letters, numbers and dashes.");
		const sources = await this.resolveSources(ws, body.sources ?? []);
		const [taken] = await db.select({ id: appEnvironment.id }).from(appEnvironment).where(and(eq(appEnvironment.workspaceId, ws.id), eq(appEnvironment.slug, slug)));
		if (taken) throw new RequestError(409, "slug_taken", `This workspace already has an environment called ${slug}. Choose another name.`);
		const [row] = await db.insert(appEnvironment).values({ orgId: ws.orgId, workspaceId: ws.id, name: body.name, slug, createdBy: userId }).onConflictDoNothing().returning();
		if (!row) throw new RequestError(409, "slug_taken", `This workspace already has an environment called ${slug}. Choose another name.`);
		for (const [repoId, branch] of sources) if (branch) await db.insert(appEnvironmentSource).values({ environmentId: row.id, repoId, branch });
		this.deps.apps.environmentsChanged(ws.id);
		return row;
	}

	/** Renames it, or gives repositories another branch: their running apps restart with the new source. */
	async update(ws: WorkspaceRow, row: EnvironmentRow, body: PatchAppEnvironmentBody): Promise<EnvironmentRow> {
		const { db, apps } = this.deps;
		let next = row;
		if (body.name !== undefined && body.name !== row.name) next = (await db.update(appEnvironment).set({ name: body.name, updatedAt: new Date() }).where(eq(appEnvironment.id, row.id)).returning())[0] ?? row;
		const moved: string[] = [];
		if (body.sources) {
			const wanted = await this.resolveSources(ws, body.sources);
			const current = await db.select().from(appEnvironmentSource).where(eq(appEnvironmentSource.environmentId, row.id));
			for (const [repoId, branch] of wanted) {
				const had = current.find((c) => c.repoId === repoId)?.branch ?? null;
				if (had === branch) continue;
				const where = and(eq(appEnvironmentSource.environmentId, row.id), eq(appEnvironmentSource.repoId, repoId));
				await db.delete(appEnvironmentSource).where(where);
				if (branch) await db.insert(appEnvironmentSource).values({ environmentId: row.id, repoId, branch });
				moved.push(repoId);
			}
		}
		this.deps.apps.environmentsChanged(ws.id);
		for (const repoId of moved) await apps.restartLive({ workspace: ws, environment: next }, repoId);
		return next;
	}

	/** Takes its apps down with their data (containers, volumes, network, credentials, names on the edge), then the environment and its env. */
	async remove(ws: WorkspaceRow, row: EnvironmentRow): Promise<void> {
		const { db, apps } = this.deps;
		const left = await db.select({ id: hostedInstance.id }).from(hostedInstance).where(eq(hostedInstance.environmentId, row.id));
		await apps.reset({ workspace: ws, environment: row }, null, { keepData: false, force: left.length === 0 });
		const secrets = await db.select({ id: appEnv.id }).from(appEnv).where(and(eq(appEnv.environmentId, row.id), eq(appEnv.secret, true), isNotNull(appEnv.environmentId)));
		for (const s of secrets) await deleteCustomerSecret(this.deps, "org", ws.orgId, envSecretName(s.id));
		await db.delete(appEnvironment).where(eq(appEnvironment.id, row.id));
		this.deps.apps.environmentsChanged(ws.id);
	}
}
