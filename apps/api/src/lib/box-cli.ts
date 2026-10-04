import { canEditWorkspace, RequestError } from "@yard/shared";
import type { BoxCliOp } from "@yard/shared/protocol";
import { and, eq, isNull } from "drizzle-orm";
import { container, repo, user, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { workspaceAccess } from "./workspace-scope.ts";

/** How long `box.call` waits for a slow operation before telling the box it goes on (the link gives a call 30 s). */
const ANSWER_WITHIN_MS = 20_000;

/**
 * What the `yard` command in a box may do (`packages/shared/src/protocol/box-cli.ts`).
 * A request reaches the API only as `box.call` from a runner, which names the
 * workspace and project of the box it came from. It is answered only when
 * that runner hosts the workspace, the box session is genuine and was handed
 * out for that workspace and project, and its person still has the access
 * the operation needs. Everything else is refused as if it did not exist.
 */
export class BoxCli {
	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.links.handle("box.call", async (runnerId, params) => {
			try {
				return { ok: true as const, data: await this.run(runnerId, params) };
			} catch (err) {
				if (err instanceof RequestError) return { ok: false as const, code: err.code, error: err.message };
				console.error(JSON.stringify({ tag: "box_call_failed", workspaceId: params.workspaceId, error: String(err) }));
				return { ok: false as const, code: "internal", error: "Something went wrong in Yard; try again." };
			}
		});
	}

	private async run(runnerId: string, params: { workspaceId: string; container: string | null; session: string; request: BoxCliOp }): Promise<unknown> {
		const { db, boxSessions, containers } = this.deps;
		const notHere = () => new RequestError(404, "not_found", "Yard does not know this box's session. Run the command in a Yard terminal or agent turn.");
		const claims = boxSessions.verify(params.session);
		if (!claims || claims.workspaceId !== params.workspaceId) throw notHere();
		// A session from a project's box works only there; one from the workspace's box only in the workspace's box.
		if ((claims.container ?? null) !== (params.container ?? null)) throw notHere();
		const access = await workspaceAccess(db, claims.userId, params.workspaceId);
		if (!access || access.workspace.runnerId !== runnerId) throw notHere();
		const ws = access.workspace;
		const request = params.request;

		/** The project a request is about: always the box's own in a project, else the one it names. */
		const projectOf = async (named: string | undefined) => {
			const slug = params.container ?? named;
			if (!slug) throw new RequestError(400, "project_required", "Name the project: --project <name> (yard project list shows them).");
			if (params.container && named && named !== params.container) throw new RequestError(403, "forbidden", `This box belongs to the project ${params.container}; it can only change that one.`);
			const row = await containers.bySlug(ws.id, slug);
			if (!row || row.closedAt) throw new RequestError(404, "project_not_found", `There is no open project ${slug} in this workspace.`);
			return row;
		};

		switch (request.op) {
			case "whoami": {
				const [me] = await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				return { user: me?.name ?? null, email: me?.email ?? null, workspace: ws.slug, workspaceName: ws.name, project: params.container, role: access.role };
			}
			case "repos.list": {
				const rows = await db.select({ repo, status: workspaceRepo.status, branch: workspaceRepo.branch }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id)).orderBy(repo.slug);
				return { repos: rows.map((r) => ({ repo: r.repo.slug, fullName: r.repo.fullName, status: r.status, branch: r.branch ?? r.repo.defaultBranch })) };
			}
			case "projects.list": {
				const rows = await db.select().from(container).where(and(eq(container.workspaceId, ws.id), isNull(container.deletedAt), isNull(container.closedAt))).orderBy(container.createdAt);
				return { projects: rows.map((r) => ({ project: r.slug, title: r.title, status: r.status })) };
			}
			case "worktrees.list": {
				const dto = await containers.toDto(await projectOf(request.project));
				return { project: dto.slug, worktrees: dto.repos.map((r) => ({ repo: r.slug, fullName: r.fullName, mode: r.worktreeRemoved ? "removed" : r.mode, branch: r.branch, dirty: r.dirty, commits: r.commits })) };
			}
			case "worktrees.add": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot add a worktree.");
				const row = await projectOf(request.project);
				const [mounted] = await db.select({ id: repo.id }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(repo.slug, request.repo)));
				if (!mounted) throw new RequestError(404, "repo_not_found", `No repository ${request.repo} is mounted in this workspace (yard repo list shows them; a person adds new ones in Yard).`);
				// Said straight away, not after the answer timeout: a read-only repository gets no worktree.
				if (!request.readonly) await this.deps.repos.refuseReadOnly(ws.id, { repoId: mounted.id });
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				const work = containers.attachRepos(row, me!, [{ repoId: mounted.id, mode: request.readonly ? "readonly" : "worktree" }]).then(async (next) => {
					const dto = await containers.toDto(next);
					const got = dto.repos.find((r) => r.repoId === mounted.id);
					return { project: dto.slug, repo: request.repo, mode: got?.mode ?? null, branch: got?.branch ?? null, path: `~/workspace/${dto.slug}/${request.repo}` };
				});
				// A clone can take minutes: the box is told it goes on, and checks `worktrees.list` until it is there.
				const late = new Promise<{ pending: true; project: string; repo: string }>((resolve) => {
					const timer = setTimeout(() => resolve({ pending: true, project: row.slug, repo: request.repo }), ANSWER_WITHIN_MS);
					void work.finally(() => clearTimeout(timer)).catch(() => {});
				});
				work.catch((err) => console.error(JSON.stringify({ tag: "box_worktree_add_failed", containerId: row.id, repo: request.repo, error: String(err instanceof Error ? err.message : err) })));
				return Promise.race([work, late]);
			}
			case "worktrees.fetch": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot fetch into a worktree.");
				const row = await projectOf(request.project);
				const dto = await containers.toDto(row);
				const wanted = dto.repos.filter((r) => !r.worktreeRemoved && (!request.repo || r.slug === request.repo));
				if (wanted.length === 0) throw new RequestError(404, "worktree_not_found", request.repo ? `The project ${dto.slug} has no checkout of ${request.repo} (yard worktree list shows them).` : `The project ${dto.slug} has no checkouts to fetch.`);
				const fetched = [];
				for (const r of wanted) {
					const root = { workspaceId: ws.id, scope: "worktree" as const, container: dto.slug, repo: r.slug };
					// The person's own GitHub, else the installation's: the token is used for this one fetch on the runner.
					const token = await this.deps.repos.readToken(ws.orgId, claims.userId, r.fullName).catch(() => null);
					await this.deps.links.call(runnerId, "git.fetch", { root, ...(token ? { auth: { token } } : {}) }, { timeoutMs: ANSWER_WITHIN_MS });
					const status = await this.deps.links.call(runnerId, "git.status", { root, base: r.base });
					fetched.push({ repo: r.slug, base: r.base, ahead: status.aheadBase, behind: status.behindBase });
				}
				void containers.refresh(row).catch(() => {});
				return { project: dto.slug, fetched };
			}
		}
	}
}

