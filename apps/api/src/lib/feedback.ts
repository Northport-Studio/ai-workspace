import { feedbackHeadline, feedbackRunnerLine } from "@yard/shared";
import type { FeedbackContext, FeedbackRunner } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { feedback, runner, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { feedbackEmpty, mirrorFeedback } from "./feedback-inbox.ts";
import { forwardToYard } from "./feedback-to-yard.ts";
import { runnerKind } from "./workspace-scope.ts";

/** The runner of a workspace, as stored and as it last reported itself. */
export async function feedbackRunnerOf(deps: Pick<AppDeps, "db" | "links">, workspaceId: string): Promise<FeedbackRunner | null> {
	const [row] = await deps.db.select({ useGpu: workspace.useGpu, useKvm: workspace.useKvm, runner }).from(workspace).innerJoin(runner, eq(runner.id, workspace.runnerId)).where(eq(workspace.id, workspaceId));
	if (!row) return null;
	const caps = deps.links.capabilities(row.runner.id) ?? row.runner.capabilities;
	const gpu = (caps?.gpu.length ?? 0) > 0;
	// Runners from before KVM was reported say nothing about it, which is not the same as having none.
	const kvm = caps && caps.kvm !== undefined ? !!caps.kvm : undefined;
	return { kind: runnerKind(row.runner), version: deps.links.version(row.runner.id) ?? row.runner.version, driver: caps?.driver ?? null, os: caps?.os ?? null, arch: caps?.arch ?? null, gpu, useGpu: row.useGpu && gpu, ...(kvm !== undefined ? { kvm, useKvm: row.useKvm && kvm } : {}) };
}

/**
 * Stores feedback for instance admins and forwards it to FEEDBACK_WEBHOOK_URL when that is set (a Slack or Discord
 * incoming webhook, or anything that takes a JSON POST). Ids must already be checked against the sender. The
 * workspace's runner goes with anything sent from a workspace: an environment gap is fixed from it, not on the machine.
 * When an instance admin connected a workspace (Admin, Feedback, "Also send to a workspace"), a copy lands in that workspace's feedback.
 */
export async function storeFeedback(
	deps: Pick<AppDeps, "db" | "links" | "env">,
	input: { user: { id: string; name: string; email: string }; kind: "feature" | "bug" | "other"; title: string; body: string; area?: "environment"; by?: "agent"; workspaceId: string | null; chatId?: string | null; messageId?: string | null; context?: FeedbackContext | null },
): Promise<typeof feedback.$inferSelect> {
	if (!input.title.trim() && !input.body.trim()) throw feedbackEmpty();
	const host = input.workspaceId ? await feedbackRunnerOf(deps, input.workspaceId) : null;
	let context = input.context ?? null;
	if (input.area || host || input.by) context = { ...context, ...(input.area ? { area: input.area } : {}), ...(host ? { runner: host } : {}), ...(input.by ? { by: input.by } : {}) };
	const [row] = await deps.db.insert(feedback).values({ userId: input.user.id, kind: input.kind, title: input.title, body: input.body, workspaceId: input.workspaceId, chatId: input.chatId ?? null, messageId: input.messageId ?? null, context }).returning();
	await mirrorFeedback(deps, row!, { name: input.user.name, email: input.user.email });
	await forwardToYard(deps, { kind: input.kind, title: input.title, body: input.body, area: input.area, context });
	const url = deps.env.FEEDBACK_WEBHOOK_URL;
	if (url) {
		// What a person (or an agent) typed must not ping a channel: Slack's <!channel>/<@U…> and @everyone/@here lose
		// their meaning, and Discord is told to resolve no mentions at all.
		const quiet = (t: string) => t.replace(/<([!@#])/g, "‹$1").replace(/@(everyone|here|channel)\b/gi, "@​$1");
		const label = input.kind === "feature" ? "Feature request" : input.kind === "bug" ? "Problem" : "Feedback";
		const from = `${input.by === "agent" ? "an agent of " : ""}${input.user.name} <${input.user.email}>`;
		const text = quiet(`${label} from ${from}: ${feedbackHeadline(input)}${input.area ? ` [${input.area}]` : ""}${input.body ? `\n\n${input.body}` : ""}${host ? `\n\nRunner: ${feedbackRunnerLine(host)}` : ""}`);
		void fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, content: text, allowed_mentions: { parse: [] }, feedback: { id: row!.id, kind: input.kind, title: input.title, body: input.body, from: input.user.email, ...(input.by ? { by: input.by } : {}) } }), signal: AbortSignal.timeout(10_000) }).catch((err) =>
			console.error(JSON.stringify({ tag: "feedback_forward_failed", error: String(err) })),
		);
	}
	return row!;
}
