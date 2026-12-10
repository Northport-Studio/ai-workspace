import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AppConfig, ChatMessage, ConfirmAppProposalBody } from "@yard/shared/contract";
import type { Context } from "hono";
import type { App, AppEnv } from "@yard/api/app.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { type ConfigOwner, configsChanged, configToDto, saveConfig } from "@yard/api/lib/apps/configs.ts";
import { saveProposedSecrets } from "@yard/api/lib/apps/env.ts";
import { projectRepoBySlug, workspaceRepoBySlug } from "@yard/api/lib/apps/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

const tags = ["apps"];
const Params = z.object({ id: z.string(), messageId: z.string(), index: z.coerce.number().int().min(0).max(100) });

const confirm = createRoute({
	method: "post",
	path: "/chats/{id}/messages/{messageId}/apps/{index}",
	tags,
	summary: "Save an app the agent proposed in a chat (the card at `index` of the message), as the person edited it, to the workspace or to a project; saving it again replaces the config. Its secrets become env values of that app in the same layer: a generated one is made and sealed here (never returned), another is left without a value, and a name that already applies to the app is not touched. 404 `action_not_found` when there is no app proposal there.",
	request: { params: Params, body: jsonBody(ConfirmAppProposalBody) },
	responses: { 200: jsonRes(AppConfig), ...errorResponses },
});
const skip = createRoute({
	method: "post",
	path: "/chats/{id}/messages/{messageId}/apps/{index}/skip",
	tags,
	summary: "Skip an app the agent proposed in a chat: nothing is saved, the card says so",
	request: { params: Params },
	responses: { 200: jsonRes(ChatMessage), ...errorResponses },
});

/** App setups the agent proposes as chat cards (`app` chat actions): nothing is saved until a person confirms one. */
export default function registerAppProposalRoutes(v1: App, deps: AppDeps): void {
	const { db, chats, containers, apps } = deps;

	/** The chat is reached through its workspace, taken from its row: no access, no chat (404). */
	const open = async (c: Context<AppEnv>, chatId: string) => {
		const row = await chats.byId(chatId);
		if (!row) throw new RequestError(404, "chat_not_found");
		const scope = await requireWorkspace(c, row.workspaceId, "edit").catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw new RequestError(404, "chat_not_found");
			throw err;
		});
		return { row, scope };
	};

	v1.openapi(confirm, async (c) => {
		const { id, messageId, index } = c.req.valid("param");
		const body = c.req.valid("json");
		const { row, scope } = await open(c, id);
		const action = await chats.appAction(row, messageId, index);
		let owner: ConfigOwner;
		let repoId: string;
		if (body.layer === "project") {
			const projectId = body.projectId ?? row.containerId;
			if (!projectId) throw new RequestError(400, "project_required", "Choose the project to save the app to.");
			const project = await containers.byId(projectId);
			if (!project || project.workspaceId !== row.workspaceId || project.deletedAt || project.closedAt) throw new RequestError(404, "project_not_found", "There is no open project of that name in this workspace.");
			repoId = (await projectRepoBySlug(c, project.id, action.repo)).id;
			owner = { scope: "container", orgId: scope.org.id, workspaceId: row.workspaceId, containerId: project.id };
		} else {
			repoId = (await workspaceRepoBySlug(c, row.workspaceId, action.repo)).id;
			owner = { scope: "workspace", orgId: scope.org.id, workspaceId: row.workspaceId };
		}
		const saved = await saveConfig(db, owner, repoId, body.name, body.spec, scope.auth.user.id);
		// The card sends the secrets as the person left them; an older client sends none and gets the proposal's.
		await saveProposedSecrets(deps, { orgId: scope.org.id, workspaceId: row.workspaceId, containerId: owner.scope === "container" ? owner.containerId : null }, { repoId, name: body.name }, body.secrets ?? action.secrets ?? [], scope.auth.user.id);
		configsChanged(apps, owner);
		await chats.appRecorded(row, messageId, {
			saved: { index, layer: body.layer, containerId: owner.scope === "container" ? owner.containerId : null, name: body.name, savedBy: scope.auth.user.id, at: new Date().toISOString() },
		});
		return c.json(await configToDto(db, saved), 200);
	});

	v1.openapi(skip, async (c) => {
		const { id, messageId, index } = c.req.valid("param");
		const { row } = await open(c, id);
		await chats.appAction(row, messageId, index);
		const message = await chats.appRecorded(row, messageId, { skipped: index });
		if (!message) throw new RequestError(404, "action_not_found");
		return c.json(message, 200);
	});
}
