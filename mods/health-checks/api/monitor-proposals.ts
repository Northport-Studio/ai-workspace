import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { ChatMessage, ConfirmMonitorProposalBody } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "@yard/api/app.ts";
import { monitorEnvironment } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { createEnvironment, declareVariable, putVariable } from "@yard/api/lib/monitors/environments.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

const tags = ["monitors"];
const Params = z.object({ id: z.string(), messageId: z.string(), index: z.coerce.number().int().min(0).max(100) });
/** `docId`: the document the draft's block was put in (the workspace's own, a canvas, or the project's own). */
const Created = z.object({ monitor: z.enum(["flow", "cron", "environment"]), id: z.string(), docId: z.string(), message: ChatMessage }).meta({ id: "MonitorProposalCreated" });

const confirm = createRoute({
	method: "post",
	path: "/chats/{id}/messages/{messageId}/monitors/{index}",
	tags,
	summary: "Put a monitor the agent proposed in a chat (the card at `index`) in the workspace as a draft, as the person edited it: its block lands in the document the chat is on (`sheetId`), or in the project for a project's chat, and a person turns it on. Once per card; 404 `action_not_found` when there is no monitor proposal there.",
	request: { params: Params, body: jsonBody(ConfirmMonitorProposalBody) },
	responses: { 200: jsonRes(Created), ...errorResponses },
});
const skip = createRoute({
	method: "post",
	path: "/chats/{id}/messages/{messageId}/monitors/{index}/skip",
	tags,
	summary: "Skip a monitor the agent proposed: nothing is created, the card says so",
	request: { params: Params },
	responses: { 200: jsonRes(ChatMessage), ...errorResponses },
});

/** Monitors the agent proposes as chat cards (`monitor` chat actions), following `app-proposals.ts`. */
export default function registerMonitorProposalRoutes(v1: App, deps: AppDeps): void {
	const { db, chats, monitors, containers } = deps;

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
		const { action, created } = await chats.monitorAction(row, messageId, index);
		if (created) throw new RequestError(409, "already_created", "This card's monitor was created already.");
		const ws = { id: row.workspaceId, orgId: scope.org.id };
		const userId = scope.auth.user.id;
		const name = body.name ?? action.name;
		// A draft, never a running monitor: on the workspace's own document, or in the project whose chat this is.
		const project = row.containerId ? await containers.byId(row.containerId) : null;
		const place = await monitors.drafts.placeFor(row.workspaceId, userId, project);
		const envByName = async (wanted: string | undefined) => {
			if (!wanted) return null;
			const [env] = await db.select({ id: monitorEnvironment.id }).from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, row.workspaceId), eq(monitorEnvironment.name, wanted)));
			return env?.id ?? null;
		};
		let createdId: string;
		if (action.monitor === "flow") {
			if (!action.steps?.length) throw new RequestError(400, "no_steps", "The proposed flow has no steps.");
			const schedule = body.schedule === undefined ? (action.schedule ?? null) : body.schedule;
			const flow = await monitors.flows.create(ws, { name, steps: action.steps, schedule, timezone: action.timezone ?? "UTC", environmentId: await envByName(action.environment) }, userId, place);
			createdId = flow.id;
		} else if (action.monitor === "cron") {
			if (!action.schedule) throw new RequestError(400, "invalid_schedule", "The proposed cron monitor has no schedule.");
			const cron = await monitors.cron.create(ws, { name, schedule: body.schedule ?? action.schedule, timezone: action.timezone ?? "UTC", graceSeconds: action.graceSeconds ?? 300, maxRuntimeSeconds: action.maxRuntimeSeconds ?? null }, userId, place);
			createdId = cron.id;
		} else {
			const env = await createEnvironment(deps, ws, name, { draft: place });
			for (const v of action.variables ?? []) await putVariable(deps, env, { name: v.name, value: v.value, secret: false, userId });
			// Secrets are only named: nobody but a person writes their values, under "Needs you" on the draft.
			for (const secret of action.secrets ?? []) await declareVariable(deps, env, { name: secret, secret: true, userId });
			createdId = env.id;
			deps.broker.publish(`ws:${row.workspaceId}`, "monitor.changed", { workspaceId: row.workspaceId, kind: "environment", id: env.id });
		}
		// Its block; the draft exists either way (a runner that is away takes the block when the tab is next arranged by hand).
		await monitors.drafts.place(row.workspaceId, place.docId, [{ kind: action.monitor, id: createdId, name }]).catch((err) => {
			if (!(err instanceof RequestError)) throw err;
		});
		const message = await chats.appRecorded(row, messageId, { created: { index, monitor: action.monitor, id: createdId, createdBy: userId, at: new Date().toISOString() } });
		if (!message) throw new RequestError(404, "action_not_found");
		return c.json({ monitor: action.monitor, id: createdId, docId: place.docId, message }, 200);
	});

	v1.openapi(skip, async (c) => {
		const { id, messageId, index } = c.req.valid("param");
		const { row } = await open(c, id);
		await chats.monitorAction(row, messageId, index);
		const message = await chats.appRecorded(row, messageId, { monitorSkipped: index });
		if (!message) throw new RequestError(404, "action_not_found");
		return c.json(message, 200);
	});
}
