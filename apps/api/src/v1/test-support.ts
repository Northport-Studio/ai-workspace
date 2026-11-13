import { and, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { container, repo, workspace, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { SetupFailureDetail } from "@yard/shared/contract";

/**
 * Endpoints for end-to-end tests only. Registered when YARD_TEST_ENDPOINTS
 * is set, which the env loader refuses in production. Not part of the
 * OpenAPI document.
 */
export function registerTestSupportRoutes(v1: App, deps: AppDeps): void {
	if (!deps.env.YARD_TEST_ENDPOINTS) return;
	v1.get("/test/outbox", (c) => c.json({ messages: deps.mailer.list(c.req.query("to") ?? undefined) }));
	// The workspace's running turns end as ones their runner lost and Yard no longer carries on by itself.
	v1.post("/test/chats/lose-turns", async (c) => c.json({ lost: await deps.chats.loseTurns(c.req.query("workspace") ?? "") }));
	// Puts a workspace in a setup state, as if setup started `ago` seconds ago: the setup screen's journeys.
	v1.post("/test/workspaces/setup-state", async (c) => {
		const id = c.req.query("workspace") ?? "";
		const status = c.req.query("status") === "error" ? "error" : c.req.query("status") === "ready" ? "ready" : "provisioning";
		const ago = Number(c.req.query("ago") ?? 0) * 1000;
		const [row] = await deps.db.update(workspace).set({ status, error: c.req.query("error") ?? null, updatedAt: new Date(Date.now() - ago) }).where(eq(workspace.id, id)).returning();
		if (row) deps.workspaces.announce(row);
		return c.json({ ok: !!row });
	});
	// A project whose setup failed (`error` set, with `detail` as JSON for its Details), or back to a draft (`error` empty).
	v1.post("/test/containers/setup-state", async (c) => {
		const id = c.req.query("container") ?? "";
		const error = c.req.query("error") || null;
		const detail = c.req.query("detail") ? (JSON.parse(c.req.query("detail")!) as SetupFailureDetail) : null;
		const [row] = await deps.db.update(container).set(error ? { status: "creating", agentState: "error", error, errorDetail: detail } : { status: "draft", agentState: "idle", error: null, errorDetail: null }).where(eq(container.id, id)).returning();
		if (row) deps.containers.announceRow(row);
		return c.json({ ok: !!row });
	});
	// Puts a mounted repository in a clone state: `cloning` (with `percent`, as a running clone), `error` or `ready`.
	v1.post("/test/workspaces/repo-state", async (c) => {
		const id = c.req.query("workspace") ?? "";
		const slug = c.req.query("repo") ?? "";
		const status = (["cloning", "ready", "error"] as const).find((s) => s === c.req.query("status")) ?? "ready";
		const [r] = await deps.db.select({ id: repo.id }).from(repo).innerJoin(workspaceRepo, eq(workspaceRepo.repoId, repo.id)).where(and(eq(workspaceRepo.workspaceId, id), eq(repo.slug, slug)));
		if (!r) return c.json({ ok: false });
		await deps.db.update(workspaceRepo).set({ status, error: c.req.query("error") || null, syncingAt: status === "cloning" ? new Date() : null }).where(and(eq(workspaceRepo.workspaceId, id), eq(workspaceRepo.repoId, r.id)));
		if (status === "cloning" && c.req.query("percent")) deps.repos.noteProgress(id, slug, { phase: "receiving", percent: Number(c.req.query("percent")) });
		deps.broker.publish(`ws:${id}`, "git.changed", { workspaceId: id, container: null, repo: slug });
		return c.json({ ok: true });
	});
}
