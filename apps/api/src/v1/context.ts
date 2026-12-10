import { createRoute, z } from "@hono/zod-openapi";
import { ContextPreview, ContextPreviewBody } from "@yard/shared/contract";
import { CORE_STORE_KINDS, contextBudget, entityKey, entityOfPath, MOD_KIND_PATTERN, type EntityRef } from "@yard/shared/entity";
import { and, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { chat, repo, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { workspaceHost } from "../lib/chat/context-host.ts";
import { hiddenPersonal, previewContext, type StoreFacts } from "../lib/context-preview.ts";
import { getEntity } from "../lib/entities/store.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["context"];
const WsParam = z.object({ ws: z.string() });
/** A `fs.stat` for sizing takes no longer than this: a slow computer makes the estimate partial, not the composer wait. */
const STAT_TIMEOUT_MS = 5_000;

const preview = createRoute({
	method: "post",
	path: "/workspaces/{ws}/context/preview",
	tags,
	summary: "Estimate the tokens the given context would take, per thing and in total, against the model's budget; what the caller would not get counts 0",
	request: { params: WsParam, body: jsonBody(ContextPreviewBody) },
	responses: { 200: jsonRes(ContextPreview), ...errorResponses },
});

const isStoreKind = (kind: string) => (CORE_STORE_KINDS as readonly string[]).includes(kind) || MOD_KIND_PATTERN.test(kind);

/**
 * Context sizes for the composer's chips and budget bar (docs/public/features/chat.md → Context size). Anyone who
 * may open the workspace asks; things are resolved as that person, so what they may not open is "no access" and 0.
 */
export function registerContextRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	v1.openapi(preview, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "view");
		const body = c.req.valid("json");
		const ws = scope.workspace;
		const userId = scope.auth.user.id;
		// A chat counts the personal fields allowed in it only when it is a chat of this workspace.
		const [own] = body.chatId ? await db.select({ id: chat.id }).from(chat).where(and(eq(chat.id, body.chatId), eq(chat.workspaceId, ws.id))) : [];
		const chatId = own?.id ?? null;
		const repos = await db.select({ repoId: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
		const runnerId = ws.runnerId ?? "";
		const host = workspaceHost(deps, { runnerId, userId, workspaceId: ws.id }, { home: null, docSheets: [null], repos, rows: { db, workspaceId: ws.id, userId, ...(chatId ? { chatId } : {}) } });
		const lookup = await host.lookup();
		const given = [...body.context.map((ref, i) => ({ key: `context[${i}]`, ref: ref as EntityRef })), ...body.contextPaths.map((path) => ({ key: `path:${path}`, ref: entityOfPath(path, lookup) }))];
		const online = !!runnerId && links.isOnline(runnerId);
		const result = await previewContext({
			given,
			host,
			budget: contextBudget(body.provider, body.model),
			sizeOf: async (file) => {
				if (!online) return null;
				const root = file.root === "repo" ? (file.repo ? { workspaceId: ws.id, scope: "repo" as const, repo: file.repo } : null) : { workspaceId: ws.id, scope: "workspace" as const };
				if (!root) return null;
				const stat = await links.call(runnerId, "fs.stat", { root, path: file.path }, { timeoutMs: STAT_TIMEOUT_MS });
				return stat.exists && stat.entry && !stat.entry.dir ? stat.entry.size : stat.exists ? null : 0;
			},
			storeFacts: async (ref): Promise<StoreFacts | null> => {
				if (!isStoreKind(ref.kind)) return null;
				const found = await getEntity(db, ws.id, entityKey(ref), { userId }).catch(() => null);
				if (!found) return { hidden: "missing", hiddenFields: 0 };
				if ((found.components.Context?.data as { contextual?: boolean } | undefined)?.contextual === false) return { hidden: "not context", hiddenFields: 0 };
				const title = (found.components.Title?.data as { text?: string } | undefined)?.text;
				return { hidden: null, hiddenFields: hiddenPersonal(found.components.PersonalData?.data as Parameters<typeof hiddenPersonal>[0], chatId, userId), ...(title ? { title } : {}) };
			},
		});
		return c.json(result, 200);
	});
}
