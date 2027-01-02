/**
 * An automation someone asked an agent for, before it is written: an empty draft the list shows at once, with the chat
 * that builds it attached. The agent writes `flow.yaml` in the folder the draft names; the draft then follows the file
 * (`disk.ts`). It is off, has no steps, and cannot be turned on until there is a flow.
 */
import { FlowBundle, flowBundleDir } from "@yard/shared/contract";
import { OBJECTS_FEATURE } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { automation, automationVersion, object, project, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { draftAutomationInstructions, titleOf } from "../agent-items.ts";
import { attachChat, attachmentsOf, automationTarget } from "../chat/attach.ts";
import type { ChatRow } from "../chat/engine.ts";
import { ensureObject } from "../objects.ts";
import { emptyFlow, indexDiskFlows } from "./disk.ts";
import { type AutomationRow, automationById, freeSlug } from "./index.ts";


const FILLER = new Set("a an and at by can could create do each every for from i in is it make me my new of on please send set so that the then this to up want we when which will with would you automation automations workflow".split(" "));

/** A folder's name from what was asked: its few telling words ("every evening send me the weather in Discord": `evening-weather-discord`). */
export function slugOfAsk(text: string): string {
	const words = text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
	const telling = words.filter((w) => !FILLER.has(w));
	let slug = "";
	for (const w of (telling.length ? telling : words).slice(0, 5)) if (`${slug}-${w}`.length <= 48) slug = slug ? `${slug}-${w}` : w.slice(0, 48);
	return /^[a-z]/.test(slug) ? slug : slug ? `auto-${slug}` : "automation";
}

/** Makes the empty draft. `title` is its name until the flow gives it one. */
export async function createDraft(deps: Pick<AppDeps, "db" | "broker">, projectId: string, input: { title: string; name?: string; userId: string }): Promise<AutomationRow> {
	const { db } = deps;
	const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, projectId));
	if (!p) throw new Error("project not found");
	const taken = new Set((await db.select({ slug: automation.slug }).from(automation).where(eq(automation.projectId, projectId))).map((r) => r.slug));
	const slug = freeSlug(slugOfAsk(input.name ?? input.title), taken);
	const title = titleOf(input.title, "New automation", 80);
	const spec = { ...emptyFlow(slug), title };
	const path = flowBundleDir(slug);
	const objectId = await ensureObject(db, { kind: "automation", refId: `${projectId}/${slug}`, orgId: p.orgId, projectId, title, path });
	const [row] = await db
		.insert(automation)
		.values({ objectId, orgId: p.orgId, projectId, slug, kind: spec.kind, enabled: false, draft: true, trigger: [], spec, ownerId: input.userId, path, bundleState: "pending" })
		.returning();
	await db.insert(automationVersion).values({ objectId, number: 1, spec, createdBy: input.userId }).onConflictDoNothing();
	deps.broker.publish(`ws:${projectId}`, "fs.changed", { workspaceId: projectId, container: null, paths: [`${path}/flow.yaml`] });
	return row!;
}

/** Asks an agent, in a chat of the person's own, to write an automation or change one; the chat is attached to it. */
export async function draftInChat(deps: AppDeps, projectId: string, sender: { id: string; name: string; email: string }, input: { prompt: string; target: AutomationRow | null; accountId?: string | null }): Promise<{ row: AutomationRow; chat: ChatRow }> {
	const row = input.target ?? (await createDraft(deps, projectId, { title: input.prompt, userId: sender.id }));
	const title = titleOf(input.prompt, undefined, 80);
	const made = await deps.chats.create(projectId, null, sender.id, { title });
	const target = await automationTarget(deps.db, projectId, row.objectId);
	await attachChat(deps, made, target, { userId: sender.id, verb: input.target ? "attached" : "made" });
	await deps.chats.send(made, sender, { text: input.prompt, ...(input.accountId ? { accountId: input.accountId } : {}) }, "chat");
	return { row, chat: (await deps.chats.byId(made.id)) ?? made };
}

/** What a turn is told of the automation its chat is attached to: where it is written and how. */
export async function automationNotes(db: AppDeps["db"], chatId: string): Promise<string | null> {
	const attached = (await attachmentsOf(db, [chatId])).get(chatId)?.filter((a) => a.kind === "automation") ?? [];
	const last = attached.at(-1);
	const row = last ? await automationById(db, last.id) : null;
	return row ? draftAutomationInstructions({ title: row.spec.title ?? row.slug, slug: row.slug, path: row.path, empty: row.draft && !row.spec.steps.length }) : null;
}

/**
 * A turn of a chat attached to an automation ended: its `flow.yaml` is read by name, whatever the computer says of its
 * folders, so the draft fills in on a runner too old to list them as well.
 */
export function startDraftWatch(deps: AppDeps): void {
	deps.chats.turnEnded.push(async (end) => {
		const attached = (await attachmentsOf(deps.db, [end.chat.id])).get(end.chat.id)?.filter((a) => a.kind === "automation") ?? [];
		for (const a of attached) {
			const row = await automationById(deps.db, a.id);
			if (row?.draft && !end.chat.containerId) await readDraft(deps, row);
		}
	});
}

async function readDraft(deps: AppDeps, row: AutomationRow): Promise<void> {
	const projectId = row.projectId!;
	const [ws] = await deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, projectId));
	if (!ws?.runnerId || !(deps.links.capabilities(ws.runnerId)?.features ?? []).includes(OBJECTS_FEATURE)) return;
	let text: string;
	try {
		const file = await deps.links.call(ws.runnerId, "objects.read", { workspaceId: projectId, bundle: row.path, path: "flow.yaml" }, { timeoutMs: 30_000 });
		text = file.encoding === "utf8" ? file.content : Buffer.from(file.content, "base64").toString("utf8");
	} catch {
		// Not written yet, or the computer went: the folder watch or the next turn finds it.
		return;
	}
	let flow: Record<string, unknown> | null = null;
	const problems: string[] = [];
	try {
		const raw = Bun.YAML.parse(text);
		const parsed = FlowBundle.safeParse({ ...(raw as object), name: row.slug });
		if (parsed.success) flow = parsed.data as unknown as Record<string, unknown>;
		else problems.push(...parsed.error.issues.slice(0, 5).map((i) => `${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`));
	} catch (err) {
		problems.push(`flow.yaml is not YAML: ${err instanceof Error ? err.message : String(err)}`);
	}
	const changed = await indexDiskFlows(deps, projectId, [{ slug: row.slug, ok: !!flow, problems, flow }], { truncated: true });
	if (changed.length) deps.broker.publish(`ws:${projectId}`, "fs.changed", { workspaceId: projectId, container: null, paths: [`${row.path}/flow.yaml`] });
}
