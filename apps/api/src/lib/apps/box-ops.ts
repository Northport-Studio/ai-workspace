/**
 * `yard app …` and `yard preview …` in a box: the project's (or the workspace's) apps, their config, env, logs,
 * databases and device links, and the box's published ports. Called from `BoxCli` once the session is checked.
 */
import { canEditWorkspace, RequestError, type WorkspaceRole } from "@yard/shared";
import { PublishPortBody } from "@yard/shared/contract";
import type { BoxCliOp } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { containerRepo, repo, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { workspaceAccess } from "../workspace-scope.ts";
import { configsChanged, saveConfig } from "./configs.ts";
import { qrText } from "./qr-text.ts";
import { layerOf, layerRows, mergeLayers } from "./resolve.ts";

/** How long `box.call` waits for a slow operation before telling the box it goes on (the link gives a call 30 s). */
export const ANSWER_WITHIN_MS = 20_000;

type AppsOp = Extract<BoxCliOp, { op: `apps.${string}` | `previews.${string}` }>;
export const isAppsOp = (request: BoxCliOp): request is AppsOp => request.op.startsWith("apps.") || request.op.startsWith("previews.");

type ProjectRow = NonNullable<Awaited<ReturnType<AppDeps["containers"]["bySlug"]>>>;

interface Caller {
	workspace: NonNullable<Awaited<ReturnType<typeof workspaceAccess>>>["workspace"];
	role: WorkspaceRole;
	userId: string;
	/** The box's project (its slug); null in the workspace's box. */
	container: string | null;
	/** The project a request is about: always the box's own in a project, else the one it names. */
	projectOf: (named: string | undefined) => Promise<ProjectRow>;
}

export async function appsBoxOp(deps: AppDeps, caller: Caller, request: AppsOp): Promise<unknown> {
	const { db } = deps;
	const { workspace: ws, projectOf } = caller;
	switch (request.op) {
		case "apps.config.show": {
			// The workspace box, with no project named: the workspace's own apps over the org defaults, so an agent
			// setting up apps sees what exists already.
			if (caller.container || request.project) {
				const row = await projectOf(request.project);
				const view = await deps.apps.view(row);
				return request.repo ? { ...view, apps: view.apps.filter((a) => a.repo === request.repo) } : view;
			}
			const mounted = await db.select({ id: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
			const wanted = request.repo ? mounted.filter((r) => r.slug === request.repo) : mounted;
			const slugOf = new Map(wanted.map((r) => [r.id, r.slug]));
			const merged = mergeLayers(await layerRows(db, { orgId: ws.orgId, workspaceId: ws.id, containerId: null, repoIds: wanted.map((r) => r.id) }));
			return {
				workspace: ws.slug,
				apps: merged.apps.map((a) => ({ repo: slugOf.get(a.repoId) ?? "", name: a.name, source: layerOf(a.row.scope), overrides: a.overrides, spec: a.spec, missing: [] })).sort((a, b) => `${a.repo}/${a.name}`.localeCompare(`${b.repo}/${b.name}`)),
				hidden: merged.hidden.map((h) => ({ repo: slugOf.get(h.repoId) ?? "", name: h.name, by: h.by })),
			};
		}
		case "apps.env": {
			if (caller.container || request.project) return deps.apps.envView(await projectOf(request.project), request.app);
			return deps.apps.envView({ workspace: ws }, request.app);
		}
		case "apps.list": {
			const row = await projectOf(request.project);
			return deps.apps.view(row);
		}
		case "apps.links": {
			const view = caller.container || request.project ? await deps.apps.view(await projectOf(request.project)) : await deps.apps.workspaceView(ws);
			const app = view.apps.find((a) => a.repo === request.app.repo && a.name === request.app.name);
			if (!app) throw new RequestError(404, "app_not_found", `There is no app ${request.app.repo}/${request.app.name} (yard app list shows them).`);
			return {
				app: `${app.repo}/${app.name}`,
				configured: app.spec.deviceLinks.length,
				pending: !!app.deviceLinksPending,
				links: (app.deviceLinks ?? []).map((link) => ({ ...link, ...(request.qr ? { qr: qrText(link.url) } : {}) })),
				linkWarning: app.linkWarning ?? null,
			};
		}
		case "apps.start":
		case "apps.restart":
		case "apps.stop":
		case "apps.reset": {
			if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot change its apps.");
			const row = await projectOf(request.project);
			const target = request.app ?? null;
			const apps = deps.apps;
			const work =
				request.op === "apps.stop"
					? apps.stop(row, target)
					: request.op === "apps.reset"
						? apps.reset(row, target, { keepData: !!request.keepData }).then((v) => v!)
						: apps.start(row, target, { id: caller.userId }, { restart: request.op === "apps.restart" });
			// Packing a worktree and handing it over can outlast the link's call: the box is told it goes on and
			// reads `apps.list` until the states settle.
			const late = new Promise<{ pending: true }>((resolve) => {
				const timer = setTimeout(() => resolve({ pending: true }), ANSWER_WITHIN_MS);
				void work.finally(() => clearTimeout(timer)).catch(() => {});
			});
			work.catch((err) => console.error(JSON.stringify({ tag: "box_apps_failed", containerId: row.id, op: request.op, error: String(err instanceof Error ? err.message : err) })));
			return Promise.race([work, late]);
		}
		case "apps.logs": {
			const row = await projectOf(request.project);
			return deps.apps.logs(row, request.app, request.since ?? 0, request.tail ?? 200);
		}
		case "apps.db.tables":
		case "apps.db.rows":
		case "apps.db.query": {
			if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot browse its databases.");
			const row = await projectOf(request.project);
			if (request.op === "apps.db.tables") return deps.apps.dbTables(row, request.app);
			if (request.op === "apps.db.rows") return deps.apps.dbRows(row, request.app, request.table, request.offset ?? 0, request.limit ?? 50);
			return deps.apps.dbQuery(row, request.app, request.sql);
		}
		case "apps.config.set": {
			if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot set up its apps.");
			const row = await projectOf(request.project);
			const [mounted] = await db.select({ id: repo.id }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(and(eq(containerRepo.containerId, row.id), eq(repo.slug, request.repo)));
			if (!mounted) throw new RequestError(404, "repo_not_found", `The project ${row.slug} has no checkout of ${request.repo} (yard worktree list shows them).`);
			const owner = { scope: "container", orgId: ws.orgId, workspaceId: ws.id, containerId: row.id } as const;
			await saveConfig(db, owner, mounted.id, request.name, request.spec, caller.userId);
			configsChanged(deps.apps, owner);
			return { project: row.slug, repo: request.repo, name: request.name, layer: "project" };
		}
		case "previews.list": {
			const row = await projectOf(request.project);
			return { project: row.slug, ...(await deps.previews.ports(row, false)) };
		}
		case "previews.publish": {
			if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot publish a port.");
			const row = await projectOf(request.project);
			if (row.closedAt) throw new RequestError(409, "project_closed", "This project is closed: nothing listens in its box.");
			const { ports, published } = await deps.previews.ports(row, true);
			const found = ports.find((p) => p.port === request.port);
			const current = found?.published ?? published.find((p) => p.port === request.port) ?? null;
			const proposal = found?.proposals.find((p) => !request.domain || p.domain === request.domain.toLowerCase());
			const label = request.label ?? current?.label ?? proposal?.label;
			const domain = request.domain ?? current?.domain ?? proposal?.domain;
			if (!label || !domain) throw new RequestError(409, found ? "no_hosting_runner" : "not_listening", found ? "This port cannot be published here: no address is on offer. Name one with --label and --domain, or ask a person to set up hosting." : `Nothing listens on port ${request.port} in this project's box.`);
			const body = PublishPortBody.parse({ label, domain, visibility: request.visibility ?? current?.visibility, until: request.until ?? current?.until });
			return { project: row.slug, published: await deps.publishedPorts.publish(caller.userId, row, request.port, body, found ?? null) };
		}
		case "previews.unpublish": {
			if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot unpublish a port.");
			const row = await projectOf(request.project);
			await deps.publishedPorts.unpublish(caller.userId, row, request.port);
			return { project: row.slug, port: request.port };
		}
		case "apps.ticket": {
			// Only this project's apps: a box never gets into another project's.
			const row = await projectOf(request.project);
			return deps.apps.mintTicket(caller.userId, request.url, row.id);
		}
	}
}
